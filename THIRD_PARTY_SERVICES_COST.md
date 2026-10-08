# Hire Adda — Third-Party Services Cost Report

**What Hire Adda pays outside parties for, what is free, and what it would cost at scale.**

September 2026 · Rates checked against vendor pricing pages this month · USD converted at
**₹94.8** (spot, 8 September 2026) · **18% GST is added on top and is shown in every figure**

This covers external services only. Servers, hosting and domains are excluded, as requested.

### How to read this report

Two different kinds of number appear here, and they carry very different confidence:

|             |                                                                                                                                                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Rates**   | Published by the vendor. Checked this month. Treat as firm.                                                                                                                                                                            |
| **Volumes** | Our estimate of how much Hire Adda will consume. Derived from how the platform is actually built, but **not** from production telemetry, because the platform has not yet run at these volumes. Treat as planning figures, not quotes. |

Where a volume genuinely cannot be pinned down without live measurement, a **range** is given
rather than a single number. A precise-looking figure that is really a guess is worse than an
honest range.

---

## 1. At a glance

|                                      |                                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Services billed by usage             | Razorpay, WhatsApp, Twilio, Document AI, Gemini, Cloudflare R2, Cloud Talent, BigQuery, Firebase |
| Services on a flat plan              | Cloudinary, Sentry, Honeycomb, PostHog, Contentsquare, Cloudflare — each free until a threshold  |
| Third-party services costing nothing | 14 — listed in §3                                                                                |
| Services run in-house, so ₹0         | 15 — listed in §4                                                                                |

---

## 2. Services you pay for

### Razorpay — payment gateway

|                   |                                                                                                                                                                 |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free tier**     | None for an established merchant. The 0% welcome offer applies only to newly activated accounts, for 90 days or ₹5,00,000 of sales.                             |
| **Standard rate** | **2% + 18% GST = 2.36%** on domestic cards, UPI, netbanking and wallets.                                                                                        |
| **Higher rates**  | Corporate cards, credit-card EMI, cardless EMI, Amex and Diners: **3% + GST = 3.54%**. International cards: **3% + GST = 3.54%**.                               |
| **Other charges** | Same-day settlement 0.25% + GST. Instant refunds ₹7.99–₹14.99 each. Normal refunds and standard T+2 settlement are free. One-time KYC fee ₹199. No monthly fee. |
| **Example**       | ₹10,00,000 of sales in a month → **₹23,600** in fees.                                                                                                           |

> **Two things to know.** UPI is not free to you: the bank charges nothing, but Razorpay's 2%
> still applies, so a ₹1,000 UPI payment costs ₹23.60. And on a refund the customer's money is
> returned but the fee generally is not, so a refunded ₹5,000 sale still costs about ₹118.
>
> The 18% GST on gateway fees is normally recoverable as input tax credit. If Hire Adda claims
> it, the true cost is the 2% base, not 2.36%.

### Meta WhatsApp Business Cloud API

Billed **per message delivered**, by category. No monthly fee. India rates:

| Message type                                      | Rate    | With GST |
| ------------------------------------------------- | ------- | -------- |
| Marketing (campaigns, promotions)                 | ₹0.8631 | ₹1.0185  |
| Utility (application and status updates)          | ₹0.1150 | ₹0.1357  |
| Authentication (OTP)                              | ₹0.1150 | ₹0.1357  |
| Authentication from a non-India number            | ₹2.4971 | ₹2.9466  |
| Service / free-form replies — **from 1 Oct 2026** | ₹0.1150 | ₹0.1357  |

**Free today:** messages you receive, replies inside the 24-hour service window, and chats
started from a Click-to-WhatsApp ad (free for 72 hours).

**Example** — 20,000 utility + 5,000 marketing → ₹2,300 + ₹4,316 + GST = **₹7,806/month**.

### Twilio — SMS

|                    |                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Free tier**      | Trial credit only (~₹1,470, one time). None ongoing.                                                                                                   |
| **Price**          | **₹7.89 per SMS segment** to Indian numbers on Twilio's published international route ($0.0832). With GST: **₹9.31**. Phone number rental ~₹109/month. |
| **What sends SMS** | Mobile-number verification only. Sign-up OTP goes by **email**, not SMS, so SMS volume tracks phone verifications, not logins.                         |
| **Example**        | 1,000 verifications/month → **₹9,307**.                                                                                                                |

### Google Document AI — reading uploaded resumes

|               |                                                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Free tier** | 1,000 pages/month on basic Document OCR only. Entity extraction has **no free pages**.                                            |
| **Price**     | **₹2,844 per 1,000 pages** (~₹2.84/page) for Form Parser or a Custom Extractor. Basic OCR is far cheaper at ₹142 per 1,000 pages. |
| **Example**   | 2,000 resumes at one page each → **₹5,688/month**.                                                                                |

### Google Cloud Talent Solution — AI recommendations

