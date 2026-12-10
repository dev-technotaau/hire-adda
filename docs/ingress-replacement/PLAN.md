# Replacing ingress-nginx, fixing our own nginx, and a free page cache: plan

**Status (7 Dec 2026):** the owner chose Envoy Gateway and answered every decision (section 13). Phases 0 to 3 are **built in the repository**: Phase 0's results are in [BASELINE.md](BASELINE.md), and the order in which Phase 3 goes live on the server, with its checks and rollbacks, is [RUNBOOK.md](RUNBOOK.md). Nothing on the server changes until the owner approves each step there. Where the build differs from the text below, section 16 says how and why. **Since 12:24 UTC on 7 Dec 2026 every site runs through Envoy Gateway** (RUNBOOK step 9, the port swap); ingress-nginx was removed the same afternoon (RUNBOOK step 11). The page cache (Phase 2) is on for every group since 15:32 UTC the same day; the RUNBOOK's status says what is left.

This plan replaces item 5 of the post-quantum plan ([docs/post-quantum/PLAN.md](../post-quantum/PLAN.md)). The rest of that plan stays deferred. Doing this also completes that plan's item 1 (post-quantum key exchange pinned rather than left to a default).

**Rules that apply to every step:**

- Every `kubectl` or `helm` write needs the owner's OK, one change at a time, with its rollback ready.
- Never restart k3s. Never load-test production.
- Keep `infra/ansible/playbooks/03-post-install.yml` in step with every helm change made on the server.
- Never print secret values. Seal new values with `kubeseal --raw`.
- Nothing old is switched off until its replacement has passed the same tests.

---

## 1. Summary

**Why.** ingress-nginx is the front door for every site. Kubernetes retired it on 24 March 2026, so it gets no more releases or security fixes. Ours (v1.15.1) carries its own copies of nginx, OpenSSL and ModSecurity, frozen at that point, on the one part of the system the whole internet talks to.

**What, in order:**

| Phase | What                                                                                                                      | Risk       | Effort                           |
| ----- | ------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------- |
| 0     | Record exactly what the front door does today, and turn it into an automated test (the parity suite)                      | None       | 1.5 days                         |
| 1     | Our own nginx: the 1.30 stable branch, pinned; 2 copies; never both down                                                  | Low        | 0.5 day                          |
| 2     | Page cache inside the website, behind a switch                                                                            | Low–medium | 3 days, then a week to switch on |
| 3     | Replace ingress-nginx: decouple, bake-off, run the new front door beside the old one, move one site at a time, swap ports | Medium     | 12 days over about 6 weeks       |

**Recommendation:** Envoy Gateway is the front-runner. It is the only candidate that covers every must-keep in its free version, including the OWASP firewall inside the proxy (Coraza). NGINX Gateway Fabric is the choice if staying on nginx matters more: its firewall needs the paid NGINX Plus, so the free OWASP rules would need another home. Traefik is a workable third. A bake-off on a throwaway cluster decides it (section 4.3).

**Downtime:** none for the Cloudflare-proxied sites. Each one moves with a Cloudflare rule that can be removed in seconds. The three sites visitors reach directly (mail, autoconfig, autodiscover) see a few seconds' gap during one planned port swap (section 8.7).

---

## 2. What runs today (checked 7 Dec 2026)

### 2.1 Request paths

| Request                                                                    | Path                                                   |
| -------------------------------------------------------------------------- | ------------------------------------------------------ |
| Web pages (hireadda.in, www)                                               | Cloudflare → **ingress-nginx** → website (Next.js)     |
| The website's server calling the API (sign-in, dashboards, page data)      | website → **our nginx** → API                          |
| api.hireadda.in (webhooks, social sign-in, partner API, sign-in, register) | Cloudflare → **ingress-nginx** → API                   |
| Webmail, Grafana, logs, browser telemetry (`/otel/`)                       | (Cloudflare →) **ingress-nginx** → **our nginx** → app |

Pages and the API skip our nginx on purpose: canary deploys split traffic in the ingress, which only works when the ingress points straight at the website and API Services (commit `fd7e0b50`, 25 Mar 2026). The replacement keeps that shape.

### 2.2 Sites

| Host                                              | Through Cloudflare | Goes to                                  | Certificate secret      | Notes                                                                             |
| ------------------------------------------------- | ------------------ | ---------------------------------------- | ----------------------- | --------------------------------------------------------------------------------- |
| hireadda.in, www.hireadda.in                      | Yes                | website (`frontend:3000`)                | `frontend-hireadda-tls` | Sticky cookie `FRONTEND_SERVERID`; canary deploys                                 |
| hireadda.in `/otel/`                              | Yes                | our nginx → OTel collector               | `frontend-hireadda-tls` | 2 requests a second per visitor; 64 KB                                            |
| mta-sts.hireadda.in                               | Yes                | website, `/.well-known/mta-sts.txt` only | `frontend-hireadda-tls` | Every other path 404; never a redirect (RFC 8461)                                 |
| api.hireadda.in                                   | Yes                | API (`backend:5000`)                     | `api-hireadda-tls`      | Firewall blocks here; sticky cookie `SERVERID`; canaries                          |
| api.hireadda.in `/api/v1/auth/login`, `/register` | Yes                | API                                      | `api-hireadda-tls`      | Stricter limits (exact paths)                                                     |
| mail.hireadda.in                                  | **No (direct)**    | our nginx → Roundcube                    | `mail-hireadda-tls`     | 25 MB uploads                                                                     |
| grafana.hireadda.in                               | Yes                | our nginx → Grafana                      | `grafana-hireadda-tls`  | WebSockets for 1 hour                                                             |
| logs.hireadda.in                                  | Yes                | our nginx → OpenSearch Dashboards        | `logs-hireadda-tls`     |                                                                                   |
| argocd.hireadda.in                                | Yes                | Argo CD server, over HTTPS               | `argocd-tls`            | Made by the Argo CD chart (`infra/k8s/cd/argocd-values.yaml`), not `ingress.yaml` |
| autoconfig.hireadda.in, autodiscover.hireadda.in  | **No (direct)**    | nothing                                  | none                    | Broken today (G1)                                                                 |

### 2.3 Everything the front door does today

Each item becomes one or more checks in the parity suite (Phase 0). The new front door must pass all of them, or the owner signs off a listed exception.

**TLS**

