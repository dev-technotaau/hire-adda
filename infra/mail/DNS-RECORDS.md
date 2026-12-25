# DNS records for hireadda.in mail

The mail server is docker-mailserver (container `hireadda_mailserver`) on the VPS at
`145.223.19.154` / `2a02:4780:12:8ef5::1`. DNS for `hireadda.in` is on **Cloudflare**
(`clint.ns.cloudflare.com`, `sue.ns.cloudflare.com`) with **DNSSEC on** (DS record at the
`.in` registry).

Every record below was checked live on 16 Nov 2026.

**Rule:** every mail record is **DNS only** (grey cloud). Only `mta-sts` is proxied, because
it is a web host.

---

## Mail host and routing

| Type | Name   | Content                | Proxy    |
| ---- | ------ | ---------------------- | -------- |
| A    | mail   | `145.223.19.154`       | DNS only |
| AAAA | mail   | `2a02:4780:12:8ef5::1` | DNS only |
| MX   | @      | `10 mail.hireadda.in`  |          |
| MX   | bounce | `10 mail.hireadda.in`  |          |

**Reverse DNS (PTR)** is set in the Hostinger VPS panel, not in Cloudflare. Both addresses
point to `mail.hireadda.in`, matching the A and AAAA records. Receivers (Gmail above all)
reject mail from an address without a matching PTR.

**IPv6 is refused on the mail ports (21 Dec 2026), so the AAAA record should go.** The mail
container has no IPv6 address. Docker's proxy carried every IPv6 client in from 172.16.1.1,
the address the whole cluster shares, so a mail app's wrong passwords over IPv6 got the
cluster banned (18 to 21 Dec, all app email stopped). The host firewall now refuses IPv6 on
25, 465, 587, 993 and 2525 with a reset, and clients retry over IPv4 at once
(`infra/ansible/group_vars/all.yml`, `ufw_rules`). Deleting the `mail` AAAA record (the
`autoconfig` and `autodiscover` CNAMEs follow it) stops clients from trying IPv6 first;
webmail then also goes IPv4 only. The IPv6 PTR can stay: outgoing mail leaves over IPv4, since
the container has no IPv6.

---

## SPF

| Type | Name   | Content                             |
| ---- | ------ | ----------------------------------- |
| TXT  | @      | `v=spf1 mx ip4:145.223.19.154 -all` |
| TXT  | bounce | `v=spf1 a:mail.hireadda.in -all`    |
| TXT  | mail   | `v=spf1 a -all`                     |

SPF is checked against a different domain depending on what is being sent, so there are three
records:

- **`@`**: ordinary mail, whose envelope sender is `…@hireadda.in`.
- **`bounce`**: bulk notifications and email campaigns, whose envelope sender is
  `bounce+…@bounce.hireadda.in`. This is VERP, from `EMAIL_BOUNCE_DOMAIN` in the backend
  ConfigMap.
- **`mail`**: the bounce notices the server itself sends have an empty envelope sender, so
  receivers check the server's HELO name, `mail.hireadda.in`.

Keep exactly one `v=spf1` record per name.

---

## DKIM

| Type | Name             | Content                                    |
| ---- | ---------------- | ------------------------------------------ |
| TXT  | mail.\_domainkey | `v=DKIM1; h=sha256; k=rsa; p=<public key>` |

OpenDKIM signs everything `@hireadda.in` with the selector `mail` (2048-bit RSA).

**Paste the key as one unbroken string.** Print it with:

```bash
sudo docker exec hireadda_mailserver cat /tmp/docker-mailserver/opendkim/keys/hireadda.in/mail.txt
```

That file is in BIND format, with the key split over several quoted lines. Join the pieces
**without line breaks or spaces** before pasting. Cloudflare splits long values into
255-character strings itself.

Until 16 Nov 2026 the live record had a line break and two spaces inside `p=`. Google
tolerated it, but stricter receivers (Microsoft- and Cisco-protected domains in the DMARC
reports) returned DKIM `permerror`.

Check the published key against the signing key:

```bash
sudo docker exec hireadda_mailserver opendkim-testkey -d hireadda.in -s mail \
  -k /tmp/docker-mailserver/opendkim/keys/hireadda.in/mail.private -vvv
# "key OK". The "key not secure" line only means OpenDKIM doesn't validate DNSSEC itself.
```

---

## DMARC

| Type | Name    | Content                                                                                                                     |
| ---- | ------- | --------------------------------------------------------------------------------------------------------------------------- |
| TXT  | \_dmarc | `v=DMARC1; p=reject; sp=reject; rua=mailto:dmarc@hireadda.in; ruf=mailto:dmarc@hireadda.in; adkim=s; aspf=r; pct=100; fo=1` |

- **`p=reject` / `sp=reject`:** mail that passes neither aligned SPF nor aligned DKIM is
  refused, for the domain and every subdomain. Forwarded mail whose signature broke on the
  way is refused too; that is the expected cost of a strict policy.
- **`adkim=s`:** messages are signed as `d=hireadda.in`, the exact From domain.
- **`aspf=r`** (relaxed, since 16 Nov 2026): VERP envelopes on `bounce.hireadda.in` only
  align with `hireadda.in` under relaxed alignment. With `aspf=s`, DKIM would be their only
  way to pass DMARC.
