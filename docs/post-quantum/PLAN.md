# Post-quantum cryptography: what we use and how we would switch

Findings and proposal, 6 Dec 2026; **re-checked live on 8 Dec 2026**. **Deferred by the owner on 6 Dec 2026.** Three items are done by other work ([docs/ingress-replacement](../ingress-replacement/PLAN.md), 7 Dec 2026): **item 1** (post-quantum key exchange pinned on our server), **item 2** (every web certificate is ECDSA P-256) and **item 5** (ingress-nginx replaced and removed). Items 3, 4 and 6 to 9 and the side finding (section 6) are open; items 10 to 12 wait for outside standards. All checks were read-only. Versions drift, so re-run the checks in section 8 before starting any item.

## 1. Summary

**Short answer.** RSA-2048 is left in only a few places, and none of them encrypts our connections: DKIM email signing, WhatsApp Flows (Meta's protocol), Google's service-account sign-in and the RS256 passkey option. The web certificates moved to ECDSA P-256 on 7 Dec 2026. All web traffic uses post-quantum key exchange, now pinned on our server.

**Is RSA-2048 still safe?** It isn't broken today: no existing quantum computer can break it. But the estimate of what it would take has dropped fast:

- about 20 million noisy qubits (Gidney and Ekerå, 2019);
- under 1 million (Gidney, 2025);
- some 2026 papers claim around 100,000.

**Deadlines.**

- **NIST IR 8547** (final, October 2026) deprecates RSA and elliptic-curve crypto after 2030 and disallows them after 2035.
- **India's national roadmap** (DST, May 2026) asks ordinary companies for foundations by 2028, high-priority systems by 2030 and full post-quantum adoption by 2033.

**What matters most.** Anything encrypted today, because an attacker can record it now and decrypt it once a quantum computer exists ("harvest now, decrypt later"). Two things are open to that, and both were still open on 8 Dec 2026:

- the secrets stored in git (Sealed Secrets, RSA-4096). These matter most, because they stay in the repository and its history for years (items 4 and 8);
- mail transport (SMTP/IMAP), which still uses classical key exchange (item 6).

Signatures and certificates only need to be safe on the day such a computer exists, so they can wait for the new standards.

## 2. What we use today (re-checked 8 Dec 2026)

| Where                                              | What it uses                                                                                                                            | Post-quantum?                                                                                                                   | Item         |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| Browser ↔ Cloudflare                               | TLS 1.3 with X25519MLKEM768 for every client that offers it (all current browsers)                                                      | Yes (checked on hireadda.in and api.hireadda.in with a client that offers it)                                                   | —            |
| Cloudflare ↔ our server                            | Envoy Gateway pins X25519MLKEM768, then X25519, P-256 and P-384 (`infra/k8s/gateway/gateway.yaml`)                                      | Yes, pinned                                                                                                                     | 1 (done)     |
| Our server's TLS certificates                      | ECDSA P-256 for all of them (Let's Encrypt through cert-manager, renewed over DNS-01)                                                   | Only proves who the server is                                                                                                   | 2 (done), 11 |
| Mail server certificate (SMTP/IMAP)                | ECDSA P-256, same key kept across renewals (DANE)                                                                                       | Only proves who the server is                                                                                                   | —            |
| Cloudflare's own certificate                       | ECDSA P-256                                                                                                                             | Waits for post-quantum certificates (Chrome plans them for 2027)                                                                | 10           |
| SSH to the server                                  | sntrup761x25519 hybrid                                                                                                                  | Yes (the newer ML-KEM version needs OpenSSH 9.9; we have 9.6)                                                                   | 7            |
| Kubernetes (k3s)                                   | Built with Go 1.24, post-quantum by default                                                                                             | Yes                                                                                                                             | —            |
| App → Twilio, Razorpay, Meta, Google               | Node 24.23 with OpenSSL 3.5.9, which offers X25519MLKEM768                                                                              | Yes, where the provider supports it                                                                                             | —            |
| Email transport (SMTP/IMAP)                        | docker-mailserver v15.1.0 with OpenSSL 3.0.17, classical only                                                                           | **No**                                                                                                                          | 6            |
| Email signing (DKIM, `mail._domainkey`)            | RSA-2048                                                                                                                                | Only proves the sender                                                                                                          | 12           |
| Secrets stored in git (Sealed Secrets)             | RSA-4096 OAEP plus AES-256-GCM: 9 files, 270 values, about 55 of them real secrets (the rest are settings sealed along with the `.env`) | **No**: our main "record now, decrypt later" exposure                                                                           | 4, 8         |
| Sign-in tokens                                     | HS256 (a shared secret, not RSA)                                                                                                        | Yes, but the unused RSA keys are still in the sealed secret, and the code still falls back to RS256 if the setting goes missing | 3            |
| WhatsApp Flows                                     | RSA-2048 OAEP plus AES-128-GCM                                                                                                          | Meta's protocol, not ours to change                                                                                             | 12           |
| Google Indexing API sign-in                        | RS256 service-account token (`backend/src/ingest/seo/ramp.ts`)                                                                          | Google's protocol, not ours to change                                                                                           | —            |
| Personal data, passwords, one-time codes, webhooks | AES-256-GCM, bcrypt, HMAC-SHA256, TOTP                                                                                                  | Yes: quantum computers don't break these                                                                                        | —            |
| Passkeys                                           | Ed25519, ES256, RS256 (the `@simplewebauthn` defaults)                                                                                  | Waiting on the WebAuthn standard                                                                                                | 12           |
| Inside the cluster (Postgres, Redis, OpenSearch)   | Plain connections                                                                                                                       | Not a network exposure: the traffic never leaves the server                                                                     | —            |
| Backups                                            | R2 encrypts them at rest (AES-256); we don't encrypt them before upload                                                                 | Fine at rest                                                                                                                    | 9            |

