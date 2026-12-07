# Post-quantum cryptography: what we use and how we would switch

Findings and proposal, 6 Dec 2026. **Deferred by the owner on 6 Dec 2026.** Since then three items are done by other work (7 Dec 2026, [docs/ingress-replacement](../ingress-replacement/PLAN.md)): **item 1** (post-quantum key exchange is pinned on Envoy Gateway, X25519MLKEM768 first), **item 2** (every web certificate is ECDSA P-256, Argo CD's included) and **item 5** (ingress-nginx is replaced and removed). The rest is not built. All checks were read-only, run against the live site and server on 6 Dec 2026. Versions drift, so re-run the checks in section 8 before starting any item.

## 1. Summary

**Short answer.** We still use RSA-2048, but only in a few places, and none of them encrypts connections. Most of our traffic already uses post-quantum key exchange.

**Is RSA-2048 still safe?** It isn't broken today: no existing quantum computer can break it. But the estimate of what it would take has dropped fast:

- about 20 million noisy qubits (Gidney and Ekerå, 2019);
- under 1 million (Gidney, 2025);
- some 2026 papers claim around 100,000.

**Deadlines.**

- **NIST IR 8547** (final, October 2026) deprecates RSA and elliptic-curve crypto after 2030 and disallows them after 2035.
- **India's national roadmap** (DST, May 2026) asks ordinary companies for foundations by 2028, high-priority systems by 2030 and full post-quantum adoption by 2033.

**What matters most.** Anything encrypted today, because an attacker can record it now and decrypt it once a quantum computer exists ("harvest now, decrypt later"). Two things are open to that today:

- the secrets stored in git (Sealed Secrets, RSA-4096). These matter most, because they stay in the repository and its history for years;
- mail transport (SMTP/IMAP), which still uses classical key exchange.

Signatures and certificates only need to be safe on the day such a computer exists, so they can wait for the new standards.

## 2. What we use today (checked 6 Dec 2026)

| Where                                              | What it uses                                                                 | Post-quantum?                                                                                                   | Item  |
| -------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----- |
| Browser ↔ Cloudflare                               | TLS 1.3 with X25519MLKEM768                                                  | Yes (checked on hireadda.in and api.hireadda.in)                                                                | —     |
| Cloudflare ↔ our server                            | ingress-nginx accepts X25519MLKEM768; Cloudflare prefers it when offered     | Yes, but only because of a default                                                                              | 1     |
| Our server's TLS certificates                      | RSA-2048 (Let's Encrypt through cert-manager, whose default key is RSA-2048) | Only proves who the server is                                                                                   | 2, 11 |
| Mail server certificate (SMTP/IMAP)                | ECDSA P-256, same key kept across renewals (DANE)                            | Only proves who the server is                                                                                   | —     |
| Cloudflare's own certificate                       | ECDSA P-256                                                                  | Waits for post-quantum certificates (Chrome plans them for 2027)                                                | 10    |
| SSH to the server                                  | sntrup761x25519 hybrid                                                       | Yes (the newer ML-KEM version needs OpenSSH 9.9; we have 9.6)                                                   | 7     |
| Kubernetes (k3s)                                   | Built with Go 1.24, post-quantum by default                                  | Yes                                                                                                             | —     |
| App → Twilio, Razorpay, Meta, Google               | Node 24 with OpenSSL 3.5.9, which offers X25519MLKEM768                      | Yes, where the provider supports it                                                                             | —     |
| Email transport (SMTP/IMAP)                        | OpenSSL 3.0.17, classical only                                               | **No**                                                                                                          | 6     |
| Email signing (DKIM, `mail._domainkey`)            | RSA-2048                                                                     | Only proves the sender                                                                                          | 12    |
| Secrets stored in git (Sealed Secrets)             | RSA-4096 OAEP plus AES-256-GCM                                               | **No**: our main "record now, decrypt later" exposure                                                           | 4, 8  |
| Sign-in tokens                                     | HS256 (a shared secret, not RSA)                                             | Yes, but unused RSA keys sit in the sealed secret, and the code falls back to RS256 if the setting goes missing | 3     |
| WhatsApp Flows                                     | RSA-2048 OAEP plus AES-128-GCM                                               | Meta's protocol, not ours to change                                                                             | 12    |
| Google Indexing API sign-in                        | RS256 service-account token (`backend/src/ingest/seo/ramp.ts`)               | Google's protocol, not ours to change                                                                           | —     |
| Personal data, passwords, one-time codes, webhooks | AES-256-GCM, bcrypt, HMAC-SHA256, TOTP                                       | Yes: quantum computers don't break these                                                                        | —     |
| Passkeys                                           | Ed25519, ES256, RS256 (the `@simplewebauthn` defaults)                       | Waiting on the WebAuthn standard                                                                                | 12    |
| Inside the cluster (Postgres, Redis, OpenSearch)   | Plain connections                                                            | Not a network exposure: the traffic never leaves the server                                                     | —     |
| Backups                                            | R2 encrypts them at rest (AES-256); we don't encrypt them before upload      | Fine at rest                                                                                                    | 9     |

