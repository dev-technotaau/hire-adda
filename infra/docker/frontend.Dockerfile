# Build Stage. Both stages pin Alpine 3.24, so a Node upgrade (24, from 22 in
# Oct 2026) moves only Node.
FROM node:24-alpine3.24 AS builder
WORKDIR /app
# Copy package files
COPY package.json package-lock.json ./
RUN npm ci
COPY . .

# Build-time env vars — baked into Next.js static output by `npm run build`
# Passed via --build-arg in CI/CD (see .github/workflows/cd.yml)
ARG NEXT_PUBLIC_API_URL
ARG NEXT_PUBLIC_SOCKET_URL
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_SUPPORT_EMAIL
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID
ARG NEXT_PUBLIC_LINKEDIN_CLIENT_ID
ARG NEXT_PUBLIC_WEBAUTHN_RP_ID
ARG NEXT_PUBLIC_FIREBASE_API_KEY
ARG NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
ARG NEXT_PUBLIC_FIREBASE_PROJECT_ID
ARG NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
ARG NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
ARG NEXT_PUBLIC_FIREBASE_APP_ID
ARG NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID
ARG NEXT_PUBLIC_FIREBASE_DATABASE_URL
ARG NEXT_PUBLIC_FIREBASE_VAPID_KEY
ARG NEXT_PUBLIC_GA_ID
ARG NEXT_PUBLIC_GTM_ID
ARG NEXT_PUBLIC_FB_PIXEL_ID
# Behavioural analytics (free)
ARG NEXT_PUBLIC_CLARITY_ID
ARG NEXT_PUBLIC_CONTENTSQUARE_ID
# Ad pixels — retargeting + conversion
ARG NEXT_PUBLIC_LINKEDIN_PARTNER_ID
ARG NEXT_PUBLIC_PINTEREST_TAG_ID
ARG NEXT_PUBLIC_REDDIT_PIXEL_ID
ARG NEXT_PUBLIC_TWITTER_PIXEL_ID
ARG NEXT_PUBLIC_TIKTOK_PIXEL_ID
ARG NEXT_PUBLIC_QUORA_PIXEL_ID
ARG NEXT_PUBLIC_BING_UET_TAG_ID
ARG NEXT_PUBLIC_SNAP_PIXEL_ID
# Product analytics
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
# Cloudflare Web Analytics manual beacon
ARG NEXT_PUBLIC_CF_BEACON_TOKEN
# Adobe Experience Platform Launch (optional, paid)
ARG NEXT_PUBLIC_ADOBE_LAUNCH_URL
# Last-modified site timestamp — CI populates this from
# `git log -1 --format=%cI` so the site's <meta name="last-modified">
# and `article:modified_time` reflect the actual commit date of every
# deploy. Empty in local builds → SEO_CONFIG falls back to its static
# default (only matters for prod-style image testing).
ARG NEXT_PUBLIC_SITE_LAST_MODIFIED
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ARG NEXT_PUBLIC_SENTRY_DSN
ARG NEXT_PUBLIC_ENABLE_MOCK_DATA
ARG NEXT_PUBLIC_MAINTENANCE_MODE
ARG NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME
ARG NEXT_PUBLIC_R2_PUBLIC_URL
ARG NEXT_PUBLIC_VAPID_PUBLIC_KEY
ARG NEXT_PUBLIC_NOMINATIM_BASE_URL
ARG NEXT_PUBLIC_RAZORPAY_KEY_ID
# WhatsApp attachments: the size past which a file goes straight to storage,
# that storage's origin (it joins the CSP's connect-src), and the country code
# a pasted 10-digit number is taken to be in
ARG NEXT_PUBLIC_MAX_UPLOAD_MB
ARG NEXT_PUBLIC_R2_UPLOAD_ORIGIN
ARG NEXT_PUBLIC_DEFAULT_COUNTRY_CODE
# Raise the V8 old-space limit for the build.
#
# `next build` OOM'd here with "FATAL ERROR: Reached heap limit Allocation
# failed - JavaScript heap out of memory" (exit 134 / SIGABRT). Node picks a
# default max-old-space from available memory, which is below what prerendering
# this app now needs.
#
# It got heavier for a specific reason: MaintenanceGate used to short-circuit
# every route to a spinner during render, so prerendering produced trivial
# output. Removing that (so crawlers get real HTML) means each route now
# renders its full component tree at build time. Correct behaviour, higher peak
# memory — so the limit has to be raised rather than the fix reverted.
#
# Set as ENV, not inline, so it also covers any other node invocation in this
# stage. Not set in package.json: `NODE_OPTIONS=... next build` is POSIX-only
# syntax and would break local Windows builds (cross-env is not a dependency).
# Raised from 4096 (24 Oct 2026) for headroom as the app grew: the external
# jobs console and the company claim pages added about 40 routes, and the
# backend build in the same CD run had just outgrown its default limit.
ENV NODE_OPTIONS=--max-old-space-size=6144

# The commit being built. Sentry's build plugin stamps it into the browser and
# server bundles, so every error carries the release that threw it, and files
# the source maps it uploads under that release. CD passes github.sha; a local
# build leaves it empty and Sentry then has no release.
ARG SENTRY_RELEASE=
ENV SENTRY_RELEASE=${SENTRY_RELEASE}

# Type-checked here, in a step of its own, rather than inside `next build`:
# Next checks the types while the compiled app is still in memory, and on 16 Nov
# 2026 (00f18e39) that peak got CD's build killed for memory. `next typegen`
# first writes the route types the build's own check would have used (the
# page and layout validator included), so this covers the same ground; the
# build below then skips its copy of the check (next.config.ts).
RUN npx next typegen && npm run type-check

# Disk, too: this stage (npm ci, the build, and CD's cache export of every layer)
# needs most of a hosted runner's free disk, so CD frees the runner's unused
# toolchains before building and keeps 25 GB clear of its swap file
# (.github/workflows/cd.yml, 17 Nov 2026).

# Sentry token mounted as secret, not baked into layer
RUN --mount=type=secret,id=SENTRY_AUTH_TOKEN \
    SENTRY_AUTH_TOKEN=$(cat /run/secrets/SENTRY_AUTH_TOKEN 2>/dev/null) \
    NEXT_SKIP_BUILD_TYPECHECK=1 npm run build

# Production Stage
FROM node:24-alpine3.24 AS runner
WORKDIR /app
ENV NODE_ENV=production

# Don't run as root
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
# The pod's ceiling: "busy" at once instead of more renders than memory holds,
# and a per-address limit on page renders (request-guard.cjs)
COPY --from=builder --chown=nextjs:nodejs /app/request-guard.cjs ./request-guard.cjs

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# Idle connections stay open longer than the proxies in front keep reusing them
# (Envoy, the front door, 55 s; our nginx, 60 s). With Node's default 5 s the
# server closed connections a proxy was about to send a request down:
# "connection reset by peer", retried for GETs but a 502 for every POST
# (/api/track, 6 Dec 2026, then behind ingress-nginx).
# The standalone server.js reads it.
ENV KEEP_ALIVE_TIMEOUT=65000

HEALTHCHECK --interval=30s --timeout=10s --retries=3 --start-period=30s \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/ || exit 1

# The same commit for the server-side SDK, which reads SENTRY_RELEASE before the
# value stamped into its bundle. Declared last, so each build's new value
# reuses every cached layer above.
ARG SENTRY_RELEASE=
ENV SENTRY_RELEASE=${SENTRY_RELEASE}

CMD ["node", "--require", "./request-guard.cjs", "server.js"]