- Reports arrive in the `dmarc@hireadda.in` mailbox, which is a real account, not an alias.
  See [Reading the reports](#reading-the-reports).

---

## MTA-STS and TLS reporting

| Type  | Name         | Content                                          | Proxy   |
| ----- | ------------ | ------------------------------------------------ | ------- |
| TXT   | \_mta-sts    | `v=STSv1; id=20260414000000`                     |         |
| CNAME | mta-sts      | `hireadda.in`                                    | Proxied |
| TXT   | \_smtp.\_tls | `v=TLSRPTv1; rua=mailto:tls-reports@hireadda.in` |         |

The policy is the static file `frontend/public/.well-known/mta-sts.txt`
(`mode: enforce`, `mx: mail.hireadda.in`, `max_age: 604800`). It is served at
`https://mta-sts.hireadda.in/.well-known/mta-sts.txt` by the `mta-sts` host in
`infra/k8s/ingress/ingress.yaml`.

- That host routes the exact path only. **Never redirect it**: senders don't follow
  redirects for the policy.
- **Change the `id`** in the `_mta-sts` record whenever the policy file changes.
- TLS reports arrive in the `tls-reports@hireadda.in` mailbox.

---

## DANE (TLSA)

| Type | Name             | Content                                           |
| ---- | ---------------- | ------------------------------------------------- |
| TLSA | \_25.\_tcp.mail  | `3 1 1 <SHA-256 of the certificate's public key>` |
| TLSA | \_465.\_tcp.mail | same                                              |
| TLSA | \_587.\_tcp.mail | same                                              |

These records only take effect because DNSSEC is on. **If they don't match the certificate,
senders that check DANE refuse to deliver.**

The certificate comes from cert-manager (`infra/k8s/mail-tls/certificate.yaml`) with
`rotationPolicy: Never`, so the key, and with it the hash, survives every renewal. Hash of the
live certificate's key:

```bash
echo QUIT | openssl s_client -connect mail.hireadda.in:465 -servername mail.hireadda.in 2>/dev/null \
  | openssl x509 -pubkey -noout | openssl pkey -pubin -outform DER | openssl dgst -sha256
```

If the key ever has to change:

1. Publish the new hash beside the old one (two TLSA records per port).
2. Wait at least one TTL.
3. Switch the certificate.
4. Remove the old records.

---

## Mail client auto-configuration

| Type  | Name                | Content                    | Proxy    |
| ----- | ------------------- | -------------------------- | -------- |
| CNAME | autoconfig          | `mail.hireadda.in`         | DNS only |
| CNAME | autodiscover        | `mail.hireadda.in`         | DNS only |
| SRV   | \_imaps.\_tcp       | `0 1 993 mail.hireadda.in` |          |
| SRV   | \_submission.\_tcp  | `0 1 587 mail.hireadda.in` |          |
| SRV   | \_submissions.\_tcp | `0 1 465 mail.hireadda.in` |          |

---

## Other records

| Type | Name           | Content                                                      |
| ---- | -------------- | ------------------------------------------------------------ |
| TXT  | default.\_bimi | `v=BIMI1; l=https://hireadda.in/icons/logo-bimi.svg;`        |
| CAA  | @              | `0 issue "letsencrypt.org"`, `0 issuewild "letsencrypt.org"` |

- **BIMI:** the logo is the robot in its everyday clothes (since 26 Dec 2026; the letters "H A"
  before). The file is SVG Tiny-PS with a `<title>`: square, its size in pixels, a solid
  background, at most 32 KB, plain shapes only (no groups). A test keeps it to these rules
  (`frontend/src/components/mascot/__tests__/mail-logo.test.ts`). After a change, mail apps can
  show the previous logo for a day or two; this record stays as it is.
  Gmail also requires a VMC or CMC certificate (the `a=` tag) before it shows the logo. A
  certificate holds one exact file: with one in place, a new logo needs a new certificate.
- **CAA:** Cloudflare adds its own certificate authorities for proxied hosts automatically.

---

## Verification

```bash
dig +short MX hireadda.in                        # 10 mail.hireadda.in.
dig +short TXT hireadda.in | grep spf1           # one v=spf1 record
dig +short TXT mail.hireadda.in                  # "v=spf1 a -all"
dig +short TXT _dmarc.hireadda.in                # "v=DMARC1; p=reject; …"
dig +short TXT mail._domainkey.hireadda.in       # no spaces or line breaks inside p=
dig +short TLSA _25._tcp.mail.hireadda.in        # equals the hash from the DANE section
dig +short -x 145.223.19.154                     # mail.hireadda.in.
dig +dnssec +short DS hireadda.in                # DNSSEC delegation present
curl -s https://mta-sts.hireadda.in/.well-known/mta-sts.txt   # mode: enforce
```

Online tools:

- [MXToolbox SuperTool](https://mxtoolbox.com/SuperTool.aspx): records and blacklists.
- [mail-tester](https://www.mail-tester.com): a scored test message.
- [Internet.nl mail test](https://internet.nl/test-mail/): DNSSEC, DANE, MTA-STS and
  TLS in one run.

---

## Reading the reports

DMARC aggregate reports (XML, gzip or zip attached) and TLS reports (JSON, gzip) arrive as
mail. Dump a mailbox with:

```bash
sudo docker exec hireadda_mailserver doveadm fetch -u dmarc@hireadda.in text mailbox INBOX all
```

Each message starts with a `text:` line. Decode the attachments and sum the records per
reporter. Look for:

- DKIM `fail` or `permerror` on mail from the server's own IPs;
- SPF `fail` on the server's own IPs;
- any IP other than the server's sending as `hireadda.in`.

`tls-reports@hireadda.in` works the same way. Its JSON gives successful and failed sessions
per policy (`sts`, `tlsa`).