**Versions seen on 6 Dec 2026:**

- Server: Ubuntu 24.04.4, OpenSSL 3.0.13, OpenSSH 9.6p1.
- k3s v1.34.5, built with Go 1.24.13.
- ingress-nginx controller v1.15.1 (Helm chart 4.15.1), built with OpenSSL 3.5.5.
- App pods: Node 24.23 with OpenSSL 3.5.9.
- Mail: `docker-mailserver:latest`, OpenSSL 3.0.17; it offers X25519, X448, P-256 and other classical groups.
- Postgres 16.13 (ssl off); sealed-secrets 0.36.6; cert-manager v1.20.2; Argo CD v3.3.8.
- Keys: origin certificates RSA-2048; DKIM RSA-2048; mail certificate ECDSA P-256; Cloudflare edge certificate ECDSA P-256; deploy SSH key Ed25519.

## 3. Phase 1: now, all small changes

Items 1 to 4 are small and independent. Item 5 is its own project. Every helm or kubectl write needs the owner's OK, one change at a time, with the rollback ready.

### Item 1. Pin post-quantum key exchange on the server

**Done 7 Dec 2026** by the new front door: Envoy Gateway's ClientTrafficPolicy pins X25519MLKEM768, then X25519, P-256 and P-384 (infra/k8s/gateway/gateway.yaml). The notes below describe ingress-nginx, now removed.

**Why.** The server offers X25519MLKEM768 today only because ingress-nginx's `ssl-ecdh-curve` is left at `auto` and OpenSSL 3.5's default list includes it. A controller or OpenSSL update could drop it without anyone noticing.

**Change.** Set the controller setting `ssl-ecdh-curve` to `X25519MLKEM768:X25519:prime256v1:secp384r1`.

1. On the server (the chart file for the live release was `/root/charts/ingress-nginx-4.15.1.tgz` on 6 Dec):

   ```sh
   helm upgrade ingress-nginx <chart 4.15.1> --version 4.15.1 \
     --namespace ingress-nginx --reuse-values \
     --set-string 'controller.config.ssl-ecdh-curve=X25519MLKEM768:X25519:prime256v1:secp384r1' \
     --wait --timeout 5m
   ```

2. Add the same `--set-string` line to the "Install ingress-nginx" task in `infra/ansible/playbooks/03-post-install.yml`, and update the Helm revision named in its comment. The "Enable the ingress-nginx ServiceMonitor" task uses `--reuse-values`, so it keeps the setting.

**Check.**

- ingress-nginx tests each new `nginx.conf` before it reloads. If OpenSSL rejected a group name, the reload is refused, the error appears in the controller log and the old settings keep serving. Read the log straight after the change.
- An X25519MLKEM768-only handshake and an X25519-only handshake to the server both succeed (section 8).

**Roll back.** `helm rollback ingress-nginx <previous revision> --namespace ingress-nginx`.

**Note.** This applies to every host on the controller, including mail.hireadda.in, autoconfig and autodiscover, which visitors reach directly (not through Cloudflare). Clients without X25519 still get P-256 or P-384.

### Item 2. Switch the server certificates from RSA-2048 to ECDSA P-256

**Done 7 Dec 2026** (decision D6 of docs/ingress-replacement): every web certificate, Argo CD's two included, has an ECDSA P-256 key (infra/k8s/gateway/certificates.yaml).

**Why.** It removes the RSA-2048 certificates, and it is the key type the mail certificate already uses. It is not post-quantum: a quantum computer breaks ECDSA too. Item 11 is the post-quantum step; this one makes the keys smaller and retires RSA in the meantime.

