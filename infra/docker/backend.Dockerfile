# Build stage. Both stages pin Debian 12 (bookworm): Chromium (the PDFs) and
# the PostgreSQL apt repo follow the Debian release, so a Node upgrade (24, from
# 22 in Oct 2026) moves only Node.
FROM node:24-bookworm-slim AS builder

WORKDIR /app

# Skip Puppeteer's bundled-Chrome download during `npm ci`. We use the
# system Chromium installed via apt in the production stage instead, so
# the ~300 MB download into the build cache would be pure waste.
ENV PUPPETEER_SKIP_DOWNLOAD=true

# Copy package files and prisma schema
COPY package.json package-lock.json ./
COPY prisma ./prisma/

# Install all dependencies (including dev for build step)
# postinstall script runs prisma generate automatically
RUN npm ci

# Copy source code
COPY . .

# Raise the V8 old-space limit for the build. `npm run build` (tsc) OOM'd
# here with "JavaScript heap out of memory" (exit 134) once the external jobs
# engine and its Prisma models joined the program: Node's default limit, taken
# from the runner's memory, is below what type-checking it now needs. Set as
# ENV (after COPY, so the npm ci layer stays cached) to cover every node
# invocation of the build.
ENV NODE_OPTIONS=--max-old-space-size=6144

# Build TypeScript (Sentry token mounted as secret, not baked into layer)
RUN --mount=type=secret,id=SENTRY_AUTH_TOKEN \
    SENTRY_AUTH_TOKEN=$(cat /run/secrets/SENTRY_AUTH_TOKEN 2>/dev/null) \
    npm run build

# Remove dev dependencies after build
RUN npm prune --omit=dev

# Production stage
FROM node:24-bookworm-slim AS production

WORKDIR /app

# Install system Chromium for Puppeteer (used by the invoice-pdf
# renderer for tax invoices, receipts, credit notes, proformas).
# `--no-install-recommends` keeps the image lean; `chromium` already
# pulls all its runtime libs (nss, freetype, libcups, libgbm, etc.) as
# `Depends`. Fonts are explicit because Chromium recommends but doesn't
# depend on any — without them PDF text renders as boxes.
#   - fonts-liberation: standard Latin (Arial / Times / Courier metric-compatible)
#   - fonts-noto-color-emoji: emoji glyphs (sparkle/checkmark icons in templates)
#   - fonts-noto-core (26 Nov 2026): the scripts a resume may be written in
#     beyond Latin: Devanagari, Bengali, Tamil, Telugu, Kannada, Malayalam,
#     Gujarati, Gurmukhi, Odia, Sinhala, and Urdu and Arabic (Nastaliq,
#     Naskh), each static Regular and Bold. The resume fonts are Latin only,
#     so without these a name or summary in Hindi or Tamil printed as boxes
#     in the PDF while the browser preview showed it. ~12 MB download, ~43 MB
#     on disk. Chromium falls back to them per character (fontconfig); no
#     template names them.
# ca-certificates is needed for outbound HTTPS (R2 uploads, webhooks).
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
         chromium \
         fonts-liberation \
         fonts-noto-color-emoji \
         fonts-noto-core \
         ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# pg_dump for the in-app nightly database backup (jobs/backup.worker.ts),
# version-matched to the server (PostgreSQL 16) from the PostgreSQL apt repo.
# Debian's own client is another major version, and pg_dump refuses to dump a
# server newer than itself. The codename comes from the base image (bookworm,
# pinned in its tag). The PATH entry puts the v16 binaries ahead of Debian's
# version-picking wrapper.
# Downloads are retried: on 16 Nov 2026 www.postgresql.org cut the key's HTTP/2
# stream short from the CI runners twice in a row (curl exit 18) and failed the
# build. curl retries the key on any error; apt retries its downloads too.
RUN apt-get -o Acquire::Retries=5 update \
    && apt-get -o Acquire::Retries=5 install -y --no-install-recommends curl \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl -fsSL --retry 5 --retry-all-errors --retry-delay 3 \
         -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
         https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    && . /etc/os-release \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" \
         > /etc/apt/sources.list.d/pgdg.list \
    && apt-get -o Acquire::Retries=5 update \
    && apt-get -o Acquire::Retries=5 install -y --no-install-recommends postgresql-client-16 \
    && apt-get purge -y --auto-remove curl \
    && rm -rf /var/lib/apt/lists/*
ENV PATH="/usr/lib/postgresql/16/bin:${PATH}"

# Tell Puppeteer to use the system Chromium instead of its bundled
# binary (which we explicitly skipped downloading in the builder).
# `/usr/bin/chromium` is the canonical Debian install location for the
# `chromium` apt package.
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium

# Create non-root user (Debian-style: groupadd + useradd with home dir
# so Chromium has a writable HOME for its temp/profile files).
RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs --create-home --shell /usr/sbin/nologin nodejs

# Copy built files
COPY --from=builder --chown=nodejs:nodejs /app/dist ./dist
COPY --from=builder --chown=nodejs:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=nodejs:nodejs /app/package*.json ./
COPY --from=builder --chown=nodejs:nodejs /app/prisma ./prisma
COPY --from=builder --chown=nodejs:nodejs /app/prisma.config.js ./
COPY --from=builder --chown=nodejs:nodejs /app/certs ./certs

# Create writable directories for non-root user
RUN mkdir -p uploads logs && chown nodejs:nodejs uploads logs

# Switch to non-root user
USER nodejs

# Expose port
EXPOSE 5000

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:5000/health/live', (r) => process.exit(r.statusCode === 200 ? 0 : 1))"

# The commit this image was built from, so Sentry tags every error with the
# release that threw it ("first seen in", regressions). CD passes github.sha;
# a local build leaves it empty and the SDK then sends no release. Declared
# last, so its new value each build reuses every cached layer above.
ARG SENTRY_RELEASE=
ENV SENTRY_RELEASE=${SENTRY_RELEASE}

# Start the server
CMD ["node", "dist/index.js"]