**Versions seen on 8 Dec 2026:**

- Server: Ubuntu 24.04.4, OpenSSL 3.0.13, OpenSSH 9.6p1.
- k3s v1.34.5 (built with Go 1.24.13, seen on 6 Dec).
- Front door: Envoy Gateway v1.9.4 with Envoy 1.39.6, which is built on BoringSSL. ingress-nginx is gone (7 Dec 2026).
- App pods: Node 24.23.0 with OpenSSL 3.5.9.
- Mail: docker-mailserver v15.1.0 under the tag `latest` (image built 12 Aug 2025), with Debian 12.11, Postfix 3.7.11, Dovecot 2.3.19.1 and OpenSSL 3.0.17. It offers X25519, X448, P-256 and other classical groups. Newer releases: v16.0.0 (30 Aug 2026, Debian 13), v16.0.1 and v17.0.0 (5 Nov 2026).
- Postgres 16 (`postgres:16-alpine`, 16.13 on 6 Dec; ssl off), sealed-secrets 0.36.6, cert-manager v1.20.2, Argo CD v3.3.8 (chart 9.5.9).
- Keys: web certificates ECDSA P-256; DKIM RSA-2048; mail certificate ECDSA P-256; Cloudflare edge certificate ECDSA P-256; deploy SSH key Ed25519.

## 3. Phase 1: now, all small changes

Items 1, 2 and 5 are done. Items 3 and 4 are small and independent. Every helm or kubectl write needs the owner's OK, one change at a time, with the rollback ready.

### Item 1. Pin post-quantum key exchange on the server

**Done 7 Dec 2026.** Envoy Gateway's ClientTrafficPolicy pins X25519MLKEM768, then X25519, P-256 and P-384 (`infra/k8s/gateway/gateway.yaml`). On 8 Dec a handshake straight to the server negotiated X25519MLKEM768 over TLS 1.3, and an X25519-only handshake also succeeded. Clients without X25519 still get P-256 or P-384. It applies to every host, including mail.hireadda.in, autoconfig and autodiscover, which visitors reach directly.

### Item 2. Switch the server certificates from RSA-2048 to ECDSA P-256

**Done 7 Dec 2026** (decision D6 of docs/ingress-replacement). Every web certificate, Argo CD's two included, has an ECDSA P-256 key and is written out in `infra/k8s/gateway/certificates.yaml`. It is not post-quantum: a quantum computer breaks ECDSA too. Item 11 is the post-quantum step; this one made the keys smaller and retired RSA in the meantime.

**Don't touch `infra/k8s/mail-tls/`.** That certificate (secret `mail-tls`, for SMTP and IMAP) keeps the same ECDSA key across renewals because the DANE/TLSA records in DNS pin it. `mail-hireadda-tls` is a different certificate, for the mail web hosts on port 443.