|                  |                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free tier**    | 10,000 search calls/month **and** 10,000 stored jobs — perpetual.                                                                                                                     |
| **Price**        | ₹142 per 1,000 calls beyond that. Stored jobs ₹24 per 1,000 per month.                                                                                                                |
| **What uses it** | **Recommendations only** — "jobs recommended for you" and "candidates recommended for this role". Ordinary job and candidate search runs on self-hosted OpenSearch and costs nothing. |
| **Example**      | At 10,000 users, recommendation volume sits inside the free tier → **₹0**.                                                                                                            |

### Google Vertex AI — Gemini 2.5 Pro

|               |                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------- |
| **Free tier** | None on Vertex AI. Billed from the first token.                                           |
| **Price**     | Input **₹118 per million tokens**, output **₹948 per million**. Batch mode is about half. |
| **Example**   | 5M input + 1M output → ₹592 + ₹948 = **₹1,540/month**.                                    |

### Google BigQuery — analytics warehouse

|               |                                                                                                 |
| ------------- | ----------------------------------------------------------------------------------------------- |
| **Free tier** | 10 GB storage **and** 1 TB of queries per month, perpetual, per billing account.                |
| **Price**     | ₹711 per TB queried (Mumbai). Storage ₹2.18/GB-month, falling to ₹1.52 after 90 days untouched. |
| **Example**   | Billing-event volumes at 10,000 users sit inside the free tier → **₹0**.                        |

### Firebase — push notifications, live counters, presence

|               |                                                                                                                                                                               |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free tier** | **Push notifications (FCM): unlimited and free at any scale.** Realtime Database 1 GB stored + 10 GB/month transfer. Firestore 1 GB + 50,000 reads and 20,000 writes per day. |
| **Price**     | Realtime Database **₹474/GB stored** and **₹95/GB downloaded** ($5 and $1). Firestore charges per operation above the daily free allowance at Google Cloud rates.             |
| **Example**   | Presence and counter traffic sits inside the free tiers at 10,000 users → **₹0**.                                                                                             |

### Cloudflare R2 — resume and document storage

|                    |                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------ |
| **Free tier**      | 10 GB storage, 1M writes, 10M reads per month — and **unlimited free downloads**.                      |
| **Price**          | ₹1.42 per GB-month. Writes ₹427/million, reads ₹34/million.                                            |
| **What is stored** | Resumes and generated documents. Images are **not** here — avatars, logos and covers go to Cloudinary. |
| **Example**        | 200 GB of resumes → **₹270/month**.                                                                    |

> Bandwidth is the usual hidden cost with file storage. R2 charges nothing for downloads, which
> is why it was chosen over Amazon S3.

### Cloudinary — image delivery and processing

|               |                                                                                                                                     |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Free tier** | 25 credits/month, perpetual. One credit is roughly 1,000 transformations, or 1 GB of storage, or 1 GB of bandwidth.                 |
| **Price**     | Not metered — you move up a plan. **Plus ₹8,437/month** (annual) for 225 credits. Advanced ₹21,235/month for 600.                   |
| **Example**   | At 10,000 users, image storage and transformations are small; bandwidth is the variable. Likely **₹0–₹8,437** depending on traffic. |

### Sentry — error tracking and session replay

|               |                                                                                                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free tier** | 5,000 errors + 5M trace spans + **50 session replays** per month, 1 user.                                                                                                    |
| **Price**     | Team **₹2,465/month**, Business ₹7,584/month — both include the same volume. Extra replays about ₹0.36 each.                                                                 |
| **Example**   | The frontend records **10% of all sessions** as replays. At 10,000 users that is thousands of replays against 50 free, so a paid plan plus replay overage: **₹3,500/month**. |

### Honeycomb — request tracing

|               |                                                                    |
| ------------- | ------------------------------------------------------------------ |
| **Free tier** | 20M events/month, 60-day retention, unlimited users.               |
| **Price**     | Pro **₹14,220/month** for 50M events, then about ₹284 per million. |
| **Example**   | **₹0–₹14,220** at 10,000 users.                                    |

### Cloudflare — DNS, CDN, firewall, bot protection

|               |                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Free tier** | Free plan is genuinely free forever: DNS, CDN, SSL, basic firewall, unlimited bandwidth. **Turnstile** and **Web Analytics** are free at any scale. |
| **Price**     | Pro ₹2,370/month per domain adds WAF rule sets and image optimisation.                                                                              |
| **Example**   | Currently on Free → **₹0**.                                                                                                                         |

---

## 3. Third-party services that cost nothing

Live in production and free at any scale Hire Adda will reach:

| Service                   | Used for                                       |
| ------------------------- | ---------------------------------------------- |
| Firebase Cloud Messaging  | Push notifications — unlimited, free           |
| Google Sign-In            | One-tap login                                  |
| LinkedIn Sign-In          | Professional login                             |
| Google Analytics 4        | Site analytics                                 |
| Google Tag Manager        | Tag management                                 |
| Microsoft Clarity         | Session recordings and heatmaps                |
| Cloudflare Web Analytics  | Privacy-friendly traffic stats                 |
| Cloudflare Turnstile      | Bot and abuse protection                       |
| Meta Pixel                | Ad conversion tracking                         |
| Reddit / Quora / X Pixels | Ad conversion tracking                         |
| OpenStreetMap Nominatim   | Turning addresses into map coordinates         |
| Have I Been Pwned         | Blocking breached passwords                    |
| IndexNow                  | Instant search-engine indexing of new jobs     |
| Web Push (VAPID)          | Browser notifications — self-signed, no vendor |