**Change.** Add two annotations to each Ingress in `infra/k8s/ingress/ingress.yaml`:

```yaml
cert-manager.io/private-key-algorithm: ECDSA
cert-manager.io/private-key-size: '256'
```

Ingresses that share a TLS secret must carry identical annotations:

- `api-hireadda-tls`: api-ingress and api-auth-ingress;
- `frontend-hireadda-tls`: frontend-ingress and otel-ingress;
- `mail-hireadda-tls`, `grafana-hireadda-tls` and `logs-hireadda-tls`: one Ingress each.

Confirm the annotation names in the cert-manager docs for the running version (v1.20.2) first.

**Don't touch `infra/k8s/mail-tls/`.** That certificate (secret `mail-tls`, for SMTP and IMAP) is already ECDSA P-256. It keeps the same key across renewals because the DANE/TLSA records in DNS pin it. `mail-hireadda-tls` is a different certificate, for the mail web hosts on port 443.

**Deploy.** Argo CD syncs `infra/k8s/ingress`. cert-manager sees the new key settings and reissues each of the 5 certificates with a new key over HTTP-01 (`letsencrypt-prod`), well inside Let's Encrypt's limits.

**Check.**

- `kubectl get certificate -A`: every certificate is Ready.
- The certificate's public key is `id-ecPublicKey` (section 8).
- The site and API still load through Cloudflare, and webmail still loads on mail.hireadda.in.

**Roll back.** Remove the annotations; cert-manager reissues RSA certificates.

### Item 3. Remove the unused RSA sign-in keys and make HS256 the code's default

**Today.**

- Production signs tokens with HS256:
  - `infra/k8s/apps/backend/configmap.yaml` sets `JWT_ALGORITHM: 'HS256'`;
  - in `infra/k8s/apps/backend/deployment.yaml`, the ConfigMap comes after the Secret in `envFrom`, so it wins over the SealedSecret's own `JWT_ALGORITHM` entry;
  - CI also uses HS256 (`.github/workflows/ci.yml`).
- `backend/src/config/env.ts` defaults `JWT_ALGORITHM` to `'RS256'`. If the setting ever went missing, the backend would switch to the RSA keys (`backend/src/utils/jwt.ts`) and every signed-in user would be signed out.
- `JWT_PRIVATE_KEY` and `JWT_PUBLIC_KEY` sit unused in `infra/k8s/security/sealed-secrets/backend-sealed-secret.yaml`.

**Steps, in this order.**

1. In `backend/src/config/env.ts`, change `JWT_ALGORITHM`'s `.default('RS256')` to `.default('HS256')`. Keep the RS256 code path (the enum, the RS256 check in the `superRefine` and the helpers in `jwt.ts`) unless we decide to drop RS256 entirely.
2. Deploy, then confirm sign-in, token refresh and the live socket connection (`socket.ts` checks tokens with `JWT_SECRET`).
3. Delete the `JWT_PRIVATE_KEY` and `JWT_PUBLIC_KEY` entries from the SealedSecret's `encryptedData`; nothing needs re-sealing. The owner removes the same two lines from `infra/docker/.env`.
4. Tidy up the mentions:
   - the comment in `configmap.yaml` that lists the JWT keys;
   - `backend/.env.example` and `infra/docker/.env.example`;
   - the RS256 mentions in `hire_adda_walkthrough.md` (14 on 6 Dec).

**Optional.** The SealedSecret also holds `JWT_ALGORITHM`, `JWT_EXPIRES_IN` and `JWT_REFRESH_EXPIRES_IN`, which the ConfigMap overrides. Removing them leaves one place for each setting.

**Risk.** None for live sessions: tokens are already HS256. **Roll back** by restoring the two entries from git history.

### Item 4. Rotate the long-lived secrets kept in git once a year

**Why.** If the Sealed Secrets RSA-4096 key is ever broken, every value ever sealed into git history can be read. Rotating makes those old copies worthless.

**What to rotate:**