### Item 3. Remove the unused RSA sign-in keys and make HS256 the code's default

**Today (still true on 8 Dec 2026).**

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

**Why.** If the Sealed Secrets RSA-4096 key is ever broken, every value ever sealed into git history can be read. Rotating changes the real values, so the old copies decrypt to values that no longer work.

**When.** Once a year, and straight away when someone with access to the repository or the cluster leaves.

**What's there (8 Dec 2026).** 9 sealed-secret files, 270 values. About 55 are real secrets; the rest are settings sealed along with the `.env`.

**What to rotate, and what each needs first:**

- **Our own secrets** (we generate a new value, seal it and deploy):
  - **`JWT_SECRET` and `JWT_REFRESH_SECRET`.** `jwt.ts` checks tokens against one secret, so rotating either one signs every user out (access tokens last 15 minutes, refresh tokens 30 days). First teach `jwt.ts` and `socket.ts` to accept the previous secret for 30 days while signing with the new one. That support didn't exist on 8 Dec.
  - **`FIELD_ENCRYPTION_KEY`.** Follow the steps in `backend/src/scripts/reencrypt-fields.ts`:
    1. keep the old key in `FIELD_ENCRYPTION_KEYS`;
    2. set the new key and `FIELD_ENCRYPTION_KEY_ID`, then deploy;
    3. run `npm run reencrypt` (with `-- --dry-run` first) until it reports 0 rows on the old key;
    4. drop the old key.
  - **`EMAIL_UNSUBSCRIBE_SECRET`.** Unsubscribe links in emails already sent must keep working, so accept the old and new secret together first.
  - **`COOKIE_SECRET`, `CSRF_SECRET` and `BFF_SECRET`.** Rotating can end sessions or fail forms already open; `BFF_SECRET` is shared by the website and the API (and the page cache's fill token comes from it), so both deploy together.
  - **`AUDIT_SEAL_KEY`.** Check how old audit entries are verified before changing it.
  - **Database passwords** (`POSTGRES_PASSWORD`, `DATABASE_URL`, `DIRECT_URL`). Change the role's password and every place that uses it together (connection strings, PgBouncer, backups, the metrics exporter), so find all of them first.
  - **Admin and service passwords** (super-admin, Grafana, the logs site's `htpasswd`, Kafka, the mail accounts the app signs in with). The mail accounts follow the 2 Dec 2026 rotation steps, including fail2ban.
  - **`VAPID_PRIVATE_KEY`.** Rotating it breaks every existing browser push subscription, so leave it unless it leaks.
  - **Not the Redis password: it stays as it is (owner's decision).**
- **Keys issued by providers** (Razorpay, Twilio, Meta/WhatsApp, Google, LinkedIn, Cloudflare, R2, Cloudinary, Sentry, PagerDuty, GSTIN and others): the owner creates a new key in each dashboard, we seal and deploy it, then the owner revokes the old one. Webhook secrets change on the provider's side at the same moment.

**How.** Seal each new value with `kubeseal --raw`, never print values, and rotate one secret at a time, checking the app after each. The usual mistake is a place still using the old value, so list every user of a secret before changing it.

### Item 5. Replace ingress-nginx

**Done 7 Dec 2026:** [docs/ingress-replacement](../ingress-replacement/PLAN.md). Envoy Gateway serves every site and ingress-nginx is uninstalled. Kubernetes had retired ingress-nginx in March 2026, so it got no more security patches. The notes this item held on 6 Dec (what the replacement had to keep, the options, the cutover) are in git history; the ingress plan superseded them.

## 4. Phase 2: 2027

6. **Mail server.**
   - **Today:** docker-mailserver v15.1.0 under the tag `latest`, built 12 Aug 2025: Debian 12, Postfix 3.7, Dovecot 2.3, OpenSSL 3.0. It also lacks every Debian security update since August 2025, which is now the stronger reason to upgrade.
   - **Target:** a pinned v17.0.0 (5 Nov 2026). v16.0.0 (30 Aug 2026) moved to Debian 13, which brings OpenSSL 3.5, so post-quantum key exchange for SMTP and IMAP, plus much newer Postfix, Dovecot 2.4, Fail2Ban 1.1 and Rspamd. v17 images are rebuilt weekly with current Debian security updates.
   - **Risk: medium.** v16's notes say: "expect major breaking changes in case you run custom configs". Ours are `postfix-main.cf`, `postfix-virtual.cf`, the OpenDKIM keys, `user-patches.sh` (a startup script) and `fail2ban-jail.cf`. A newly created container loads `fail2ban-jail.cf` for the first time (today it is ignored), so read it before the switch. No mail is lost: other servers retry for days, and the app's own emails are delayed, not dropped.
   - **Steps:**
     1. Prepare, with no downtime: read the v16 and v17 upgrade notes against our custom files; test v17 in a throwaway container with a copy of the config and some mail, on other ports (it starts cleanly, a test account logs in, DKIM signs); back up the whole mail folder (config, mailboxes, DKIM keys); pull the v17 image in advance.
     2. In a quiet hour, with the owner's go-ahead: pin `v17.0.0` in the compose file instead of `latest` and recreate the container. SMTP, IMAP and webmail are down for about 1 to 3 minutes.
     3. Check: Postfix, Dovecot, OpenDKIM and Fail2Ban run; the app's mailbox logins resume and the cluster address isn't banned; a real test email goes out and comes in; the TLSA records still match (keep `mail-tls` and its key as they are); a post-quantum handshake on 587, 465 and 993 succeeds (section 8); the mail log shows no TLS errors for a day. According to the postfix-users list, Postfix built against OpenSSL 3.5 does ML-KEM out of the box, but Postfix later changed a default because some network equipment mishandles the larger TLS hello, so check what the new image actually negotiates.
     4. Roll back, if needed, to v15.1.0 (kept on the server): another 1 to 3 minute restart. The mailbox files work with both versions.
   - **Gain.** Few mail servers and mail apps offer post-quantum key exchange yet, so that gain grows over time. The security updates and the pinned version count from day one.
7. **Server OS.**
   - Move to Ubuntu 26.04 LTS for OpenSSH 10 (whose default key exchange is mlkem768x25519-sha256) and OpenSSL 3.5. On 8 Dec the server ran Ubuntu 24.04.4 with OpenSSH 9.6, whose SSH key exchange is already a post-quantum hybrid (sntrup761x25519).
   - It upgrades the only production server, so plan it with the owner, with backups and a way back.
8. **Secrets in git.** Replace the RSA lock itself, so copies made from then on stay safe even against a quantum computer.
   - Option 1: move to post-quantum encryption when Sealed Secrets adds it. Its own crypto notes say replacing RSA is the highest priority for its post-quantum security. The workflow stays as it is today: re-seal every value.
   - Option 2: switch to SOPS with age 1.3's post-quantum recipients (mlkem768x25519). Check that SOPS supports them first. Argo CD would decrypt at deploy time through a plugin (for example KSOPS) or an operator holding the age key in the cluster. That changes how secrets are edited and deployed, so migrate one file at a time and keep each SealedSecret until its replacement works.
   - Either way, rotate every secret afterwards (item 4): the RSA-sealed copies stay in git history.
   - Not in the original proposal: a secrets manager with the External Secrets Operator keeps no secret values in git at all, which removes this exposure, at the cost of one more service to run.
9. **Backups (optional).** Encrypt database backups ourselves before upload, for example with age and a post-quantum recipient. R2 already encrypts them at rest. Nothing encrypts them before upload today (8 Dec).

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

**Still true on 8 Dec 2026.** A TLS connection made straight to the server's address, asking for hireadda.in, is answered (by Envoy now). That address is public: mail.hireadda.in, autoconfig.hireadda.in and autodiscover.hireadda.in point straight at it, because mail can't go through Cloudflare. Anyone can connect to it, ask for hireadda.in and skip Cloudflare's protections. Our own firewall (ModSecurity) and rate limits still apply.

**A plain firewall rule doesn't fit.** Ports 443 and 80 are redirected to Envoy's 10443 and 10080, which are open to everyone. Allowing only Cloudflare's addresses would break the hosts visitors reach directly: webmail on mail.hireadda.in, autoconfig and autodiscover. (Certificate renewals no longer need port 80: every certificate renews over DNS-01 since 7 Dec 2026.)

**Options to evaluate:**

- **Cloudflare Authenticated Origin Pulls.** Cloudflare presents a client certificate. Envoy Gateway can require one on a listener, so the proxied hosts and the directly reached mail hosts would need separate listeners.
- **Cloudflare Tunnel** for the proxied hosts, leaving ports 80 and 443 to the mail hosts.
- **Move the mail web pages behind Cloudflare.** SMTP and IMAP can't be proxied, but webmail and autoconfig can, on their own names. Then the firewall can allow only Cloudflare on 80 and 443.

## 7. Rules that still apply when this is picked up

- helm and kubectl writes need the owner's OK. Make one change at a time, with the rollback ready.
- Never restart k3s, or the mail server, without the owner's go-ahead. Items 6 and 7 need a planned window.
- Keep `infra/ansible/playbooks/03-post-install.yml` in step with every helm change made on the server.
- Never print secret values. Seal new values with `kubeseal --raw`.
- The Redis password stays as it is.

## 8. How to check

- **Browser ↔ Cloudflare.** Open `https://hireadda.in/cdn-cgi/trace` in a browser and look for `kex=X25519MLKEM768`. From a script, use a client that offers it, such as Node 24 (curl shows it only when built with OpenSSL 3.5 or later; the curl on Windows shows `kex=X25519` because it doesn't offer ML-KEM):

  ```js
  import https from 'node:https';

  for (const host of ['hireadda.in', 'api.hireadda.in']) {
    https.get({ host, path: '/cdn-cgi/trace', ecdhCurve: 'X25519MLKEM768:X25519' }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => console.log(host, body.match(/^kex=.*$/m)?.[0]));
    });
  }
  ```

- **Cloudflare ↔ our server.** Run with Node 24 from any machine, as `node pq-check.mjs <server IP>` (mail.hireadda.in resolves to it). Both groups should print `ok` (they did on 8 Dec, over TLS 1.3):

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

- **Server certificate key type.** `echo | openssl s_client -connect <server IP>:443 -servername hireadda.in 2>/dev/null | openssl x509 -noout -text | grep 'Public Key Algorithm'` shows `id-ecPublicKey` (ECDSA) since 7 Dec. It reads only the public certificate.
- **SSH.** `ssh -v deploy@<server IP> exit 2>&1 | grep 'kex: algorithm'`.
- **Front door version.** `kubectl -n envoy-gateway-system get ds -o jsonpath='{..image}'` (Envoy is built on BoringSSL).
- **Mail software.** `sudo docker inspect -f '{{index .Config.Labels "org.opencontainers.image.version"}}' hireadda_mailserver` and `sudo docker exec hireadda_mailserver openssl version`.
- **Mail handshake.** From a machine with OpenSSL 3.5: `openssl s_client -starttls smtp -connect mail.hireadda.in:587 -groups X25519MLKEM768 </dev/null`. It fails today (classical only), and should succeed after item 6.
- **DKIM.** `dig +short TXT mail._domainkey.hireadda.in`. An RSA-2048 key has about 390 base64 characters after `p=` (392 on 8 Dec).
- **Sign-in algorithm.** `printenv JWT_ALGORITHM` in a backend pod shows `HS256`; `grep JWT_ALGORITHM backend/src/config/env.ts` shows the code's default.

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

Mail server releases:

- docker-mailserver v16.0.0 (Debian 13): https://github.com/docker-mailserver/docker-mailserver/releases/tag/v16.0.0
- docker-mailserver v17.0.0: https://github.com/docker-mailserver/docker-mailserver/releases/tag/v17.0.0

SSH, mail, secrets and passkeys:

- OpenSSH and post-quantum key exchange: https://www.openssh.com/pq.html and https://www.openssh.com/txt/release-10.0
- Sealed Secrets crypto notes: https://github.com/bitnami-labs/sealed-secrets/blob/main/docs/developer/crypto.md
- age 1.3 post-quantum recipients: https://sources.debian.org/src/age/1.3.1-3/pq.go
- ML-DSA for WebAuthn: https://www.ietf.org/archive/id/draft-vitap-ml-dsa-webauthn-04.txt and https://bugzilla.mozilla.org/show_bug.cgi?id=2064183
- Postfix and ML-KEM with OpenSSL 3.5: the postfix-users mailing list (no link kept)
