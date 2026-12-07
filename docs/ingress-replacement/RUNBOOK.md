# Replacing ingress-nginx: runbook

How to carry out [PLAN.md](PLAN.md) Phase 3 on the server, one step at a time. Everything in the repository is ready (section 1); this document is the order in which it goes live, with the check that must pass before the next step and the way back from each.

**Where it stands (7 Dec 2026): the move is finished.** Steps 0 to 7, 9 and 11 are done (step 8 was skipped, step 10 shortened, both at the owner's call), and **ingress-nginx is removed** (about 16:00 UTC). Every site has run through Envoy Gateway since **12:24 UTC on 7 Dec 2026**. After step 6 the owner chose to swap at once instead of moving the proxied sites one by one (step 8). Before the swap, the website's canary checks moved to the app's own metrics (the first paragraph of step 8; commit 099b731d). After it, both parity runs passed: public 52 of 52, origin 83 of 83 (with every body limit). ingress-nginx was the way back until its removal the same afternoon.

- **Canaries through Envoy (step 7) proven** at 13:17 UTC: both apps rolled the same images through every canary step. The plugin moved the routes' weights (80/20, 50/50, back to 100/0), website traffic reached the new pods (12–34% at the 20% step, 32–56% at 50%: sticky cookies make it lumpy), every check passed and Envoy logged no 5xx. Public API traffic is light, so the API's canary gets few requests: the website's own server calls the API through our nginx and the stable Service, as it always has.
- **The website's canary checks** read its own metrics, which exist since 10:50 UTC on 7 Dec: two hours before they replaced the ingress-nginx ones, not the week planned. Since then two website canaries ran on them: p95 0.2–0.7 s, p99 0.6–0.9 s. New pods start slow: the canary-to-stable latency ratio was 2.2–3.7 at the 20% step (limit 3.0, two failures out of three allowed, and the first measurement waits for 20 requests) and 1.0–1.2 at 50%.
- **The page cache (PLAN.md Phase 2) is on for every group** (home and /jobs since 13:39 UTC, company and static pages since 15:32 UTC). Its gate, `infra/tests/page-cache/render-twice.mjs`, found 28 of 28 pages the same for two visitors (through Cloudflare and straight to the server), and `check-served.mjs` found every cached answer with its own nonce, matching its CSP. Envoy now strips `x-page-cache-fill` from outside requests. The owner switched the company and static groups on the same day, not a day apart.
- **Argo CD's two certificates are ECDSA P-256** (decision D6) since 13:45 UTC: their Ingress, made by the Argo CD chart, got the two annotations `argocd-values.yaml` already had (the Helm release was never upgraded after that file changed), and cert-manager re-issued `argocd-tls` and `argocd-server-tls` in 90 s. Envoy and the Argo CD server both serve the new keys; argocd.hireadda.in answers through Envoy as before.
- **The firewall comparison** (PLAN.md 8.4) ran at 13:47 UTC: OWASP's CRS 4.25.2 regression requests (4,851, request rules only) sent byte for byte to both front doors for api.hireadda.in, through a temporary Service in front of ingress-nginx's own 443 (removed after). 4,646 got the same decision (95.8%). **No benign request is newly blocked.** The new firewall blocks 134 attack samples the old one let through, and about 40 benign samples the old one wrongly blocked now pass. The attack samples that now pass are rules above paranoia level 1, the argument-length and -count rules (neither side sets those limits), and payloads in a Referer that is not a URL: Envoy removes such a Referer before the firewall or the app sees it (checked through the echo host; a URL-shaped Referer reaches both and is blocked when it carries an attack). The rest are HTTP oddities nginx refuses and Envoy rewrites into plain HTTP/1.1. The replay of the last 30 days' blocks was not done: it needs real requests, which carry session cookies.
- **ingress-nginx removed (step 11)**, in the order recorded under step 11: no certificate was re-issued or lost (serials unchanged), and after the uninstall the parity suite passed 83 of 83 straight to the server and 52 of 52 through Cloudflare.
- **Afterwards (7 Dec 2026, evening):** the owner deleted the `edge-test` Origin Rule (step 9.5) and kept its DNS record, so the echo host answers through 443 like every other site. Ansible pins the Argo CD chart (`argocd_chart_version`, 9.5.9, what step 11 installed). The 44 firewall rules from step 5 that let only Cloudflare reach 10443/10080 were removed (22 ranges × 2 ports): since the swap both ports are open to everyone, and Ansible's `swapped` stage never adds them. In the minute after, Envoy answered 101 requests with no 5xx, mail.hireadda.in (not through Cloudflare) included.
- **Left:** nothing. Watch the Edge dashboard and its alerts; a problem is now fixed in `infra/k8s/gateway`, as there is no second front door.

**Rules for every step**

- Every `kubectl`, `helm` or firewall change needs the owner's OK, one step at a time. Read-only commands (`get`, `describe`, `logs`, `top`, `diff`) don't.
- SSH: `ssh -i ~/.ssh/hireadda_deploy deploy@145.223.19.154` (one connection at a time; the firewall limits new SSH connections). Commands below run on the server unless marked **(your PC)**.
- Never restart k3s. Never load-test production.
- Cloudflare changes are made by the owner in the Cloudflare dashboard.
- A step that changes a Helm release or the firewall also changes Ansible's files in the same commit (they are already written; only `edge_stage` moves).

---

## 1. What is ready in the repository

| Piece                                                        | Where                                                               | Live when                                                                                                |
| ------------------------------------------------------------ | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Our nginx on 1.30, 2 copies, PDB                             | `infra/k8s/apps/nginx/`                                             | the next push (Argo CD)                                                                                  |
| Page cache in the website (off)                              | `frontend/src/lib/page-cache/`, `PAGE_CACHE_ENABLED`                | the next deploy, switched off                                                                            |
| Certificates over DNS-01, ECDSA keys                         | `infra/k8s/ingress/cluster-issuer.yaml`, `ingress.yaml`             | the next push: cert-manager re-issues every web certificate with an ECDSA key over DNS-01 within minutes |
| Sign-in and sign-up blocked (D3)                             | `api-auth-ingress` in `ingress.yaml`                                | the next push                                                                                            |
| Website request metrics in the app                           | `frontend/src/lib/request-metrics.ts`, `frontend-pods-monitor.yaml` | the next deploy                                                                                          |
| Canary checks on the app's metrics                           | `analysis-templates.yaml` (the only checks since 099b731d)          | switched over in step 8 (done 7 Dec 2026)                                                                |
| Argo Rollouts pinned + Gateway API plugin                    | `infra/k8s/cd/argo-rollouts-values.yaml`, Ansible                   | step 1                                                                                                   |
| Envoy Gateway controller                                     | `infra/k8s/gateway/envoy-gateway-values.yaml`, Ansible              | step 2                                                                                                   |
| The front door: proxy, routes, policies, firewall, test host | `infra/k8s/gateway/` (Argo CD app `hire-adda-gateway`)              | step 3                                                                                                   |
| Network rules, monitors, alerts, dashboard                   | `security/network-policies/`, `monitoring/`                         | the next push (they find nothing until step 3)                                                           |
| Firewall and port-swap tool                                  | `infra/scripts/edge-cutover.sh`, Ansible `01-harden.yml`            | steps 5 and 9                                                                                            |
| Parity suite                                                 | `infra/tests/edge-parity/`                                          | any time                                                                                                 |

---

## Step 0. After the push: the decoupling is live (read-only checks)

1. **Certificates.** Every web certificate re-issued with an ECDSA key over DNS-01:
   ```bash
   kubectl get certificate -A
   kubectl -n hire-adda get certificate -o custom-columns=NAME:.metadata.name,READY:.status.conditions[0].status,KEY:.spec.privateKey.algorithm
   ```
   All `True`. If one is stuck: `kubectl -n hire-adda describe certificaterequest` and `kubectl -n hire-adda get challenges` (DNS-01 through the Cloudflare token). Rollback: revert the annotations and the issuer (`git revert`); the old certificates stay valid until 24 Jan 2027.
2. **Our nginx:** two copies Ready, both on 1.30.8: `kubectl -n hire-adda get pods -l app=nginx -o wide`.
3. **Website metrics:** in Grafana Explore, `sum by (route_class) (rate(frontend_http_request_duration_seconds_count{job="frontend-pods"}[5m]))` shows page, rsc, bff, api and static.
4. **The parity suite still passes on today's front door** **(your PC)**: `node infra/tests/edge-parity/parity.mjs --mode origin --origin 145.223.19.154 --phase baseline` (expect `GAP` only for G1; the D3 check now passes).

**Gate:** all four pass. Then wait a week before step 8 (the canary checks need a week of side-by-side numbers); steps 1 to 7 can go ahead meanwhile.

---

## Step 1. Pin Argo Rollouts and add the Gateway API plugin

1. Compare the live values with the file (read-only): `helm -n argo-rollouts get values argo-rollouts` and `helm -n argo-rollouts list`. Expect only the two memory settings and chart 2.40.9. If there is more, add it to `argo-rollouts-values.yaml` first.
2. Upgrade (the repository's files must be on the server: `git pull` in the checkout, or copy the values file):
   ```bash
   helm upgrade argo-rollouts argo/argo-rollouts --version 2.40.9 -n argo-rollouts \
     -f infra/k8s/cd/argo-rollouts-values.yaml --wait --timeout 5m
   ```
3. Check: `kubectl -n argo-rollouts get pods` Ready; `kubectl -n argo-rollouts logs deploy/argo-rollouts | grep -i plugin` shows the Gateway API plugin loaded from `file:///plugins/...`; `kubectl argo rollouts list rollouts -n hire-adda` still shows both Rollouts Healthy.

**Rollback:** `helm -n argo-rollouts rollback argo-rollouts` (the previous revision). No Rollout uses the plugin yet.

---

## Step 2. Install Envoy Gateway

```bash
helm upgrade --install eg oci://docker.io/envoyproxy/gateway-helm --version v1.9.4 \
  -n envoy-gateway-system --create-namespace \
  -f infra/k8s/gateway/envoy-gateway-values.yaml --wait --timeout 5m
kubectl apply -f infra/k8s/namespaces.yaml   # the labels: Prometheus, Pod Security (privileged)
```

Check: `kubectl -n envoy-gateway-system get pods` (the controller Ready; no proxy yet), `kubectl get crd | grep -E 'gateway.(envoyproxy.io|networking.k8s.io)'` lists the CRDs, `kubectl get ns envoy-gateway-system --show-labels` shows `part-of=hire-adda` and `enforce=privileged`.

**Rollback:** `helm -n envoy-gateway-system uninstall eg`. It carries no traffic.

---

## Step 3. Create the front door (Argo CD app `hire-adda-gateway`)

1. `kubectl apply -f infra/k8s/cd/applications/hire-adda-app.yaml` (adds the new app; the others are unchanged: check with `kubectl diff -f` first).
2. Wait for the sync, then check, in this order:
   ```bash
   kubectl -n hire-adda get certificate mail-autoconfig-tls edge-test-tls        # Ready (DNS-01, 1-2 minutes)
   kubectl -n hire-adda get gateway edge                                        # PROGRAMMED True
   kubectl -n hire-adda get httproute                                           # every route Accepted, ResolvedRefs
   kubectl -n hire-adda get clienttrafficpolicy,backendtrafficpolicy,securitypolicy  # Accepted
   kubectl -n hire-adda get envoypatchpolicy waf-all-headers -o jsonpath='{.status.ancestors[0].conditions}'  # Programmed True
   kubectl -n envoy-gateway-system get ds envoy-edge                            # 1/1 ready
   kubectl -n hire-adda get pods -l 'app in (waf, edge-echo)'                   # 2 waf + 1 echo Ready
   sudo ss -ltn '( sport = :10443 or sport = :10080 )'                          # listening on [::] (IPv4 and IPv6)
   kubectl -n argocd get backendtlspolicy argocd-server -o yaml | grep -A3 conditions
   ```
   If a route shows `ResolvedRefs: False`, `kubectl -n hire-adda describe httproute <name>`; if the Gateway lists a certificate as invalid, the listener still serves the others (status `PartiallyInvalidCertificateRef`).
3. Resources: `kubectl top pods -n envoy-gateway-system; kubectl top pods -n hire-adda -l app=waf` (budget: PLAN.md §10).

**Rollback:** `kubectl -n argocd delete application hire-adda-gateway` (with its finalizer Argo CD removes everything it made). Nothing reaches it yet: ports 10443/10080 are closed to the internet.

---

## Step 4. Prove it before any traffic (parity through an SSH tunnel)

**(your PC)**

```bash
infra/tests/edge-parity/run-gateway.sh --json gateway-origin.json
```

Every check must pass (no `GAP` in this phase: D3 and D5 are now expected). The firewall checks (E21 to E24) prove the OWASP rules, the exemptions and the all-headers patch; E14 uploads about 58 MB in all.

Then once, at a quiet hour: `infra/tests/edge-parity/run-gateway.sh --only E11,E12,E13 --include-limits` (each burst must get some 503s and no 429s).

Look at the firewall's log for the test requests: `kubectl -n hire-adda logs deploy/waf --since=15m | grep -o '"ruleId":"[0-9]*"' | sort | uniq -c` (rule ids only; never print the messages' data).

**Gate:** all green. A failure is fixed in the repository and re-run; nothing moves until then.

---

## Step 5. Open Envoy's ports to Cloudflare only

1. Commit `edge_stage: 'cloudflare'` in `infra/ansible/group_vars/all.yml`.
2. On the server:
   ```bash
   sudo install -m 0755 infra/scripts/edge-cutover.sh /usr/local/sbin/hireadda-edge-cutover
   sudo hireadda-edge-cutover open-cloudflare --yes
   sudo hireadda-edge-cutover status
   ```
3. **(your PC)** Not Cloudflare, so it must time out: `curl -sS --connect-timeout 5 https://145.223.19.154:10443/ -k -o /dev/null -w '%{http_code}\n'`.

**Rollback:** `sudo hireadda-edge-cutover close --yes` and `edge_stage: 'off'`.

---

## Step 6. The first site through Cloudflare: the test host (1 day)

Owner, in Cloudflare:

1. DNS: `edge-test` A record to 145.223.19.154, **proxied**.
2. Rules > Origin Rules > Create: name "edge-test to Envoy", when Hostname equals `edge-test.hireadda.in`, Destination port: rewrite to **10443**.

Check **(your PC)**: `curl -s https://edge-test.hireadda.in/echo | grep -o '"x-real-ip":"[^"]*"'` shows your own public address (not Cloudflare's), and `"x-forwarded-proto":"https"`. Then watch the Edge (Envoy Gateway) dashboard for a day.

**Rollback:** delete the Origin Rule (seconds).

---

## Step 7. Canary deploys on both front doors

Requires steps 1 and 3. Change the two Rollouts so each keeps its nginx routing **and** gains the plugin (Argo Rollouts drives both):

`infra/k8s/apps/frontend/deployment.yaml` (and the same in `infra/k8s/cd/frontend-rollout.yaml`):

```yaml
trafficRouting:
  nginx:
    stableIngress: frontend-ingress
  plugins:
    argoproj-labs/gatewayAPI:
      namespace: hire-adda
      httpRoutes:
        - name: website
        - name: mta-sts
```

`infra/k8s/apps/backend/deployment.yaml` (and `infra/k8s/cd/rollout.yaml`):

```yaml
trafficRouting:
  nginx:
    stableIngress: api-ingress
  plugins:
    argoproj-labs/gatewayAPI:
      namespace: hire-adda
      httpRoutes:
        - name: api
        - name: api-exempt
        - name: api-socketio
        - name: api-auth
```

Commit, then watch the next deploy of each: during the 20% and 50% steps the routes' weights move (`kubectl -n hire-adda get httproute website -o jsonpath='{.spec.rules[0].backendRefs}'`) and go back to 100/0 when it completes. Argo CD ignores these weights (`hire-adda-gateway`): they don't count as drift, and a sync applies only the objects that differ from git (`ApplyOutOfSyncOnly`). Never `RespectIgnoreDifferences` on that app: the weights sit inside each route's list of rules, so Argo CD copied the whole live list over git's and rule changes never reached the routes (7 Dec 2026). While a site is still on ingress-nginx, this changes nothing for visitors.

Done 7 Dec 2026 (099b731d): the plugin controls all six routes, and their weights stayed 100/0.

**Rollback:** revert the commit (the routes keep 100/0).

---

## Step 8. Move the proxied sites, one at a time

**Before hireadda.in moves** (it needs a week of side-by-side numbers from step 0): switch the website's canary checks to the app's own metrics. In `infra/k8s/apps/frontend/analysis-templates.yaml`, in both templates: delete the `dryRun` list and the metrics that read `nginx_ingress_controller_*` (the app metrics stay). Commit. The next website deploy must pass its analysis on the app metrics.

For each site, in this order, the owner adds one Origin Rule (Hostname equals the site, destination port 10443), then:

| Order | Host(s)                              | Check                                                                  | Watch  |
| ----- | ------------------------------------ | ---------------------------------------------------------------------- | ------ |
| 1     | logs.hireadda.in                     | `parity.mjs --mode public --phase gateway --only avail,E6`             | 1 day  |
| 2     | grafana.hireadda.in                  | the same; Grafana Live updates in a dashboard                          | 1 day  |
| 3     | argocd.hireadda.in                   | `--only E38`; sign in, open an app                                     | 1 day  |
| 4     | mta-sts.hireadda.in, www.hireadda.in | `--only E26,E6`                                                        | 1 day  |
| 5     | api.hireadda.in                      | `--only E18,E19-E20,E21-E24,E25,avail`; Google and LinkedIn sign-in    | 2 days |
| 6     | hireadda.in (with `/otel/`)          | the whole public run; sign in, dashboards, uploads; one website deploy | 2 days |

**(your PC)** The public run for a moved site: `node infra/tests/edge-parity/parity.mjs --mode public --phase gateway --only <ids>`.

While watching, compare with the Phase 0 numbers (BASELINE.md §5): 5xx share, p95 and p99 (Edge dashboard), firewall blocks (`EdgeFirewallBlocksSpike`; about 11 blocks an hour on the API before), sign-ins and sign-outs (sticky cookie), and the access log (in Loki: `{kubernetes_namespace_name="envoy-gateway-system", kubernetes_container_name="envoy"}`, JSON fields `status_code`, `flags`, `route`; `job="envoy-edge"` is the Prometheus job, not a Loki label).

**Rollback for any site:** delete its Origin Rule. Traffic is back on ingress-nginx within seconds.

---

## Step 9. The port swap (owner's decision D7: any time)

mail, autoconfig and autodiscover are not behind Cloudflare, so they move when the server sends 443 and 80 to Envoy.

1. Every proxied site has run on Envoy for 2 days, and step 4's run is green again (`run-gateway.sh`).
2. Commit `edge_stage: 'swapped'`.
3. On the server: `sudo hireadda-edge-cutover swap --yes`. It refuses unless Envoy is listening and answering for hireadda.in, api and mail on 10443 and with a 308 on 10080. Then new connections to 443/80 reach Envoy at once, open ones finish on ingress-nginx, and a boot-time unit keeps the redirect after a reboot.
4. **(your PC)** `node infra/tests/edge-parity/parity.mjs --mode origin --origin 145.223.19.154 --phase gateway`: everything passes, including the mail auto-setup (G1, D5) on autoconfig and autodiscover.
5. Remove the Origin Rules one at a time (443 now reaches Envoy too); re-run the public suite after the last one.

**Rollback:** `sudo hireadda-edge-cutover unswap --yes` (immediate; ingress-nginx still listens on 443/80) and `edge_stage: 'cloudflare'`.

Done 7 Dec 2026 at 12:24 UTC, straight after step 6 (the owner's call), with step 8's canary-check switch made first. Before swapping, the script also made sure Socket.IO's WebSocket upgrade answered 101 through Envoy. Then every host answered through the server's own 443, Envoy logged no 5xx in its first minute, the public run passed 52 of 52 and the origin run 83 of 83.

Ansible from here on: `01-harden.yml` refuses to reset the firewall while the redirect is on and `edge_stage` is not `swapped`, so a stale value can't close Envoy's ports.

---

## Step 10. Soak (2 weeks)

Nothing changes. Watch the Edge dashboard, the alerts (`hire-adda.edge`), the firewall's blocks and the certificates. ingress-nginx keeps running untouched as the way back.

---

## Step 11. Remove ingress-nginx (one commit each, in this order)

1. **Certificates first, without a gap.** Delete the Ingress objects from `infra/k8s/ingress/ingress.yaml` (and the `custom-headers` ConfigMap). Keep `cluster-issuer.yaml`, `modsecurity-configmap.yaml` (owner's decision D8) and the `mail-autoconfig` ConfigMap (our nginx mounts it: move it into its own file in the same folder, so it never changes Argo CD app). cert-manager then deletes the Certificates it made for the Ingresses; their Secrets stay and keep serving.
2. **Then explicit Certificates** with the same secret names (in `infra/k8s/gateway/`, issuer `letsencrypt-prod`, ECDSA P-256): `frontend-hireadda-tls` (hireadda.in, www, mta-sts), `api-hireadda-tls`, `mail-hireadda-tls`, `grafana-hireadda-tls`, `logs-hireadda-tls`, and in `argocd`: `argocd-tls` and `argocd-server-tls` (the Argo CD server's own certificate, which Envoy checks). They take over the existing Secrets without re-issuing. Check all `Ready`.
3. **Argo CD's own Ingress:** `server.ingress.enabled: false` in `infra/k8s/cd/argocd-values.yaml`, then `helm upgrade argocd argo/argo-cd -n argocd -f infra/k8s/cd/argocd-values.yaml` (with the chart version in use).
4. **Rollouts:** remove the `nginx:` routing from both Rollouts and `infra/k8s/cd/*rollout*.yaml` (the plugin stays).
5. **The controller:** `helm -n ingress-nginx uninstall ingress-nginx`, then `kubectl delete ns ingress-nginx`.
6. **Everything that names it:** the Ansible tasks "Install ingress-nginx" and "Enable the ingress-nginx ServiceMonitor", `ingress-nginx` in `group_vars` (namespaces), `namespaces.yaml` and `backup-schedule.yaml`; the `ingress-nginx` rules in the frontend, backend and nginx network policies; `acme-solver-policy.yaml` (no HTTP-01 any more); the dashboard `nginx-ingress.json` (replaced by `edge-envoy.json`); the alert `IngressCertificateExpiringSoon` (replaced by `EdgeCertificateExpiringSoon`); the wording in `synthetic-alerts.yaml`; `infra/runbooks/alerts.md`; `infra/DR-RUNBOOK.md`; `infra/scripts/ingress-memory-limits.sh`, `migrate-to-k3s.sh`, `rollback-to-compose.sh`; `hire_adda_walkthrough.md`; the post-quantum plan (item 5 done, item 1 met).
7. **Firewall:** the redirect stays for good (Envoy keeps listening on 10443/10080; 443/80 are redirected to it).

**Rollback:** reinstall from git and Ansible (about an hour), only after two clean weeks.

**Done 7 Dec 2026 (about 16:00 UTC), the same day as the port swap (the owner's call), in a safer order than above:**

1. The Rollouts' `nginx:` routing first (2c874e53), so no Rollout ever pointed at a deleted Ingress; Argo Rollouts left its two canary Ingresses behind, deleted by hand.
2. The Ingress objects and `custom-headers` (5cdb3f80; the `mail-autoconfig` ConfigMap moved to `infra/k8s/ingress/mail-autoconfig.yaml` unchanged). cert-manager deleted the Certificates it had made; their Secrets stayed (cert-manager does not own them).
3. The five explicit Certificates for `hire-adda` (efab4537, `infra/k8s/gateway/certificates.yaml`) took over their Secrets without re-issuing (same names, issuer and keys; expiry unchanged).
4. Everything that ran or named it (b6a91515): Ansible, `group_vars`, `namespaces.yaml`, the Velero schedule, the network policies and `acme-solver-policy.yaml`, the `IngressCertificateExpiringSoon` alert, the `nginx-ingress` dashboard, `ingress-memory-limits.sh`. The kept ModSecurity reference rules (D8) moved from the `ingress-nginx` namespace to `hire-adda`, or Argo CD would have kept recreating them in a namespace that no longer exists. `edge-cutover.sh` now refuses `unswap` and `close` while nothing else listens on 443/80.
5. Argo CD's own Ingress off (`helm upgrade argocd`, chart 9.5.9, with `argocd-values.yaml`, whose only difference from the live values was that), then its two Certificates written out like the others.
6. `helm uninstall ingress-nginx`, its namespace, IngressClass and admission webhook, and the old dashboard's ConfigMap (the deploy step only adds and updates dashboards).

There is no second front door any more: `sudo hireadda-edge-cutover unswap --yes` is no longer a rollback and refuses to run.