- **`JWT_SECRET` and `JWT_REFRESH_SECRET`.** `jwt.ts` checks tokens against one secret, so rotating either one signs every user out (access tokens last 15 minutes, refresh tokens 30 days). To avoid that, first teach `jwt.ts` and `socket.ts` to accept the previous secret for 30 days while signing with the new one.
- **`FIELD_ENCRYPTION_KEY`.** Follow the steps in `backend/src/scripts/reencrypt-fields.ts`:
  1. keep the old key in `FIELD_ENCRYPTION_KEYS`;
  2. set the new key and `FIELD_ENCRYPTION_KEY_ID`, then deploy;
  3. run `npm run reencrypt` (with `-- --dry-run` first) until it reports 0 rows on the old key;
  4. drop the old key.
- **Database passwords.** Change the role's password and every place that uses it together, so find all of them first.
- **Not the Redis password: it stays as it is (owner's decision).**

**How.** Seal each new value with `kubeseal --raw`, never print values, and rotate one secret at a time, checking the app after each.

### Item 5. Replace ingress-nginx (its own project, the most urgent finding)

**Done 7 Dec 2026:** [docs/ingress-replacement](../ingress-replacement/PLAN.md). Envoy Gateway serves every site and ingress-nginx is uninstalled. That plan superseded the notes below and also pinned post-quantum key exchange (item 1).

**Why.** Kubernetes retired ingress-nginx in March 2026, so it gets no more releases, bug fixes or security patches. It is the front door for every site.

**What the replacement must keep.** Taken from `infra/ansible/playbooks/03-post-install.yml` and `infra/k8s/ingress/ingress.yaml`:

- **Post-quantum TLS:** X25519MLKEM768, from OpenSSL 3.5 or later, Go 1.24 or later, or BoringSSL/AWS-LC.
- **The WAF:**
  - OWASP CRS, detection-only for every host;
  - blocking on api-ingress through its `modsecurity-snippet`, with the exemptions for the provider webhooks and the PostHog cookie.
- **The real visitor IP** from `CF-Connecting-IP`, trusted only on connections from Cloudflare's ranges.
- **What the annotations do today:**
  - rate limits (`limit-rps`, `limit-connections`, `limit-burst-multiplier`);
  - sticky sessions (`affinity`, `session-cookie-*`);
  - body and buffer sizes (`proxy-body-size`, `proxy-buffer-size` 16k, `client-body-buffer-size`) and timeouts;
  - HTTP/1.1 to the apps, the extra request headers (`custom-headers` ConfigMap), HSTS and the HTTPS redirects;
  - the snippets: 5 `configuration-snippet`, 1 `server-snippet`, 1 `modsecurity-snippet`.
- **The rest of the setup:**
  - the mail autoconfig responses (`mail-autoconfig` ConfigMap);
  - certificates issued by cert-manager from the routing definitions;
  - host networking on ports 80 and 443 as a DaemonSet with no Service, memory 512Mi requested and 2Gi limit;
  - Prometheus metrics with a ServiceMonitor, and the Grafana panels built on ingress-nginx's metric names and labels;
  - Argo CD managing `infra/k8s/ingress`.

**Options to evaluate.** This research was not finished, so check each option's current status first:

- a Gateway API implementation (the direction Kubernetes recommends), converting the Ingresses with ingress2gateway;
- Traefik, whose ingress-nginx provider reads the existing annotations, with a Coraza WAF running the OWASP CRS;
- F5's NGINX Ingress Controller (different annotations and WAF);
- a maintained fork of ingress-nginx, if one ships security releases.

**Cutover.** With host networking, two controllers can't both listen on port 443.

1. Run the new controller on another port, such as 8443.
2. Send one hostname to it with a Cloudflare Origin Rule (destination port), and compare.
3. Move the other proxied hosts the same way. Rolling back is deleting the rule.
4. Last, swap the controllers on 80 and 443, which also moves the hosts visitors reach directly (mail, autoconfig, autodiscover).

Keep `03-post-install.yml` in step at every step.

## 4. Phase 2: 2027

6. **Mail server.**
   - We run `docker-mailserver:latest` on OpenSSL 3.0. Move to a pinned release built on OpenSSL 3.5 (Debian 13 base).
   - According to the postfix-users list, Postfix built against OpenSSL 3.5 or later does ML-KEM key exchange out of the box. Postfix later changed a default because some network equipment mishandles the larger TLS hello, so check what the new image actually negotiates (section 8).
   - This restarts the mail server, so it needs the owner's go-ahead and a planned window.
   - Keep `mail-tls` and its key as they are (DANE).
   - Afterwards, check that the app's own email still sends: fail2ban can ban the cluster address.
7. **Server OS.**
   - Move to Ubuntu 26.04 LTS for OpenSSH 10 (whose default key exchange is mlkem768x25519-sha256) and OpenSSL 3.5.
   - It upgrades the only production server, so plan it with the owner, with backups and a way back.
8. **Secrets in git.**
   - Option 1: move to post-quantum encryption when Sealed Secrets adds it. Its own crypto notes say replacing RSA is the highest priority for its post-quantum security.
   - Option 2: switch to SOPS with age 1.3's post-quantum recipients (mlkem768x25519). Check that SOPS supports them first.
   - Either way, rotate every secret afterwards: the RSA-sealed copies stay in git history.
9. **Backups (optional).** Encrypt database backups ourselves before upload, for example with age and a post-quantum recipient. R2 already encrypts them at rest.

## 5. Phase 3: 2027–2030, as standards arrive

10. **Public certificates.** Cloudflare will adopt post-quantum certificates once Chrome supports them (Merkle Tree Certificates, planned for 2027). Nothing to do on our side.
11. **Our server's certificate.**
    - Move to a post-quantum one (ML-DSA). Cloudflare's origin settings already accept ML-DSA certificates through its Custom Origin Trust Store.
    - Let's Encrypt and cert-manager don't issue them yet, so this waits for a CA, or uses a private CA uploaded to Cloudflare.
    - The hosts visitors reach directly (mail, autoconfig, autodiscover) need publicly trusted certificates, so they wait for item 10's rollout.
12. **Passkeys, DKIM and WhatsApp Flows.**
    - Passkeys add ML-DSA when WebAuthn, the authenticators and `@simplewebauthn` support it. Its COSE algorithm ids are -48, -49 and -50, reported as RFC 9964 (May 2026); we didn't confirm that from the RFC itself.
    - DKIM follows the IETF once a post-quantum DKIM standard exists.
    - WhatsApp Flows follows Meta.

That finishes well before NIST's 2030 deadline and India's 2033 target.

## 6. Side finding: the website can be reached without Cloudflare

Our server accepted a TLS connection made straight to its address, not through Cloudflare. That address is public: mail.hireadda.in, autoconfig.hireadda.in and autodiscover.hireadda.in point straight at it, because mail can't go through Cloudflare. Anyone can connect to it, ask for hireadda.in and skip Cloudflare's protections. Our own WAF and rate limits still apply.

**A plain firewall rule doesn't fit.**

- Allowing only Cloudflare's addresses on ports 80 and 443 would break the hosts visitors reach directly:
  - webmail on mail.hireadda.in;
  - autoconfig and autodiscover;
  - the HTTP-01 renewals of `mail-hireadda-tls`, which Let's Encrypt makes straight to port 80.
- An IP allow-list annotation doesn't work either. With the real-IP setting on, nginx sees the visitor's address, not Cloudflare's.

**Options to evaluate:**

- **Cloudflare Authenticated Origin Pulls.** Cloudflare presents a client certificate. The Cloudflare-proxied Ingresses (api, api-auth, frontend, otel, grafana, logs) require it with the `auth-tls-*` annotations; the mail hosts don't.
- **Cloudflare Tunnel** for the proxied hosts, leaving ports 80 and 443 to the mail hosts.
- **Move the mail web pages behind Cloudflare.** SMTP and IMAP can't be proxied, but webmail and autoconfig can, on their own names. Then the firewall can allow only Cloudflare on 80 and 443, and `mail-hireadda-tls` moves to DNS-01.

## 7. Rules that still apply when this is picked up

- helm and kubectl writes need the owner's OK. Make one change at a time, with the rollback ready.
- Never restart k3s, or the mail server, without the owner's go-ahead. Items 6 and 7 need a planned window.
- Keep `infra/ansible/playbooks/03-post-install.yml` in step with every helm change made on the server.
- Never print secret values. Seal new values with `kubeseal --raw`.
- The Redis password stays as it is.

## 8. How to check

- **Browser ↔ Cloudflare.** `curl -s https://hireadda.in/cdn-cgi/trace | grep kex` shows `kex=X25519MLKEM768`. Do the same for api.hireadda.in.
- **Cloudflare ↔ our server.** Run with Node 24 from any machine, as `node pq-check.mjs <server IP>` (mail.hireadda.in resolves to it). Both groups should print `ok`:

  ```js
  import tls from 'node:tls';

  for (const group of ['X25519MLKEM768', 'X25519']) {
    const socket = tls.connect(
      { host: process.argv[2], port: 443, servername: 'hireadda.in', ecdhCurve: group },
      () => {
        console.log(group, 'ok', socket.getProtocol());
        socket.end();
      },
    );
    socket.on('error', (error) => console.log(group, 'failed', error.code));
  }
  ```

  If the side finding has been fixed and direct connections are refused, run it from a backend pod against the node's address.

- **Server certificate key type.** `echo | openssl s_client -connect <server IP>:443 -servername hireadda.in 2>/dev/null | openssl x509 -noout -text | grep 'Public Key Algorithm'` shows `rsaEncryption` today and `id-ecPublicKey` after item 2. It reads only the public certificate.
- **SSH.** `ssh -v deploy@<server IP> exit 2>&1 | grep 'kex: algorithm'`.
- **ingress-nginx's OpenSSL.** `kubectl exec -n ingress-nginx <controller pod> -- nginx -V 2>&1 | grep -i openssl`.
- **Mail.** From a machine with OpenSSL 3.5: `openssl s_client -starttls smtp -connect mail.hireadda.in:587 -groups X25519MLKEM768 </dev/null`. It fails today (classical only), and should succeed after item 6.
- **DKIM.** `dig +short TXT mail._domainkey.hireadda.in`. An RSA-2048 key has about 390 base64 characters after `p=`.
- **Sign-in algorithm.** `printenv JWT_ALGORITHM` in a backend pod shows `HS256`.

## 9. Sources

Threat and deadlines:

- NIST IR 8547, final (October 2026): https://nvlpubs.nist.gov/nistpubs/ir/2026/NIST.IR.8547.pdf
- NIST announcement: https://www.nist.gov/news-events/news/2026/10/nist-report-provides-guidelines-transition-post-quantum-cryptography
- India, DST quantum-safe ecosystem: https://dst.gov.in/quantum-safe-ecosystem-in-india and https://dst.gov.in/sites/default/files/Quantum-Safe-Ecosystem-in-India.pdf
- India roadmap summary: https://postquantum.com/security-pqc/india-quantum-safe-final-roadmap/
- Qubit estimates: https://thequantuminsider.com/2025/05/24/google-researcher-lowers-quantum-bar-to-crack-rsa-encryption/ and https://thequantuminsider.com/2026/03/31/q-day-just-got-closer-three-papers-in-three-months-are-rewriting-the-quantum-threat-timeline/

Cloudflare and browsers:

- Post-quantum to origins: https://developers.cloudflare.com/ssl/post-quantum-cryptography/pqc-to-origin/
- Automatic origin key exchange: https://developers.cloudflare.com/ssl/origin-configuration/automatic-key-exchange/
- Post-quantum authentication to origins (ML-DSA, Custom Origin Trust Store): https://blog.cloudflare.com/post-quantum-authentication-to-origins/
- Chrome's plan for post-quantum certificates: https://security.googleblog.com/2026/02/cultivating-robust-and-efficient.html

ingress-nginx retirement:

- https://kubernetes.io/blog/2025/11/11/ingress-nginx-retirement/
- https://kubernetes.io/blog/2026/01/29/ingress-nginx-statement/
- https://www.cncf.io/blog/2026/04/02/ingress-nginx-retirement-experience-from-end-users/
- https://community.f5.com/t/the-ingress-nginx-alternative-f5-nginx-ingress-controller-for-the-long-term/76818

SSH, mail, secrets and passkeys:

- OpenSSH and post-quantum key exchange: https://www.openssh.com/pq.html and https://www.openssh.com/txt/release-10.0
- Sealed Secrets crypto notes: https://github.com/bitnami-labs/sealed-secrets/blob/main/docs/developer/crypto.md
- age 1.3 post-quantum recipients: https://sources.debian.org/src/age/1.3.1-3/pq.go
- ML-DSA for WebAuthn: https://www.ietf.org/archive/id/draft-vitap-ml-dsa-webauthn-04.txt and https://bugzilla.mozilla.org/show_bug.cgi?id=2064183
- Postfix and ML-KEM with OpenSSL 3.5: the postfix-users mailing list (no link kept)
