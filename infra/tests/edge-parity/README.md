# Edge parity suite

What the front door does, checked from outside. Each check maps to an item in [docs/ingress-replacement/PLAN.md §2.3](../../../docs/ingress-replacement/PLAN.md) (E1 to E38) or a gap from §2.4 (G1 to G10). The same checks run against today's ingress-nginx (`--phase baseline`) and the new Envoy Gateway front door (`--phase gateway`); the phase only changes what the owner decided to change (D3: sign-in and sign-up blocked by the firewall; D5: mail auto-setup works) and how the size limits are probed.

Needs Node.js 18 or later; no packages.

## Running it

| What                                                          | Command                                                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Today's front door, straight to the server                    | `node infra/tests/edge-parity/parity.mjs --mode origin --origin 145.223.19.154 --phase baseline` |
| Today's front door, as visitors reach it (through Cloudflare) | `node infra/tests/edge-parity/parity.mjs --mode public --phase baseline`                         |
| The new front door before it has traffic (SSH tunnel)         | `infra/tests/edge-parity/run-gateway.sh`                                                         |
| The new front door after a site moved (through Cloudflare)    | `node infra/tests/edge-parity/parity.mjs --mode public --phase gateway`                          |
| The new front door after the port swap                        | `node infra/tests/edge-parity/parity.mjs --mode origin --origin 145.223.19.154 --phase gateway`  |

Options: `--only E14,E21` runs the checks whose id contains either; `--json out.json` saves the results; `--include-limits` adds the rate-limit bursts (E11 to E13: run them only against the new front door, never during busy hours).

Results: `PASS`, `FAIL`, or `GAP` (a known gap in that phase, listed in BASELINE.md). The exit code is 1 if anything failed.

## What it sends

GETs and POSTs to paths that don't exist (`/__edge_probe`), one real read-only job search, bodies of at most 1 KB, and the size-limit probes:

- **baseline:** a `Content-Length` one byte over each limit with no body; ingress-nginx refused on the header alone. (ingress-nginx is gone since 7 Dec 2026: this phase only documents what it did.)
- **gateway:** a real body one byte over each limit (about 58 MB in all). Envoy holds a body up to the site's limit for the firewall and refuses once it goes over, so it has to see the bytes. Nothing reaches an app.

The test host `edge-test.hireadda.in` (an echo app, `infra/k8s/gateway/edge-test.yaml`) shows what an app receives: the gateway phase uses it to check `X-Real-IP`, `X-Forwarded-For` and `X-Forwarded-Proto` (E8 to E10, with forged values that must be ignored) and a 12 KB response header (E15).

## Checking manifests

`validate_crds.py` checks the new front door's resources against the schemas of the CRDs they use (required fields, types, enums, unknown fields):

```bash
python infra/tests/edge-parity/validate_crds.py <dir with the CRD yaml files> infra/k8s/gateway/*.yaml
```

CI ("Edge config check" in `.github/workflows/ci.yml`) downloads the CRDs of the pinned versions and runs it on every push, along with `nginx -t` on our nginx and on the firewall's config.
