# infra/k8s/gateway: the new front door (Envoy Gateway)

The front door for every site since 7 Dec 2026; it replaced ingress-nginx, which is removed. Why and in what order: [docs/ingress-replacement/PLAN.md](../../../docs/ingress-replacement/PLAN.md). How to run each production step, with its checks and rollback: [docs/ingress-replacement/RUNBOOK.md](../../../docs/ingress-replacement/RUNBOOK.md).

| File                        | What                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `envoy-gateway-values.yaml` | Helm values for the controller (chart v1.9.4). Not synced by Argo CD; installed by Ansible.                                                 |
| `gateway.yaml`              | The proxy (EnvoyProxy: a DaemonSet on the node's network, ports 10443 and 10080, IPv4 and IPv6), the Gateway, certificates, client policies |
| `routes.yaml`               | Every site and path, the headers sent to the apps and back, the 404s, mail auto-setup, HTTP to HTTPS                                        |
| `traffic-policies.yaml`     | Timeouts, rate limits (503 on rejection), sticky cookies, retries, gzip for the sitemaps and robots.txt                                     |
| `firewall.yaml`             | ModSecurity + OWASP CRS as a service Envoy asks about each request; body size limits                                                        |
| `certificates.yaml`         | The web certificates Envoy serves and the Argo CD server's own (cert-manager, DNS-01, ECDSA P-256)                                          |
| `edge-test.yaml`            | `edge-test.hireadda.in` (an echo app for the parity suite)                                                                                  |
| `canary-plugin-rbac.yaml`   | What Argo Rollouts' Gateway API plugin may change (the routes' weights)                                                                     |

Argo CD app: `hire-adda-gateway` (`infra/k8s/cd/applications/hire-adda-app.yaml`), created by hand after Envoy Gateway is installed (its CRDs come with the chart).

## Rules for changing anything here

- **Every site's behaviour is pinned by the parity suite**, `infra/tests/edge-parity/parity.mjs` (item numbers E1 to E38 refer to PLAN.md §2.3). Run it against the new front door before and after a change.
- **Schema check:** `python infra/tests/edge-parity/validate_crds.py <crd dir> infra/k8s/gateway/*.yaml` (CI does this with the pinned CRDs).
- **Firewall rules** for api.hireadda.in are in `firewall.yaml` (`api.conf`). After changing `waf-config`, bump `hireadda.in/waf-config-version` so the pods restart and read it. CI runs `nginx -t` on it with the pinned image.
- **Firewall header patch** (`waf-all-headers`): after any Envoy Gateway upgrade, check it still applies (`kubectl -n hire-adda get envoypatchpolicy waf-all-headers -o yaml`, status Programmed) and run the parity suite's firewall checks.
- **Cloudflare's address ranges** appear in `gateway.yaml` (twice), `firewall.yaml`, `infra/ansible/group_vars/all.yml`, and `infra/scripts/edge-cutover.sh`. Update them together.
- **Mail auto-setup XML** is in `routes.yaml` (as Envoy format strings: `%%` is a literal `%`) and in the `mail-autoconfig` ConfigMap in `infra/k8s/ingress/ingress.yaml`. Keep them the same.
- Images are pinned by tag and digest. Update both together.