---

## 4. Built and hosted in-house — what you are _not_ paying

Services companies normally rent. Hire Adda runs them on its own servers, so they cost nothing
beyond the servers themselves.

| What it does                              | Software                              | Typical managed price avoided |
| ----------------------------------------- | ------------------------------------- | ----------------------------- |
| Main database                             | PostgreSQL                            | ₹8,000–25,000/mo              |
| Cache and job queues                      | Redis                                 | ₹5,000–15,000/mo              |
| Event streaming                           | Apache Kafka                          | ₹15,000–40,000/mo             |
| Search engine                             | OpenSearch                            | ₹20,000–50,000/mo             |
| Email sending and receiving (Mail-Server) | Postfix, Dovecot, OpenDKIM, Roundcube | ₹5,000–20,000/mo              |
| Virus scanning of uploads                 | ClamAV                                | ₹3,000–10,000/mo              |
| Metrics and dashboards                    | Prometheus, Grafana                   | ₹15,000–60,000/mo             |
| Log collection                            | Loki, Promtail, Fluent Bit            | included above                |
| Request tracing                           | Tempo, OpenTelemetry Collector        | included above                |
| Alerting                                  | Alertmanager, Slack/Discord webhooks  | ₹2,000–8,000/mo               |
| Automated releases                        | Argo CD, Argo Rollouts                | ₹5,000–20,000/mo              |
| Server configuration                      | Ansible                               | —                             |
| Backups                                   | Velero, Kopia                         | ₹3,000–12,000/mo              |
| Secret encryption                         | Sealed Secrets                        | ₹2,000–15,000/mo              |
| Web server and routing                    | nginx                                 | —                             |

**Estimated saving: ₹80,000–₹2,75,000 per month**, depending on which vendors you compare
against. These are indicative market rates for equivalent managed services, not quotes.

---

## 5. What a month costs

Volume assumptions are stated in each row. Rates are firm; **volumes are estimates**.

|                                           |       10,000 users |           50,000 users |          200,000 users |
| ----------------------------------------- | -----------------: | ---------------------: | ---------------------: |
| _Payments processed_                      |        _₹5,00,000_ |           _₹25,00,000_ |         _₹1,00,00,000_ |
| **Razorpay** — 2.36% of the above         |            ₹11,800 |                ₹59,000 |              ₹2,36,000 |
| **Twilio SMS** — 1k/5k/20k verifications  |             ₹9,307 |                ₹46,535 |              ₹1,86,142 |
| _Twilio, on an Indian DLT route_          |             _₹295_ |               _₹1,475_ |               _₹5,900_ |
| **WhatsApp** — 25k/125k/500k messages     |             ₹7,806 |                ₹39,031 |              ₹1,56,126 |
| **Document AI** — 2k/10k/40k resume pages |             ₹5,688 |                ₹28,440 |              ₹1,13,760 |
| **Gemini** — 5M/25M/100M input tokens     |             ₹1,540 |                 ₹7,702 |                ₹30,810 |
| **Sentry** — 10% session-replay sampling  |             ₹3,500 |                 ₹7,800 |                ₹23,800 |
| **Cloudflare R2** — 200/900/3500 GB       |               ₹270 |                 ₹1,266 |                 ₹4,963 |
| **Cloudinary** — bandwidth-driven         |           ₹0–8,437 |                 ₹8,437 |                ₹21,235 |
| **Honeycomb** — depends on trace sampling |          ₹0–14,220 |         ₹14,220–40,000 |                ₹99,000 |
| **PostHog** — event volume                |                 ₹0 |              ₹0–12,000 |         ₹24,000–60,000 |
| **Cloud Talent** — recommendations only   |                 ₹0 |               ₹0–7,000 |          ₹4,300–34,000 |
| **Firebase** — FCM free, presence small   |                 ₹0 |                     ₹0 |               ₹0–2,400 |
| **BigQuery**                              |                 ₹0 |                   ₹741 |                 ₹3,000 |
| **Contentsquare**                         |                 ₹0 |                     ₹0 |             quote-only |
| **Cloudflare plan**                       |                 ₹0 |                     ₹0 |                 ₹2,370 |
| **Total, as currently configured**        | **₹39,900–62,600** | **₹2,13,200–2,58,000** | **₹9,05,600–9,73,600** |
| **Total, with an Indian SMS route**       | **₹30,900–53,600** | **₹1,68,100–2,12,900** | **₹7,25,400–7,93,400** |

Costs scale with **transactions, messages and resumes** — not with user numbers. Traffic growth
alone is close to free, because storage, delivery and analytics are the inexpensive parts.

---
