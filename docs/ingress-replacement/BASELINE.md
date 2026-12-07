# Front door baseline (Phase 0), 7 Dec 2026

What today's front door (ingress-nginx v1.15.1, chart 4.15.1) does and costs, measured read-only on 7 Dec 2026. The new front door is checked against this. The checks themselves are in `infra/tests/edge-parity/parity.mjs`; numbers like E14 refer to [PLAN.md §2.3](PLAN.md).

## 1. Parity suite on today's front door

| Run                                                | Passed | Failed | Known gaps |
| -------------------------------------------------- | ------ | ------ | ---------- |
| Straight to the server (`--mode origin`, port 443) | 72     | 0      | 7          |
| Through Cloudflare (`--mode public`)               | 45     | 0      | 7          |

The 7 known gaps are G1 (mail auto-setup: autoconfig and autodiscover serve the controller's self-signed certificate, so no mail app can use them) and G3 (an XSS test on `/api/v1/auth/login` passes; the same test on any other API path gets 403).

Measured, not assumed:

- Every web certificate is RSA-2048 from Let's Encrypt and expires on 24 Jan 2027. cert-manager will renew them from **25 Dec 2026** over HTTP-01 through ingress-nginx, so renewals must move to DNS-01 before then.
- The origin offers X25519MLKEM768, X25519 and P-256; TLS 1.2 and 1.3.
- HSTS from the origin is `max-age=31536000; includeSubDomains` on every host (Cloudflare adds `preload` on the proxied ones).
- HTTP answers 308 to HTTPS at the origin; Cloudflare answers its own 301 first.
- Over-size bodies get 413 for every limit in E14, including the 1 MB default on grafana and logs (no `proxy-body-size` there).
- Sticky cookies: `FRONTEND_SERVERID` and `SERVERID`, `Max-Age=3600; Path=/; Secure; HttpOnly`, not set again while the browser sends them.
- The firewall inspects every header (Shellshock in a custom header gets 403 on the API), skips webhooks, the partner API and Socket.IO, and lets the "ARJ Associate" search and PostHog's cookie through.

## 2. Hosts and DNS

| Host                                                               | DNS                      | IPv6                                  |
| ------------------------------------------------------------------ | ------------------------ | ------------------------------------- |
| hireadda.in, www, api, grafana, logs, argocd, mta-sts              | Cloudflare-proxied       | Cloudflare's                          |
| mail.hireadda.in, autoconfig.hireadda.in, autodiscover.hireadda.in | DNS-only: 145.223.19.154 | **2a02:4780:12:8ef5::1** (the server) |

The direct hosts are reached over IPv6 too. The cluster's pods are IPv4-only, so the new front door must run on the server's own network (host networking, dual-stack), as ingress-nginx does.

## 3. The server

| What                        | Value                                                                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Kubernetes                  | k3s v1.34.5, one node (`mail`); ServiceLB and Traefik disabled                                                                                  |
| Ports in use                | 22, 25, 53, 80, 443, 465, 587, 993, 2525, 5432, 6443, 6444, 8181, **8443** (ingress-nginx's admission webhook), 9100, 10010, 10245–10259, 65529 |
| Free for the new front door | **10443** (HTTPS) and **10080** (HTTP)                                                                                                          |
| Firewall (UFW)              | 22 limited; 80, 443, 25, 465, 587, 993, 2525 open to all (IPv4 and IPv6)                                                                        |
| Load and usage              | 2.1 cores (30%), 16.3 GiB memory (58%)                                                                                                          |

Versions: Argo Rollouts v1.9.0 (chart 2.40.9, not pinned in Ansible), Argo CD v3.3.8, cert-manager v1.20.2, kube-prometheus-stack 82.13.6, sealed-secrets 0.36.6, Velero 1.18.0, fluent-bit 5.0.3. No Gateway API CRDs installed. Namespaces have PSA labels except `ingress-nginx`, `argocd`, `argo-rollouts`, `cert-manager` and `velero`.

## 4. Certificates

| Certificate (namespace/name)                | Names                        | Issuer               | Owner                                 |
| ------------------------------------------- | ---------------------------- | -------------------- | ------------------------------------- |
| hire-adda/frontend-hireadda-tls             | hireadda.in, www, mta-sts    | letsencrypt-prod     | Ingress frontend-ingress              |
| hire-adda/api-hireadda-tls                  | api.hireadda.in              | letsencrypt-prod     | Ingress api-auth-ingress              |
| hire-adda/mail-hireadda-tls                 | mail.hireadda.in             | letsencrypt-prod     | Ingress mail-ingress                  |
| hire-adda/grafana-hireadda-tls              | grafana.hireadda.in          | letsencrypt-prod     | Ingress grafana-ingress               |
| hire-adda/logs-hireadda-tls                 | logs.hireadda.in             | letsencrypt-prod     | Ingress logs-ingress                  |
| argocd/argocd-tls, argocd/argocd-server-tls | argocd.hireadda.in           | letsencrypt-prod     | Ingress argocd-server (Argo CD chart) |
| mail-tls/mail-tls                           | mail.hireadda.in (SMTP/IMAP) | letsencrypt-prod-dns | none (explicit, ECDSA)                |

All web certificates are issued by ingress-shim from the Ingress annotation. Argo CD's server also uses `argocd-server-tls` for its own HTTPS, so the new front door can check it against the public CAs.

## 5. Traffic, last 7 days (Prometheus, ingress-nginx metrics)

| Host                | Requests/s avg | Peak  | 5xx share | p95               | p99     |
| ------------------- | -------------- | ----- | --------- | ----------------- | ------- |
| hireadda.in         | 4.09           | 16.56 | 0.14%     | 0.267 s           | 1.918 s |
| api.hireadda.in     | 0.075          | 2.21  | 0.63%     | 0.017 s           | 0.063 s |
| www.hireadda.in     | 0.022          | 2.09  | 0.02%     | 0.015 s           | 0.330 s |
| grafana.hireadda.in | 0.019          | 9.89  | 2.11%     | 10 s (long polls) | 10 s    |
| logs.hireadda.in    | 0.011          | 1.02  | 0%        | 0.005 s           | 0.008 s |
| mail.hireadda.in    | 0.008          | 0.06  | 0%        | 0.023 s           | 0.025 s |
| argocd.hireadda.in  | 0.005          | 2.08  | 0%        | 0.021 s           | 0.161 s |
| mta-sts.hireadda.in | 0.003          | 2.07  | 0%        | 0.010 s           | 0.022 s |

- api.hireadda.in: 1,874 answers of 403 and 287 of 503 in 7 days.
- hireadda.in: 3,253 answers of 503 in 7 days (frontend-ingress has no rate limit, so these come from the website or from deploys).
- `/api/v1/auth/login` and `/register` on api.hireadda.in (api-auth-ingress): **no requests in 7 days**. Browser sign-in goes through the website's BFF, so blocking there (D3) can't affect visitors.
- The controller: 0.03 cores on average, 0.31 at peak; memory up to **1,626 MiB**, mostly page cache from its audit log.

## 6. The firewall (ModSecurity 3, OWASP CRS 4.22.0)

Effective settings: `SecRuleEngine DetectionOnly` (blocking only where a route turns it on), `SecRequestBodyAccess On`, `SecRequestBodyLimit 13107200`, `SecRequestBodyNoFilesLimit 131072`, `SecRequestBodyLimitAction Reject`, `SecRequestBodyJsonDepthLimit 512`, `SecArgumentsLimit 1000`, `SecPcreMatchLimit 1000`, `SecResponseBodyAccess On`, `SecAuditEngine RelevantOnly`, `SecAuditLogParts ABIJDEFHZ`, concurrent audit log. CRS defaults (paranoia level 1, inbound threshold 5).

- **Only request rules are loaded** (REQUEST-900 to REQUEST-949). No response rule exists in ingress-nginx's include list, and none appears in the audit log. A firewall that sees requests only therefore covers everything today's does.
- **The audit log is 5.1 GB for 19 days** (1,055,405 entries in 30 days) in the controller pod, because `SecAuditLogRelevantStatus "^(?:5|4(?!04))"` records every 4xx and 5xx answer, not just rule matches.
- Rule hits in a 60,000-entry sample: 949110 (anomaly score) 52,835; 920420 (content type) 42,781; 942290 4,548; 930130 2,386; 933150 2,361; 920340 1,590; 920440 723; 920350 138; 942100 78; then fewer than 30 each.

## 7. What this changes in the plan

- The new front door listens on **10443 and 10080**, not 8443 (taken).
- It runs with host networking and dual-stack listeners, so IPv6 keeps working for the direct mail hosts.
- The final port swap becomes a firewall redirect (443 → 10443, 80 → 10080) instead of stopping one controller and starting another: instant, and removing it is the rollback.
- Renewals move to DNS-01 before 25 Dec 2026.
- The firewall keeps ModSecurity and the OWASP CRS, now OWASP's own image (CRS 4.25.2 LTS), checking each request for Envoy. It logs rule matches only, to the log store, instead of every 4xx/5xx to the pod's disk.