- **E1.** HTTPS for every host above, with its own certificate secret. TLS 1.2 and 1.3.
- **E2.** Post-quantum key exchange (X25519MLKEM768) offered, today only because OpenSSL 3.5's default list includes it. The new front door pins it: X25519MLKEM768, then X25519, P-256, P-384.
- **E3.** A host name it doesn't know gets the controller's fallback certificate and a 404.

**Redirects and headers**

- **E4.** HTTP to HTTPS with a 308 at the origin. Cloudflare answers its own 301 first for the proxied hosts.
- **E5.** HSTS `max-age=31536000; includeSubDomains` on HTTPS responses from the origin. Cloudflare adds `preload` on the proxied hosts. (The routes ask for 2 years; see G2.)
- **E6.** Security headers, as measured:
  - api: `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `X-XSS-Protection: 1; mode=block`, `Referrer-Policy: strict-origin-when-cross-origin`, and the short `Permissions-Policy`.
  - website and mail: `X-Frame-Options: SAMEORIGIN`, `nosniff`, `Referrer-Policy`. The website's other headers come from Next.js itself.
  - grafana and logs: `nosniff`, `X-Frame-Options: DENY`.
- **E7.** No version in the `Server` header.
- **E8.** `X-Forwarded-Proto: https` is sent to the API (ConfigMap `custom-headers`).

**The visitor's real IP**

- **E9.** The visitor IP is read from `CF-Connecting-IP`, only on connections from Cloudflare's published address ranges. On direct connections (mail) it is the connection's own address.
- **E10.** The apps receive `X-Real-IP` set to that visitor IP, overwriting anything the client sent, and `X-Forwarded-For` with it appended last.
  - The website's BFF reads `X-Real-IP` first (`frontend/src/app/api/auth/_lib/visitor-ip.ts`) and falls back to the _first_ `X-Forwarded-For` entry, which a client can forge. So `X-Real-IP` must always be set by the front door.
  - The API trusts only private hops (`trust proxy` in `backend/src/app.ts`).
  - Access logs and rate limits use the same IP.

**Limits**

- **E11.** api: 10 requests a second per visitor, bursts to 20, and 20 connections at once per visitor. Rejections answer 503 (the ingress-nginx default; G6).
- **E12.** login and register (exact paths): 1 request a second, bursts to 5, 5 connections at once, 1 MB bodies.
- **E13.** `/otel/`: 2 requests a second per visitor; 64 KB bodies.
- **E14.** Body sizes: api 10 MB (with a 128 KB body buffer), website 20 MB, mail 25 MB, login 1 MB.
- **E15.** Room for 16 KB of response headers from the website (8 buffers). The BFF's sign-in response sets 5 cookies, about 5 KB.
- **E16.** Timeouts: api and Grafana 3,600 s (WebSockets); website 60 s; 5 s to connect to an app.
- **E17.** HTTP/1.1 keep-alive to the apps, with idle connections reused for up to 60 s. The apps keep idle connections for 65 s, so the front door must stay under 65 s, or POSTs get 502s.
- **E18.** WebSockets: Socket.IO on the API, Grafana Live.

**Sticky sessions**

- **E19.** Website: cookie `FRONTEND_SERVERID` (`Max-Age=3600; Path=/; Secure; HttpOnly`) keeps a browser on one website copy. The BFF's sign-in refresh lock is per copy, so without it users get signed out.
- **E20.** API: cookie `SERVERID` (same attributes), for Socket.IO's long-polling fallback (`transports: ['websocket', 'polling']`).

**The firewall (ModSecurity + OWASP CRS 4.22.0)**

- **E21.** Every host is inspected in detection-only mode: it logs and never blocks.
- **E22.** api.hireadda.in blocks: engine on, request bodies inspected, the audit log keeps 5xx and every 4xx except 404. Six exemptions (section 8.4).
- **E23.** login and register run the rules in detection-only mode (G3).
- **E24.** The audit log stays in the controller pod. The notes on reading it apply: rule ids, messages and variable names only, never values (they hold session cookies).

**Paths**

- **E25.** api.hireadda.in answers `/metrics` and `/api/v1/internal/*` with 404. Those are for in-cluster callers only.
- **E26.** mta-sts.hireadda.in serves only `/.well-known/mta-sts.txt`, with no redirect.

**Certificates**

- **E27.** cert-manager issues the web certificates over HTTP-01, using temporary routes on the `nginx` class (`letsencrypt-prod`). `acme-solver-policy.yaml` lets the controller reach the solver pods. `mail-tls` (SMTP and IMAP) already uses DNS-01 and doesn't depend on the front door.

**Deploys**

- **E28.** Website and API deploy as canaries: Argo Rollouts sets the split in ingress-nginx (20%, then 50%, then 100%, with checks in between).
- **E29.** The website's canary checks read ingress-nginx's metrics (error rate, p95 and p99, canary against stable by `exported_service`). The API's checks use the API's own metrics.

**Monitoring and logs**

- **E30.** Helm-made ServiceMonitor; the Grafana dashboard `nginx-ingress.json`; the alert `IngressCertificateExpiringSoon` (built on `nginx_ingress_controller_ssl_expire_time_seconds`); wording in `synthetic-alerts.yaml`; runbook entries.
- **E31.** Access and error logs from the controller pod go to Loki and OpenSearch through fluent-bit. Runbooks grep them (for example "upstream sent too big header").

**Platform**

- **E32.** A DaemonSet with host networking on ports 80 and 443, because k3s's own load balancer (ServiceLB) and Traefik are disabled. Memory 512 Mi requested, 2 Gi limit; 300 s grace for open WebSockets.
- **E33.** Network rules name the `ingress-nginx` namespace in `frontend-`, `backend-`, `nginx-` and `acme-solver-policy.yaml`.
- **E34.** The namespace carries `app.kubernetes.io/part-of: hire-adda` so Prometheus reads its ServiceMonitor. Velero leaves it out of backups (`backup-schedule.yaml`). Ansible lists it (`group_vars/all.yml`).
- **E35.** The Argo CD app `hire-adda-ingress` syncs `infra/k8s/ingress`.
- **E36.** The alternative rollout files used by `deploy-k8s.sh --strategy` (`infra/k8s/cd/*rollout*.yaml`) also use nginx traffic routing.
- **E37.** Scripts and documents that name it: `infra/DR-RUNBOOK.md`, `infra/scripts/ingress-memory-limits.sh`, `migrate-to-k3s.sh`, `rollback-to-compose.sh`, `infra/runbooks/alerts.md`, `hire_adda_walkthrough.md`.
- **E38.** argocd.hireadda.in reaches the Argo CD server over HTTPS without checking its certificate (`backend-protocol: HTTPS`). The Argo CD chart makes that Ingress (`server.ingress` in `infra/k8s/cd/argocd-values.yaml`).

### 2.4 Problems found while checking (they exist today)

- **G1. Mail auto-setup is broken.** autoconfig.hireadda.in and autodiscover.hireadda.in point at the server, but nothing routes those names and there's no certificate for them, so a mail app's HTTPS lookup gets no answer. The XML is ready (ConfigMap `mail-autoconfig`), and our nginx has locations for it that nothing reaches. Decision D5.
- **G2. HSTS is 1 year, not the 2 the routes ask for.** The `hsts*` annotations don't exist in ingress-nginx, so the controller's default applies. The new front door keeps 1 year.
- **G3. login and register are probably not blocked by the firewall.** Only `api-ingress`'s paths turn the engine on; `api-auth-ingress` has no such setting, so it most likely falls back to detection-only. Phase 0 confirms this with a harmless request. Decision D3.
- **G4. Our nginx's `login` limit never applies.** It watches `/api/auth/...`, while the BFF calls `/api/v1/auth/...`. The API's own Redis-backed `authLimiter` does the real work. Noted, not changed.
- **G5. The website's request rates and latencies exist only at the front door.** So website canary checks depend on ingress-nginx. Fixed in step 8.1b.
- **G6. Rate-limit rejections answer 503, not 429.** Kept by default; decision D4.
- **G7. The server can be reached without Cloudflare** (post-quantum plan, side finding). Out of scope. The new front door keeps today's behaviour, and Cloudflare Authenticated Origin Pulls can follow later.
- **G8. Argo Rollouts is installed from an unpinned chart.** Pinned in step 8.1d.
- **G9. The webmail has no robots.txt, so its sign-in page can be indexed** (found 9 Dec 2026, after the move). Fixed on the new front door: it answers mail.hireadda.in/robots.txt itself (`Disallow: /` for every crawler), and every webmail answer says `X-Robots-Tag: noindex, nofollow` (routes.yaml). The mail server isn't touched.
- **G10. The sitemaps and robots.txt leave the server uncompressed** (found 10 Dec 2026). Next.js compresses pages but not route handler answers, so a 441 KB sitemap file took 59 s to reach Cloudflare for Bingbot (gzipped: 22 KB; a jobs file 1.8 MB, gzipped 160 KB). Fixed on the front door:
  - **Route:** the sitemap addresses and robots.txt have their own route, `website-sitemaps` (routes.yaml). It has the website's filters, sits behind the `waf-detect-web` firewall, and points at the stable `frontend`.
  - **Policy:** gzip, through the `website-sitemaps` BackendTrafficPolicy.
  - **Why not the whole website:** Envoy Gateway's compressor takes Accept-Encoding off the forwarded request. On the whole website that would stop Next.js compressing pages, their data and the Markdown copies. It also compresses event streams, ignores no-transform and drops strong ETags.
  - **Settings block:** Envoy Gateway 1.9 needs `gzip: {}`. It drops a bare `type: Gzip` while still reporting the policy Accepted.
  - **Testing:** tried on edge-test first.

---

## 3. What the replacement must do

1. **Every item in 2.3**, checked by the parity suite before any traffic moves, or a signed-off exception.
2. **The same answers from both front doors** while sites move, so a site behaves the same whichever one served it.
3. **Maintained:** regular security releases. Versions pinned (chart, images by digest), updated on purpose.
4. **Fits the server:** within the budget in section 10.
5. **Reversible:** moving any site can be undone in under a minute without a deploy, and every other step has a written way back (section 9).

---

## 4. The candidates

### 4.1 Comparison

Versions current on 7 Dec 2026: Envoy Gateway 1.9, NGINX Gateway Fabric 2.9 (2.11 in progress), Traefik Proxy 3.7. "Verify" means the bake-off must confirm it.

|                                                  | Envoy Gateway                                                            | NGINX Gateway Fabric (open source)                                                                                                                               | Traefik Proxy (open source)                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Built on, maintained by                          | Envoy (CNCF), Envoy project                                              | nginx, F5                                                                                                                                                        | Traefik (Go), Traefik Labs                                                            |
| Free OWASP firewall inside the proxy             | **Yes:** Coraza (an OWASP project) as an extension, attached per route   | **No:** F5's firewall needs NGINX Plus (paid). Free paths: a custom image with ModSecurity (unsupported), or Cloudflare Pro's managed rules (proxied hosts only) | Coraza as a plugin. Traefik's ModSecurity-annotation support is in Traefik Hub (paid) |
| Post-quantum key exchange pinned                 | Yes: `ecdhCurves` in ClientTrafficPolicy                                 | Via a snippet; needs OpenSSL 3.5+ in its image (verify)                                                                                                          | Yes (Go 1.24+); `curvePreferences`                                                    |
| Visitor IP only from Cloudflare's ranges (E9)    | Yes: `X-Forwarded-For` with Cloudflare's ranges as trusted CIDRs         | Yes: `X-Forwarded-For` with trusted addresses                                                                                                                    | Yes: trusted IPs for `X-Forwarded-For`                                                |
| `X-Real-IP` set to the visitor (E10)             | Not by default; must be added (verify)                                   | Yes, by default                                                                                                                                                  | Verify (behind Cloudflare it may carry Cloudflare's address)                          |
| Requests per visitor (E11–E13)                   | Yes (local rate limit per client IP)                                     | Yes (RateLimitPolicy)                                                                                                                                            | Yes (RateLimit middleware)                                                            |
| Connections at once per visitor (E11, E12)       | **No** per-IP cap (Cloudflare and the apps' limits cover it)             | Yes (`limit_conn` by snippet)                                                                                                                                    | Yes (InFlightReq)                                                                     |
| Sticky cookie (E19, E20)                         | Yes (cookie hashing)                                                     | Yes since 2.8 (its API is changing)                                                                                                                              | Yes                                                                                   |
| Raw configuration when nothing else fits         | EnvoyPatchPolicy                                                         | SnippetsFilter, SnippetsPolicy                                                                                                                                   | None (middlewares only)                                                               |
| Fixed responses (G1's XML)                       | Yes (direct response)                                                    | Yes (snippet)                                                                                                                                                    | Through a small service                                                               |
| Canaries with Argo Rollouts                      | Gateway API plugin                                                       | Gateway API plugin                                                                                                                                               | Traefik router or Gateway API plugin                                                  |
| Metrics per stable/canary Service                | Per route rule, not per Service (step 8.1b removes the need)             | Basic in open source (verify)                                                                                                                                    | Per Service                                                                           |
| Ports 80/443 on the node, no load balancer (E32) | EnvoyProxy patch: host networking, or host ports                         | NginxProxy patch: DaemonSet with host networking                                                                                                                 | Helm values                                                                           |
| Migration help                                   | ingress2gateway 1.0 has an Envoy Gateway output                          | ingress2gateway's standard output only                                                                                                                           | Reads about 85 ingress-nginx annotations directly                                     |
| Main cost or risk                                | Coraza's CPU and memory (one report: about 14 ms added in a simple case) | No free firewall in the proxy                                                                                                                                    | Plugin firewall; every snippet rewritten as middlewares                               |

### 4.2 Recommendation

- **Envoy Gateway** first. It covers every must-keep in its free version except a per-visitor connection cap (E11, E12). Cloudflare's own limits and the apps' Redis-backed limits cover that, and the owner signs it off as an exception.
- **NGINX Gateway Fabric** if staying on nginx outweighs the firewall. Then api.hireadda.in's blocking moves either to Cloudflare Pro's managed rules ($20 a month, proxied hosts only) or to an nginx image we build with ModSecurity and maintain ourselves. Detection logging on the other hosts would stop unless the same is done.
- **Traefik** third: workable, but the firewall is a plugin and the snippets have no equivalent.

### 4.3 The bake-off (decides it)

- **Where:** a throwaway k3s cluster in CI or on a spare machine, built from the same manifests: website and API images, our nginx, cert-manager with a test certificate authority. Never production.
- **Who:** Envoy Gateway and NGINX Gateway Fabric. Traefik only if one of them fails a must-keep.
- **What runs:**
  - the parity suite (every E-item);
  - the firewall set: the CRS regression tests (go-ftw) plus our own cases (PostHog cookie, the "ARJ Associate" search, a Meta webhook body, a 5 MB partner push, Socket.IO), compared request by request with ingress-nginx;
  - a canary run on a test app, measuring the real split;
  - the keep-alive test (POSTs on reused connections), a 20 MB upload, a long WebSocket;
  - forged `CF-Connecting-IP`, `X-Real-IP` and `X-Forwarded-For` from a non-Cloudflare address: all ignored;
  - a load test: CPU, memory and latency per request, with and without the firewall.
- **Pass:** every E-item green or signed off; firewall decisions identical to ingress-nginx's on the same requests; p95 latency within 10 ms of today; CPU and memory within section 10.
- **Output:** a scored table in this folder, and the owner's choice (D1).

---

## 5. Phase 0: baseline and safety net (read-only, 1.5 days)

1. **Live behaviour.** For every host and path in 2.2, record status, redirects, headers and cookies, both through Cloudflare and straight to the server (`curl --resolve host:443:<server IP>`). Saved as `docs/ingress-replacement/BASELINE.md`.
2. **Configuration.** Export the live Helm values, the controller ConfigMap and the effective ModSecurity settings (engine mode, body limits, CRS version). No secrets.
3. **The parity suite,** `infra/tests/edge-parity/`: one check per E-item, runnable against any front door on any port. It must pass against ingress-nginx today; that proves the baseline is right.
4. **Firewall baseline.** The last 30 days of audit hits by rule id and path, names only, never values. They become regression cases.
5. **Metrics baseline.** Requests, 5xx and p95/p99 per host, and the controller's CPU and memory, for comparison after each move.
6. **Versions.** Argo Rollouts, cert-manager, Gateway API CRDs (none expected), k3s.
7. **G3.** One harmless GET to `/api/v1/auth/login` carrying a CRS test string: passing confirms detection-only.
8. **Cloudflare settings.** SSL mode (must be Full (strict)), existing Origin Rules (the free plan allows 10), Always Use HTTPS, the HSTS setting.

---

## 6. Phase 1: our own nginx (0.5 day, independent of the rest)

**Changes** in `infra/k8s/apps/nginx/`:

- **Image:** `nginx:1.30.<latest patch>-alpine`, pinned by tag and digest. Today it runs `1.27-alpine`, a branch that stopped getting fixes in April 2025.
- **Two copies.** Rolling updates start the new copy before stopping an old one (`maxSurge: 1`, `maxUnavailable: 0`). A PodDisruptionBudget (`minAvailable: 1`) stops maintenance from taking both down.
- **Graceful stop.** A 5 s `preStop` pause lets the Service drop a copy before it stops. The image's stop signal makes nginx finish open requests. Grace period 60 s, so Grafana's WebSockets reconnect cleanly.
- **Rate limits are counted per copy.** Keep the numbers (recommended): one visitor's budget can reach at most twice today's, and the API's own Redis-backed limiters stay the real limits. Halving them instead risks false 503s on busy pages, which happened before at 10 requests a second.
- **A CI check** runs `nginx -t` on the ConfigMap with the 1.30 image (service names mapped with `--add-host`), so a broken config never reaches the cluster.
- Resources stay 25m CPU and 64 Mi each.

**Checks:** both copies Ready; the parity checks for mail, Grafana, logs and `/otel/`, and the website's API calls; delete one copy during traffic and see no failed requests.

**Rollback:** revert the commit; Argo CD restores one copy of 1.27.

---

## 7. Phase 2: page cache inside the website (3 days, then a week to switch on)

**How it works** (in `frontend/src/proxy.ts`, after the existing homepage sign-in redirect):

1. **Fill.** On a miss, the proxy fetches the page from its own copy with a secret header. With that header the page renders with a fixed placeholder where the security code (CSP nonce) goes.
2. **Store.** The copy is kept in memory: capped at 128 MB per website copy, stored outside the JavaScript heap, evicted least-recently-used.
3. **Serve.** Every visitor gets the stored copy with the placeholder replaced by a fresh security code, in the HTML, the page data and the `Content-Security-Policy` header.
4. **One fill at a time.** Concurrent misses for the same page wait for one fill.

**Cache key:** the full address, minus tracking parameters (`utm_*`, `gclid`, `fbclid`).

**Kept for:** job lists, city, role and category pages 2–5 minutes; job pages 5–10; company pages 10–30; static pages an hour.

**Never cached:**

- anything but GET and HEAD;
- `/api/*`, `/auth/*`, `/portal*`, `/go/*` and every dashboard;
- Next.js data requests (`RSC: 1`, `_rsc`);
- `?ha_heatmap=1`;
- responses with `Set-Cookie`, anything but a 200, and pages larger than a set size.

**Before switching on:**

- **Audit every public route** for anything per visitor besides the nonce: `cookies()`, `headers()`, location or browser checks, tokens in forms, trace ids. A test renders each page twice and fails if anything other than the placeholder differs.
- **Metrics** on `/api/metrics`: hits, misses, bypasses, failed fills, bytes stored.
- **A switch,** `PAGE_CACHE_ENABLED`, off by default, with per-group switches.

**Switch-on order:** homepage and `/jobs`, then job pages, then company pages, then static pages, watching each for a day.

**Why it's safe with canaries:** each website copy has its own cache, so a canary copy never serves pages rendered by the stable version, or the other way round. It doesn't depend on the front door at all.

**Rollback:** set the switch off; no deploy needed.

---

## 8. Phase 3: replace ingress-nginx

### 8.1 Decouple first (on today's front door, no visible change; 3 days)

- **a. Certificates on DNS-01.** Explicit `Certificate` resources with the same secret names, issued by `letsencrypt-prod-dns` (the issuer `mail-tls` already uses, through Cloudflare's DNS). Renewals then no longer depend on the front door or port 80. Test on `letsencrypt-staging` first. Keys stay RSA-2048 for now; ECDSA is the post-quantum plan's item 2 (D6).
- **b. Website request metrics in the app.** A request counter by status class and a duration histogram, on `/api/metrics`. Run them beside the ingress numbers for a week, then point the website's canary checks (and the alternative rollout files, E36) at them. Canaries then work the same on either front door.
- **c. Certificate expiry alert** from cert-manager's metrics instead of the controller's. Keep both until the end.
- **d. Pin Argo Rollouts** (chart and image) and add the Gateway API plugin, pinned with its sha256 in `argo-rollouts-config`. It does nothing until a Rollout uses it.
- **e. Gateway API CRDs:** the version the chosen controller needs, pinned, standard channel (experimental only if a feature requires it).

### 8.2 Bake-off

Section 4.3. Its result picks the controller (D1). The steps below are written for Envoy Gateway, with notes where NGINX Gateway Fabric differs.

### 8.3 Install the new front door beside the old one (2 days)

- **Install:** a pinned Helm chart, in a new Ansible task, in its own namespace labelled for Prometheus (E34). Its routes go in a new folder, `infra/k8s/gateway/`, with its own Argo CD app, so old and new can be changed and removed separately.
- **Listeners on 8443 (HTTPS) and 8080 (HTTP) only**, through host networking or host ports. The server's firewall (UFW) opens 8443 and 8080 to Cloudflare's address ranges only.
- **One Gateway** with a listener per host, using the **existing** certificate secrets.
- **Routes** generated with ingress2gateway from `ingress.yaml`, then finished by hand to every E-item:
  - security headers per host (E6);
  - the 404 paths (E25, E26);
  - limits and sizes (E11–E16), an idle timeout under 65 s to the apps (E17), WebSockets (E18);
  - sticky cookies with the same names and attributes (E19, E20);
  - `X-Forwarded-Proto` (E8), and `X-Real-IP` set from the verified visitor IP (E10);
  - Argo CD over HTTPS to its server (E38).
- **Visitor IP:** trusted `X-Forwarded-For` from Cloudflare's ranges only; the same list as today, updated when Cloudflare changes it.
- **Post-quantum TLS:** X25519MLKEM768, X25519, P-256, P-384, in that order (E2).
- **Network rules:** add the new front door next to `ingress-nginx` in the frontend, backend and nginx policies (E33).
- **Monitoring:** ServiceMonitor, a dashboard, and alerts for the proxy down, a 5xx spike and a jump in firewall blocks.
- **Before any traffic:** the parity suite against port 8443 for every host, all green.

### 8.4 The firewall on the new front door

| Today (ingress-nginx)                                                                    | New (Coraza, CRS pinned to 4.22.0 first, upgraded later on its own)                                           |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Every host: detection-only (E21)                                                         | A detection-only policy on the Gateway, if its CPU cost fits (D2)                                             |
| api.hireadda.in: engine on, bodies inspected, audit log for 5xx and 4xx except 404 (E22) | A blocking policy on the api route with the same settings and the same body limits                            |
| 1010, 1011: `/socket.io/` and WebSocket upgrades skipped                                 | A separate route rule for `/socket.io/` with no firewall attached                                             |
| 1012: `/api/v1/webhooks/` skipped                                                        | A separate route rule with no firewall                                                                        |
| 1014: `/api/v1/partner/` skipped, bodies not read                                        | A separate route rule with no firewall                                                                        |
| 1015: rule 932250 doesn't read `q` and `keyword` on the search paths                     | The same `ctl:ruleRemoveTargetById` (Coraza supports it)                                                      |
| 1013: the PostHog cookie is never inspected                                              | The same exclusion; `ctl:ruleRemoveTargetByTag` support must be verified, else a configuration-time exclusion |
| login, register: detection-only (E23, G3)                                                | Detection-only, unless the owner decides to block (D3)                                                        |
| Audit log in the controller pod (E24)                                                    | JSON audit log to the pod's output, shipped to OpenSearch; the same rule: ids and names only                  |

Before api.hireadda.in moves, the new front door must make the same decision as ingress-nginx on the regression set and on the last 30 days' hits (Phase 0, step 4).

With NGINX Gateway Fabric the firewall can't live in the proxy for free; see 4.2.

### 8.5 Canary deploys on both front doors (1 day)

- While sites are split between the two front doors, each Rollout keeps its nginx routing **and** gains the Gateway API plugin routing. Argo Rollouts has supported several routers at once since 1.2; the bake-off confirms this combination.
- A test Rollout (a small echo app on a test host) proves the split on the new front door before the real ones use it.
- After the old front door is removed, only the plugin remains.

### 8.6 Move the Cloudflare-proxied sites, one at a time (1–2 weeks elapsed)

Each move is one Cloudflare Origin Rule: "this host goes to port 8443". The free plan allows 10, enough for 7 hosts and a test host.

| Order | Host                                         | Watch before the next |
| ----- | -------------------------------------------- | --------------------- |
| 1     | A test host (new DNS name)                   | 1 day                 |
| 2     | logs.hireadda.in                             | 1 day                 |
| 3     | grafana.hireadda.in                          | 1 day                 |
| 4     | argocd.hireadda.in                           | 1 day                 |
| 5     | mta-sts.hireadda.in, www.hireadda.in         | 1 day                 |
| 6     | api.hireadda.in (firewall blocking)          | 2 days                |
| 7     | hireadda.in (most traffic, `/otel/` with it) | 2 days                |

For each, watch 5xx, latency, firewall hits, sign-ins and sticky sessions against the Phase 0 numbers, and run one canary deploy before moving the website and API (steps 6 and 7).

**Rollback:** delete the rule. Traffic goes back to ingress-nginx within seconds.

### 8.7 The direct sites and the port swap (a planned window of a few seconds)

mail, autoconfig and autodiscover don't pass through Cloudflare, so they move by swapping which front door owns ports 80 and 443:

1. Choose a quiet hour. The parity suite is green on 8443, and every proxied host has run on the new front door for 2 days.
2. Stop ingress-nginx's listeners: its DaemonSet gets a node selector that matches nothing. Its configuration is untouched, ready to come back. Cut its 300 s shutdown short with the pattern in `infra/scripts/ingress-memory-limits.sh` (used for the 16 Nov 2026 incident).
3. Add listeners on 80 and 443 to the Gateway. The direct sites answer again within seconds. If D5 says yes, autoconfig and autodiscover start working here (G1).
4. The proxied sites never notice: they're still on 8443. Then remove the Origin Rules one at a time (back to 443), and finally the 8443/8080 listeners and their UFW rules.

**Rollback:** remove 80 and 443 from the Gateway and restore ingress-nginx's node selector. It starts with its old configuration.

### 8.8 Soak, then remove the old front door (2 weeks, then 1 day)

After two clean weeks, remove:

- the ingress-nginx Helm release and its namespace, and the Ingress objects (git history keeps them);
- the Argo CD chart's own Ingress (`server.ingress.enabled: false` in `argocd-values.yaml`), now that a route serves argocd.hireadda.in;
- the `ingress-nginx` entries in the network rules, and `acme-solver-policy.yaml` (no more HTTP-01);
- nginx routing in the Rollouts and in `infra/k8s/cd/*rollout*.yaml`;
- the old dashboard, the controller-metric alert, the Ansible task, the `group_vars` entry, the Velero exclusion and the namespace definition, each replaced by its new equivalent;
- `infra/k8s/ingress/modsecurity-configmap.yaml`: its rules were never loaded and would block crawlers if they ever were. It is removed only with the owner's OK (D8).

Update `infra/DR-RUNBOOK.md`, `infra/runbooks/alerts.md`, the scripts (E37), `hire_adda_walkthrough.md`, and the post-quantum plan (item 5 done, item 1 met).

---

## 9. Rollback, step by step

| Step                          | How to undo                                                        | Time           |
| ----------------------------- | ------------------------------------------------------------------ | -------------- |
| Phase 1, our nginx            | Revert the commit                                                  | One Argo sync  |
| Phase 2, page cache           | `PAGE_CACHE_ENABLED` off                                           | Minutes        |
| 8.1a, DNS-01 certificates     | Restore the Ingress annotations; certificates stay valid meanwhile | One Argo sync  |
| 8.1b, website canary checks   | Point the checks back at the ingress metrics                       | One Argo sync  |
| 8.3, new front door installed | Uninstall; it carries no traffic yet                               | Minutes        |
| 8.6, a site moved             | Delete its Origin Rule                                             | Seconds        |
| 8.7, port swap                | Gateway off 80/443, ingress-nginx's node selector back             | Under a minute |
| 8.8, removal                  | Reinstall from git and Ansible (only after two clean weeks)        | About an hour  |

---

## 10. Resource budget

| What                                                    | CPU reserved | Memory reserved                                                                    |
| ------------------------------------------------------- | ------------ | ---------------------------------------------------------------------------------- |
| Our nginx, second copy                                  | +25m         | +64 Mi                                                                             |
| Page cache                                              | 0            | 0 reserved; up to 128 MB used per website copy, inside today's limits              |
| New front door while both run (control plane and proxy) | +0.2–0.4     | +0.5–1 GB (Coraza holds the rules once per worker thread, so set the worker count) |
| After ingress-nginx is removed                          | −0.1         | −512 Mi                                                                            |

The scaling plan puts the busiest moment at 88% of the server's memory. During the weeks both front doors run, don't start other large changes such as the search step (4a). The bake-off sets the real numbers.

---

## 11. Risks and what handles each

| Risk                                                                                        | What prevents it                                                                              |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Wrong visitor IP: rate limits, audits and sign-in alerts see Cloudflare or a forged address | E9 and E10 tests, forged-header tests from outside Cloudflare, `X-Real-IP` always overwritten |
| Users signed out (sticky cookie broken)                                                     | E19 test: parallel requests from one browser always reach one website copy                    |
| 502s on POSTs (keep-alive mismatch)                                                         | Idle timeout to the apps under 65 s; the keep-alive test                                      |
| 502 on sign-in (headers too big)                                                            | E15 test with the real sign-in response                                                       |
| Firewall blocks real users, or misses attacks                                               | Regression set, the last 30 days' hits, the api host moved late and watched                   |
| A bad release reaching everyone                                                             | Canary routing on both front doors (8.5), proved by a test Rollout first                      |
| Certificates missing on the new listeners                                                   | Same secrets; parity suite on 8443 before any traffic                                         |
| A Cloudflare rule mistake                                                                   | One host at a time; deleting the rule undoes it                                               |
| Port 8443 exposed to the internet                                                           | UFW allows only Cloudflare's ranges; closed after the move                                    |
| Server memory pressure (Coraza)                                                             | Worker count set, limits set, the bake-off's numbers, no other big changes meanwhile          |
| Certificate renewals failing (DNS-01 token)                                                 | Staging issuer first; cert-manager alerts                                                     |
| WebSockets dropping (Socket.IO, Grafana)                                                    | E16 and E18 tests; a 3,600 s timeout                                                          |
| Large uploads failing                                                                       | E14 tests at the real sizes (20 MB, 25 MB)                                                    |
| Runbooks pointing at logs that no longer exist                                              | E31 and E37 updated before removal                                                            |
| ingress-nginx still running unpatched meanwhile                                             | Keep the move short: the swap follows as soon as the proxied sites are stable                 |

---

## 12. What doesn't change

- What visitors see, the page security level, and the per-visitor security code.
- Cloudflare stays in front of the same sites.
- The apps, except the website's new request metrics (8.1b) and the page cache (Phase 2).
- The mail server and its SMTP/IMAP certificate (`mail-tls`).
- k3s itself, with ServiceLB and Traefik still disabled.

---

## 13. Decisions (answered by the owner on 7 Dec 2026)

- **D1.** The controller: **Envoy Gateway**.
- **D2.** Detection-only firewall logging: **keep it everywhere**.
- **D3.** login and register: **block like the rest of the API** (done on ingress-nginx too).
- **D4.** Rate-limit rejections: **503, as now**.
- **D5.** Mail auto-setup (G1): **fix it during the move**.
- **D6.** Certificate keys: **ECDSA P-256** (every web certificate, from the next push).
- **D7.** The port swap: **any time**.
- **D8.** The unused firewall ConfigMap: **don't remove it**.
- **D9.** Our nginx's rate limits: **kept per copy**.

---

## 14. Order and effort

| When      | What                                                    | Effort          |
| --------- | ------------------------------------------------------- | --------------- |
| Week 1    | Phase 0; Phase 1; 8.1 a–e                               | 5 days          |
| Weeks 1–2 | Phase 2 built, switched on over a week                  | 3 days          |
| Week 2    | Bake-off; D1                                            | 4 days          |
| Week 3    | 8.3–8.5: install beside the old one, firewall, canaries | 3 days          |
| Weeks 3–5 | 8.6: the proxied sites, one at a time                   | 0.5 day of work |
| Week 5    | 8.7: the port swap                                      | 0.5 day         |
| Weeks 5–7 | Soak, then 8.8                                          | 1 day           |

About 17 working days over 6–7 weeks. Phases 1 and 2 don't depend on Phase 3 and can ship on their own.

---

## 15. Sources

- Kubernetes, Ingress NGINX retirement: https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/ and https://kubernetes.io/blog/2026/01/29/ingress-nginx-statement/
- nginx releases (1.30 stable, 14 Apr 2026): https://nginx.org/2026.html and https://community.nginx.org/t/nginx-1-30-0-stable-version-released/9417
- NGINX Gateway Fabric: changelog https://github.com/nginx/nginx-gateway-fabric/blob/main/CHANGELOG.md; 2.8 (session persistence, IP lists) https://blog.nginx.org/blog/nginx-gateway-fabric-2-8-ip-allow-and-deny-lists-passive-health-checks-and-cookie-based-session-persistence; firewall (NGINX Plus) https://docs.nginx.com/nginx-gateway-fabric/waf-integration/overview/; data plane settings https://docs.nginx.com/nginx-gateway-fabric/how-to/data-plane-configuration/
- Envoy Gateway: v1.9 https://gateway.envoyproxy.io/news/releases/v1.9/; API reference https://gateway.envoyproxy.io/latest/api/extension_types/; host networking (issue 3840) https://github.com/envoyproxy/gateway/issues/3840; metrics per backend (issue 6742) https://github.com/envoyproxy/gateway/issues/6742
- Coraza on Envoy Gateway: https://docs.tetrate.io/envoy-gateway/howto/coraza and https://h2security.io/secure/coraza-waf-owasp-crs-v4-envoy/; overhead measured by Red Hat https://www.redhat.com/en/blog/creating-web-application-firewall-red-hat-openshift; Coraza https://github.com/corazawaf/coraza
- Traefik: Ingress NGINX provider https://doc.traefik.io/traefik/reference/install-configuration/providers/kubernetes/kubernetes-ingress-nginx/; 3.7 https://traefik.io/blog/traefik-proxy-3-7-is-available
- ingress2gateway 1.0: https://github.com/kubernetes-sigs/ingress2gateway/releases/tag/v1.0.0
- Argo Rollouts: several routers https://argoproj.github.io/argo-rollouts/features/traffic-management/mixed/; Gateway API plugin https://github.com/argoproj-labs/rollouts-plugin-trafficrouter-gatewayapi/releases
- Cloudflare Origin Rules (free plan: 10 rules, destination port): https://developers.cloudflare.com/rules/origin-rules/
- OWASP ModSecurity CRS images (the firewall as built): https://github.com/coreruleset/modsecurity-crs-docker
- Envoy Gateway API reference (v1.9): https://gateway.envoyproxy.io/docs/api/extension_types/

---

## 16. As built (7 Dec 2026): where it differs from the text above

| Planned                                                                                   | Built                                                                                                                                                                                                    | Why                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Listeners on 8443 and 8080                                                                | 10443 and 10080                                                                                                                                                                                          | 8443 is taken (ingress-nginx's admission webhook; BASELINE.md §3)                                                                                                                                                                                                                                                      |
| Port swap: stop ingress-nginx, then listen on 80/443                                      | The server redirects 443 to 10443 and 80 to 10080 (IPv4 and IPv6, its own addresses only); ingress-nginx keeps running                                                                                   | No gap at all, even for mail; removing the redirect is the rollback (`edge-cutover.sh`)                                                                                                                                                                                                                                |
| Firewall: Coraza inside the proxy                                                         | ModSecurity + OWASP CRS 4.25.2 (long-term support), OWASP's own image, as a service Envoy asks about each request (ext_authz)                                                                            | The same engine as today, so the same decisions; Coraza's proxy-wasm build carries CRS 4.14 with memory-leak warnings, and its dynamic-module build needs a custom Envoy. ingress-nginx loads only request rules, and so does this                                                                                     |
| CRS 4.22.0 first                                                                          | CRS 4.25.2                                                                                                                                                                                               | The long-term-support line gets security fixes; the firewall checks (E21 to E24) prove the decisions on our cases before api.hireadda.in moves                                                                                                                                                                         |
| Bake-off on a throwaway cluster                                                           | The parity suite against the real new front door before it has any traffic (SSH tunnel), then one site at a time                                                                                         | D1 was decided directly; production is never load-tested                                                                                                                                                                                                                                                               |
| 8.1a: explicit Certificates on a DNS-01 issuer                                            | The existing issuer `letsencrypt-prod` itself moved to DNS-01 (same name, same ACME account); explicit Certificates come with the removal (RUNBOOK.md step 11)                                           | Every certificate renews over DNS-01 at once without new objects or a handover                                                                                                                                                                                                                                         |
| 8.1c: an expiry alert from cert-manager                                                   | Already in place (CertificateExpiringSoon, CertificateExpiryCritical); `EdgeCertificateExpiringSoon` added for what Envoy serves                                                                         |                                                                                                                                                                                                                                                                                                                        |
| 8.1e: Gateway API CRDs on the standard channel, experimental only if a feature needs it   | v1.6.1 on the experimental channel, as Envoy Gateway's chart installs them                                                                                                                               | The chart's default. Nothing we use needs it: BackendTLSPolicy (used as v1) and named route rules have been standard since Gateway API v1.4.0, and no TCPRoute, TLSRoute, UDPRoute or XBackendTrafficPolicy exists. The standard channel would mean installing the CRDs apart from the chart, so it stays (7 Dec 2026) |
| E5: HSTS `max-age=31536000; includeSubDomains` from the origin, Cloudflare adds `preload` | The front door sends `max-age=31536000; includeSubDomains; preload` itself, the same value as Cloudflare's HSTS setting (8 Dec 2026)                                                                     | hireadda.in is on the HSTS preload list, so the apex must keep `preload`, whether or not traffic goes through Cloudflare and whatever that setting says. `preload` on the other hosts is harmless                                                                                                                      |
| One listener per host                                                                     | One HTTPS listener with every certificate: the certificate by SNI, the route by Host                                                                                                                     | As nginx does; no 404s when a browser reuses one HTTP/2 connection for two names; a broken certificate takes down only its own site                                                                                                                                                                                    |
| E11 to E13: rate and burst per site                                                       | Two buckets per limit (a burst per second and a rate per minute), per visitor, per route rule                                                                                                            | Envoy refills a bucket in full each interval, and its local limits can't share a bucket across routes. The API's own limits stay the real ones                                                                                                                                                                         |
| E11, E12: connections at once per visitor                                                 | No cap                                                                                                                                                                                                   | Envoy has none (accepted with D1); Cloudflare and the apps' limits cover it                                                                                                                                                                                                                                            |
| E14: refused on the declared Content-Length                                               | Envoy reads a body up to the site's limit (it holds it for the firewall), then answers 413                                                                                                               | The same limits; the refusal comes after the upload. Bodies wait in Envoy's memory meanwhile, and its overload manager (sized from the proxy's 1 GiB limit) refuses new requests before memory runs out                                                                                                                |
| Firewall rule 1011 (any "Upgrade: websocket" request skips the firewall)                  | Not carried over                                                                                                                                                                                         | Socket.IO, the API's only WebSocket, is skipped by its path; anywhere else the header only switched the firewall off                                                                                                                                                                                                   |
| The firewall can't be unreachable (it ran inside nginx)                                   | If it is: the API answers 503 (fails closed); other sites carry on unchecked                                                                                                                             | Two copies, a disruption budget, health checks and alerts (`EdgeFirewallUnavailable`)                                                                                                                                                                                                                                  |
| X-Forwarded-For to the apps                                                               | The visitor's address only, as ingress-nginx sends it; also X-Real-IP, X-Forwarded-Proto/-Host/-Port, X-Scheme                                                                                           | The BFF and the API read them                                                                                                                                                                                                                                                                                          |
| Firewall regex limit (`SecPcreMatchLimit`) 1,000                                          | 100,000 (OWASP's image default)                                                                                                                                                                          | The image's base rules block a request whose regex check hits the limit (rule 200005); CRS 4 patterns on a long API body can                                                                                                                                                                                           |
| HTTP/1.0; header names with underscores                                                   | Accepted; dropped (as nginx)                                                                                                                                                                             | Envoy's defaults would refuse them                                                                                                                                                                                                                                                                                     |
| Access log                                                                                | JSON, one line per request, the path without its query string                                                                                                                                            | Sign-in and reset links carry tokens in the query                                                                                                                                                                                                                                                                      |
| Mail auto-setup (D5)                                                                      | Envoy answers autoconfig and autodiscover itself, with the XML our nginx already had                                                                                                                     |                                                                                                                                                                                                                                                                                                                        |
| Argo CD (E38): HTTPS without checking the certificate                                     | HTTPS, and the server's certificate is checked (its own Let's Encrypt certificate)                                                                                                                       |                                                                                                                                                                                                                                                                                                                        |
| 8.4: a separate route rule for `/socket.io/`                                              | Its own route (`api-socketio`) under the API's policy; webhooks and the partner API (`api-exempt`) keep the 10 MB body limit without the firewall                                                        | Holding a body to enforce that limit means request buffering, and Envoy Gateway refuses WebSocket upgrades (403) on a route that buffers                                                                                                                                                                               |
| Phase 2: a test renders each page twice; only the placeholder may differ                  | `infra/tests/page-cache/render-twice.mjs` compares the values in two renders (one through Cloudflare, one straight to the server), not their order; `check-served.mjs` checks what the cache then serves | Next.js streams metadata and payload rows in a varying order, Cloudflare injects a script with per-request values, and search scores vary a little between the two search nodes: none of these is per visitor                                                                                                          |
| The front door strips `x-page-cache-fill` (the cache's own comment)                       | Envoy removes it on the website and mta-sts routes (7 Dec 2026)                                                                                                                                          | ingress-nginx never did; the cache checks the fill token anyway, but the website's request metrics trusted the header                                                                                                                                                                                                  |
| 8.4: the same decisions as ingress-nginx on the regression set and the last 30 days' hits | OWASP's CRS 4.25.2 regression requests (4,851) sent to both front doors and compared: no benign request newly blocked, 134 more attacks blocked (RUNBOOK status)                                         | The 30-day replay needs real requests, which carry session cookies, so it was left out                                                                                                                                                                                                                                 |
| Proxied sites move one at a time over about two weeks, then the swap                      | The port swap straight after the test host (7 Dec 2026, 12:24 UTC), with the canary checks moved to the app's metrics first                                                                              | The owner's call; ingress-nginx keeps running as the instant way back, and the soak (RUNBOOK step 10) is the watch period                                                                                                                                                                                              |
