# Agent search: matching by meaning

12 Dec 2026, Part 6 added 16 Dec 2026 · **Planned, not built; on hold (owner, 12 Dec 2026).** Build only when the owner says go. · Settle first: section 2 (D1–D9)

Since 16 Dec 2026 this plan is part of the intelligence programme ([`docs/ai-platform/README.md`](../ai-platform/README.md)). Stage 1 builds Parts 1–5 for every search surface, not only the agent search, and Stage 2 builds Part 6. The decisions below still stand; [Stage 1, section 2](../ai-platform/stage-1-meaning-search.md) lists what changed.

**Superseded notes are marked where they stand** ("_Superseded 16 Dec 2026_"), each pointing to the file and section a builder follows instead. In short: switches live in SystemConfig `ai.switches`, flipped and audited in the AI console, never in Remote Config or environment variables; question vectors live only in the cache Redis; `MEANING_FIELDS` replaces `MEANING_MODEL`; one fixed merge window replaces `k = 100`; the k-NN query has its own timeout and a breaker per index; the meaning check is a tab of the AI console; and passages by meaning live in the backend's `passages` index, not on the website.

Written after the owner's questions of 11 Dec 2026 about Cloudflare's AI Search (crawler, vector database, indexing): which model to run, its size and cost, and where the vectors would live.

## 1. The plan in short

Today the agent search (`/.well-known/search` and the MCP `search` tool) finds results by their words. A question worded differently from a job, such as "someone to look after my shop accounts", misses "Accountant – Retail" because no word is shared. This plan adds matching by meaning, the way Cloudflare's AI Search does it, but built on our own data and our own server:

1. **A small language model we run ourselves** (`multilingual-e5-small`, about 120 MB) turns a text into 384 numbers, called a vector. Texts that mean the same thing get similar vectors, whether they're in English, Hindi or Hinglish. The model only makes vectors. It never searches.
2. **Every open job and every listed company gets a vector,** worked out when its text changes. A copy is kept in Postgres, so rebuilding a search index never runs the model again.
3. **OpenSearch stores the vectors in the documents it already searches** and finds the nearest ones (k-NN), under the same filters as today's search.
4. **Each agent question runs two searches,** one by words and one by meaning, and merges the two lists the way Cloudflare does (reciprocal rank fusion). A result that names what was asked still comes first.
5. **Our own pages are searched by their text, section by section** (Part 6). Today the refund policy, terms, privacy and other prose pages are found only by title and keywords, and an agent gets their one-line summary. With this part, the agent gets the section that answers the question, with a link to it. It works by words alone, so it can ship before the meaning search, which adds meaning to it later.

**What doesn't change:**

- No crawler, no new database, no outside AI service, and no cost per question.
- The same rules apply: the signed-out view only, contact details masked, and only jobs that search engines may index.
- The answer format stays the same.
- If the model is down or slow, an answer is exactly what it would be today.

**Rollout:** off → shadow (the meaning search runs and is measured, but its results aren't shown) → on. The owner flips the switch.

## 2. Decisions

**D1. The model.** _Open; recommended: `intfloat/multilingual-e5-small`, the compressed (int8) copy._

- **Licence:** MIT, free for commercial use.
- **Languages:** about 100, including Hindi, so "दिल्ली में ड्राइवर की नौकरी" and "driver job in Delhi" come out close together.
- **Vector size:** 384 numbers.
- **Size:** about 120 MB compressed, 470 MB at full size. The compressed copy loses very little accuracy.
- **Not chosen:**

  | Model                                       | Size (compressed) | CPU compared with e5-small | Why not                                                                                                                             |
  | ------------------------------------------- | ----------------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
  | bge-small-en-v1.5                           | ~35 MB            | same                       | English only                                                                                                                        |
  | EmbeddingGemma-300m (Google)                | ~300 MB           | ~5×                        | Better quality, but five times the CPU and Google's own licence terms. It's the upgrade path if e5-small proves too weak (Phase 5). |
  | Qwen3-Embedding-0.6B (Cloudflare's default) | ~600 MB           | ~20×                       | Built for GPUs. On our CPUs the first fill would take a day or more.                                                                |

- **Direction from the owner (11 Dec 2026):** a local model ("which local model we have to use"). No outside model API, so no question or job text leaves the server. Confirm with D1.

**D2. Where the vectors live.** _Open; recommended: OpenSearch does the storing and the searching, and Postgres keeps a plain copy._

- **OpenSearch** (k-NN, already in the 2.18 image we run) holds each vector as one more field of the job's or company's document. It does the meaning search under the same filters as the word search.
- **Postgres** keeps a copy of each vector in a plain table (`SearchVector`), with no vector search in Postgres. A rebuilt index reads the vectors from there instead of running the model again for every job (rebuilds happen on every layout change, section 3).
- **Not chosen:**
  - **pgvector:**
    - Our Postgres image doesn't include pgvector.
    - The word search and the rules on which jobs agents may see live in OpenSearch's queries, so they'd have to be copied into SQL.
    - Searching would put load on the main database that everything else depends on.
    - The 64 MB /dev/shm limit that breaks parallel VACUUM also breaks pgvector's parallel index builds.
  - **A separate vector database** (Qdrant, Weaviate and the like): another service to run, back up and watch, holding another copy of the jobs, with the same rule-copying problem. It buys nothing at our size.

**D3. What v1 covers.** _Open; recommended: the agent search only: jobs, companies and role pages._

- Phase 5 holds the rest, each part with its own go-ahead:
  - help answers and page passages by meaning (Part 6; their word-only version is D9);
  - community posts;
  - Hindi place names;
  - the website's own search box;
  - a bigger model.
- The website's search box serves every visitor and would need its own thresholds and checks, so it's a separate decision.

**D4. Public wording.** _Open; recommended: plain words, never "AI-powered"._

- Where we describe it (the `/developers/agents` page, llms.txt and the OpenAPI text), it reads "matches by meaning as well as by words".
- No sparkle icons anywhere (the site's icon rules of 22 Nov 2026).
- **The standing rule** (22 Nov and 9 Dec 2026): say "AI" only where it's true. A language model really is used here, so the word would be true, but the plain description is clearer for agents and makes no marketing claim.
- The owner chooses.

**D5. The switch.** _Recommended: a Remote Config flag `agentSearchMeaning` with the values `off`, `shadow` and `on`, defaulting to `off` in `backend/src/config/feature-flags.ts`._

- The owner flips it in Firebase Remote Config, with no deploy.
- A flip takes effect within the flag cache's 60 s.
- _Superseded 16 Dec 2026 (the decision, one switch with off, shadow and on, stands):_ the switch is `meaningSearch.agent_search` in SystemConfig `ai.switches`, with the states `off | shadow | staff | beta | on`, set only in the AI console (audited as `AI_SETTINGS_UPDATED`) and read through a 30–60 s cache ([Stage 1, section 2 and Phase 1.4](../ai-platform/stage-1-meaning-search.md); [01-architecture §10](../ai-platform/01-architecture.md)). Remote Config keys can't hold dots, can't carry beta targeting and are never audited. Passages use `agentPassages`, and passages by meaning `agentMeaning` ([Stage 2 Phases 2.1–2.2](../ai-platform/stage-2-agents-and-public-help.md)).

**D6. The answer format.** _Recommended: unchanged in v1._

- Agents get the same fields as today. The meaning score only changes which results come and in what order.
- A per-result `match` field ("words", "meaning", "both") could come later. It would change the OpenAPI and MCP schemas, so it's left out for now. (Planned since 16 Dec 2026 as `via` in the agent shape, [Stage 2 Phase 2.3](../ai-platform/stage-2-agents-and-public-help.md); the default answer stays unchanged.)

**D7. Downloading the model.** _Needs the owner's OK._

- What's downloaded: the model, about 120 MB, plus its tokenizer files, about 20 MB, from Hugging Face, pinned to one commit and checked against SHA-256 hashes.
- When:
  - once to my machine for Phase 0;
  - in the embedder's image build for Phase 1, never at run time.
- The source repository, commit and hashes are written into the Dockerfile.
- Prefer the publisher's own ONNX export. Otherwise use the widely used `Xenova/multilingual-e5-small` conversion, after checking that its licence matches.

**D8. The shadow period.** _Recommended: 7 days._

- The owner reviews 30–50 sampled questions side by side (the "Meaning check" panel, Part 5) before switching on. (Since 16 Dec 2026 the panel is the AI console's meaning check tab, and each surface also needs its shadow-week report, [Stage 1 Phase 1.8](../ai-platform/stage-1-meaning-search.md).)

**D9. Page passages.** _Open; recommended: build the word-only version first, on its own (Phase P), and add meaning with Phase 5._

- It needs no model, no new service and no new database. It cuts the pages' own Markdown copies at their headings and matches the sections by words.
- It covers the prose pages only (Part 6). The prose pages' section headings get anchors, so a link lands on the section.
- It can go ahead on its own when the owner says so, while the rest of the plan stays on hold.

**Locked:**

- Google Cloud Talent stays exactly as it is: fed, never read (owner, 9 Dec 2026; `docs/job-discovery/PLAN.md` D2).
- This plan doesn't touch the job discovery plan. That plan's job-title map makes no model calls by its D3.

## 3. What exists today (checked in the code on 12 Dec 2026; fixed pages and help answers on 16 Dec)

**The agent search, backend** (`backend/src/services/agent-search/`):

- `index.ts` asks `searchPublicJobs` with these settings:
  - `agentSearch: true`;
  - `surface: 'rssFeeds'`;
  - `indexableOnly: true`;
  - `correct: true`;
  - `nameCompanies: true`;
  - the place split off the question.
- If the place finds nothing, it asks again without it.
- It also covers:
  - companies, through `searchPublicCompanies`, top 5;
  - role and place pages, through `jobPageLandings`, using the words;
  - the sitemap's other pages and plans (`site-pages.ts`);
  - community posts.
- The whole answer is cached in Redis for 120 s (key `cache:agent-search:v2:…`).
- Each hit carries `engine`, its place in its source's own order (0–1, `text.ts engineScores`).
- `query.ts` splits off a trailing place in English only ("in", "near", "at", "around"). `AGENT_LIMIT_MAX` is 50.

**The agent search, website** (`frontend/src/lib/agent/search/`):

- `rank.ts`: `relevance = 0.55 × word coverage + 0.45 × engine`, and nothing under `THRESHOLD` 0.3 is shown.
  - A result that shares no words with the question scores at most `0.45 × engine`, so most such results fall below 0.3. **The meaning score has to enter this formula** (Part 4).
- `results.ts`:
  - `KIND_CAP` limits each kind;
  - help answers come from `searchFaqsScored` (Fuse.js);
  - fixed pages come from `AGENT_PAGES`, matched by title and keywords.

**Fixed pages and help answers** (the website, for Part 6):

- **32 fixed pages** are in `AGENT_PAGES` (`lib/agent/search/pages.ts`), each with a title, keywords and a one-line description written by hand.
  - `pageResults` (`results.ts`) scores a page on its title and keywords, with the description as weaker text.
  - The page's body is never read, and the snippet an agent gets is the description.
- **18 of them are prose:**
  - the policy pages: privacy, terms, refund policy, cookie policy, disclaimer;
  - accessibility, security, sustainability;
  - About, community guidelines, contact, the legal index;
  - the bot page, the employer feeds page and the four developer pages.
- **The other 14** are the home page, lists (jobs, companies, vendors, community, site map), forms (two quote pages, hiring enquiry, writing a review), the three pricing pages and the help page, whose answers are the help answers below.
- **How they're built:**
  - Six build their text from a `sections` list in the page file: privacy, terms, refund policy, cookie policy, disclaimer, accessibility.
  - The others write their headings in the page or get them from components.
  - No section heading has an `id`, so no link can point at a section today.
- **Every page already has a Markdown copy for agents:**
  - made by `lib/agent/markdown-page.ts`;
  - `html/to-markdown.ts` keeps the page's own headings as `#`, `##` and `###`;
  - each website pod keeps the copies in memory (`markdown-store.ts`).
- **Help answers:**
  - 83 in English, translated into Hindi, Bengali, Marathi, Tamil and Telugu; the agent search uses the English ones.
  - They're matched by Fuse.js (question 0.5, keywords 0.3, answer 0.2), and the answer's words count at half weight in `rank.ts`.
  - Each answer is already a passage, so they're in better shape than the pages.

**The job search** (`backend/src/services/search.service.ts`, `searchJobs`):

- It builds `filter`, `mustNot` and sometimes a `post_filter`.
- External jobs are scaled by `rankWeight` in a `function_score`.
- An optional cap limits external jobs in the first ten (`capExternalShare`).
- A company named in the words comes first.
- A search that finds nothing is retried (`retryEmptySearch`).
- Answers are cached in Redis under the jobs tag's version.

**Index lifecycle** (`search-index-lifecycle.ts`):

- Indexes sit behind aliases. The live index's name carries a fingerprint of its settings and mappings.
- When the layout changes, a deploy rebuilds that index in the background from the database, 500 rows per batch, then switches the alias. Search keeps answering from the old index until the switch.

**Live sync:**

- Postgres triggers write notes to `SearchSyncQueue` (`search_sync_note(kind, ids)`, migration `20261012180000_search_sync_queue`).
- A poller applies the notes every 2 s on the worker leader (`jobs/search-sync.poller.ts`, started in `jobs/worker-leader.ts`).
- It's the only writer to the live indexes.
- Every write is a whole-document `index` operation; there are no partial updates on these indexes.

**OpenSearch:**

- 2.18.0, the official image, which ships the k-NN and neural-search plugins.
- 2 nodes, each with a 1 GB heap, limits of 3 GiB and 1.5 CPU, and about 1.8 GB in use.
- App indexes have 1 shard and 1 replica (`auto_expand_replicas: '0-1'`), so each node holds a full copy.

**Postgres:** 16, the official Alpine image, no pgvector. This plan doesn't need it.

**Feature flags:** Firebase Remote Config with code defaults (`config/feature-flags.ts`: `getFlag`, 60 s cache). _Superseded 16 Dec 2026 for this plan's switches:_ AI switches live in SystemConfig `ai.switches` (`intelligence/switches/flags.ts`), not here (D5).

**Deploy:**

- `cd.yml` builds the backend and frontend images only when their paths change (`dorny/paths-filter`), pushes them to GHCR, and rewrites the image tags in `update-manifests` with `sed`.
- Argo CD syncs these folders:
  - `infra/k8s/apps`, recursively, so a new folder is picked up;
  - `infra/k8s/security`, the network policies, which deny all traffic in and out by default;
  - `infra/k8s/monitoring`, with the ServiceMonitors and alert rules.
- Migrations are applied by CD, never by hand.

**Backend image:** `node:24-bookworm-slim` (glibc, which ONNX Runtime needs).

**Scale:**

- About 40,000 open jobs in the jobs index (40,340 on 7 Dec; the sitemap listed 40,095 on 10 Dec).
- Re-count the jobs and directory companies before building.
- The server has 8 cores and 32 GB.

## 4. How it fits together

```
When a job is saved
  JobPost change ─► trigger ─► SearchSyncQueue ─► poller (worker leader)
                                                    │ vector up to date for this text?
                                                    ├─ yes ─► document + vector ─────────────► OpenSearch
                                                    └─ no  ─► document without vector ───────► OpenSearch
                                                              └─► search-embed queue ─► embedder (passage lane)
                                                                   └─► SearchVector row ─► trigger ─► poller
                                                                        ─► document + vector ─► OpenSearch

When an agent asks
  question ─► website /.well-known/search ─► backend /public/agent-search
     ├─► embedder (question lane, ≤300 ms) ─► the question's vector
     ├─► OpenSearch: word search (today's) ────┐
     └─► OpenSearch: meaning search (k-NN) ────┴─► merge (RRF) ─► website ranking ─► answer

After a deploy (Part 6)
  first agent search ─► one website pod renders each prose page's Markdown copy, one at a time
                      ─► cut at its headings into sections ─► Redis, under the deploy stamp

When an agent asks (Part 6)
  website ranking also scores each prose page's sections ─► the best section's text + a link to it
```

Against Cloudflare's AI Search:

| Cloudflare                                  | Ours                                                                          |
| ------------------------------------------- | ----------------------------------------------------------------------------- |
| Crawler and stored page copies (R2)         | Not needed: we index straight from our own database, the moment a job changes |
| Workers AI (their model)                    | The `embedder` pod                                                            |
| Vectorize (their vector database)           | A field in our OpenSearch indexes, plus a plain copy in Postgres              |
| AI Gateway (logs of model calls)            | Not needed: no outside calls. The AI agents dashboard records the traffic.    |
| "AI search" mode (an LLM writes the answer) | Not built: the agent asking is already the LLM                                |

## 5. Part 1: the model service (`embedder`)

**Goal.** Turn texts into vectors on our own server, fast enough for a question and steady enough for a backfill, with the CPU it may use capped.

**How.**

- **A small package at the repo root, `embedder/`,** with its own `package.json` and lockfile.
  - ONNX Runtime (`onnxruntime-node`) and `@huggingface/transformers` handle the tokenizer, pooling and normalisation.
  - Keeping it out of `backend/` keeps those packages and the model out of the backend image, which the backend pods (they also run the worker leader) and the ingest worker both pull.
- **Image:** `infra/docker/embedder.Dockerfile`.
  - Base: `node:24-bookworm-slim`.
  - The model files come in with `ADD --checksum=sha256:…` (D7), together with the model's licence file.
  - Runs as non-root with a read-only filesystem.
  - Needs no network at run time.
- **API** (cluster-only; the network policy is the gate, as for OpenSearch):
  - `POST /v1/embed` with `{ lane: 'query' | 'passage', texts: string[] }` returns `{ model, dims, vectors }`.
    - The server adds e5's `query: ` / `passage: ` prefixes.
    - Questions are cut at 64 tokens and passages at 256.
    - At most 64 texts of 2,000 characters each per call; more is refused with a 400.
  - `GET /healthz` (the process is up) and `GET /readyz` (the model is loaded and its self-test passed).
  - `GET /metrics`.
  - It never logs a text.
- **Two lanes, so a question never waits behind a backfill:**
  - The question lane and the passage lane run side by side, and passage batches hold at most 8 texts.
  - A test proves that a question answers promptly while a batch is running.
  - If the runtime can't run two calls at once on one session, the passage lane gets its own worker thread with its own copy of the model, about 120 MB more.
- **Self-test at start:**
  - It times 200 sample texts kept in the package: synthetic job ads in English, Hindi and Hinglish.
  - It logs the median and 95th percentile time and the memory used, and exports them as metrics.
  - **This is how we measure it on the VPS** (Gate B), with no manual steps.
- **Model identity:** every answer names the model, for example `e5-small-q8@<commit>`. The backend stores and uses only vectors whose model matches its `MEANING_MODEL`, so vectors of two models never mix. _Superseded 16 Dec 2026:_ one code list, `MEANING_FIELDS: [{ field, model, dims }]`, builds the index fields, and the setting `ai.meaning.serving` picks the serving field per surface; vectors still never mix ([Stage 1 Phase 1.3](../ai-platform/stage-1-meaning-search.md)).
- **Kubernetes:**
  - `infra/k8s/apps/embedder/` holds a Deployment (1 replica) and a ClusterIP Service on port 8080.
  - Requests: CPU 100m, memory 512 MiB. Limits: CPU 1, memory 1 GiB.
  - Readiness on `/readyz`.
- **Network policy:** `infra/k8s/security/network-policies/embedder-policy.yaml` lets traffic in from the backend pods and the monitoring namespace, and allows no egress. `backend-policy.yaml` gets an egress rule to the embedder on port 8080.
- **CD and CI:**
  - `cd.yml`:
    - an `embedder` paths filter (`embedder/**`, `infra/docker/embedder.Dockerfile`);
    - a `build-embedder` job;
    - a `sed` line in `update-manifests` for `infra/k8s/apps/embedder/deployment.yaml`;
    - it's only rebuilt and re-tagged when its own files change.
  - `ci.yml` gets an `embedder` job (lint, type check, tests).
- **Local development:** an `embedder` service in `infra/docker/docker-compose.yml`, and `EMBEDDER_URL` in `infra/docker/.env`. Without it, the backend answers with words only.

**How we'll know it works:** Gate B (section 11).

**Size:** large (a new service, image, policies, monitoring, CD and CI).

## 6. Part 2: vectors kept in Postgres

**Goal.** Work out each job's and company's vector once per text, keep it, and never recompute it for a rebuild.

**How.**

- **The `SearchVector` table** (Phase 1 migration, applied by CD):
  - columns: `kind` ('job' or 'company'), `entityId`, `model`, `textHash` (SHA-256), `vector` (`bytea`, 384 float32 = 1,536 bytes), `createdAt`, `updatedAt`;
  - key `(kind, entityId, model)`, plus an index on `model`.
- **What gets embedded** (`backend/src/services/meaning/texts.ts`). The text recipe carries a version number. Changing the recipe re-embeds everything gradually through the nightly sweep.
  - **A job:**
    - its title;
    - its role, when different;
    - its company name, left out for a confidential posting;
    - its industry, department and role category;
    - up to 15 skills;
    - the first ~120 words of the summary or description text;
    - all of it through `maskText`; its place, pay and dates are left out, since filters handle those.
  - **A company:** its name, tagline, industry and the first ~120 words of its about text, masked.
  - The hash covers the model, the recipe version and the text.
  - **Only public text is embedded:** nothing about candidates, and no contact details.
- **The `search-embed` queue** (BullMQ, on the worker leader, `jobs/search-embed.queue.ts`):
  - Each job holds `{ kind, ids }`, up to 32 ids.
  - Concurrency 1. It uses the passage lane.
  - It re-reads the rows, skips any whose hash already matches, embeds the rest and upserts their rows.
  - No fixed job ids, and failed jobs are removed (the stuck-id trap, Oct 2026).
- **The nightly `meaning-sweep`** (a scheduler job in a quiet slot, checked against the scheduler list):
  - It finds open jobs and directory companies with no vector, or a stale one, and queues them.
  - It deletes rows for anything closed or removed more than 30 days ago, so a quickly reopened job keeps its vector.
  - It exports `meaning_vectors_missing{kind}`.
  - **Its first run is the backfill:** about 1–3 hours of one core, at night (estimate).
- **The client** (`services/meaning/embedder-client.ts`):
  - Question vectors:
    - a 300 ms timeout;
    - an in-process cache of 5,000 questions for 1 hour (_superseded 16 Dec 2026:_ dropped; question vectors live only in the cache Redis, in namespaces that keep private searches apart, stored as float16 for 7 days within a 64 MB budget, [Stage 1 Phase 1.2](../ai-platform/stage-1-meaning-search.md));
    - a breaker: after 5 failures in 30 s, the meaning search is skipped for 30 s (_superseded 16 Dec 2026:_ the question vector keeps the 300 ms timeout above, and the k-NN query has its own, `ai.meaning.queryTimeoutMs` (150 ms), so it never delays the word answer. A failed k-NN query serves words only, and its breaker is per index, opening after 5 failures in 30 s, for the time set once in SystemConfig `ai.meaning` (appendix §5.3); [Stage 1 Phase 1.4](../ai-platform/stage-1-meaning-search.md) item 13).
  - Passages: a 30 s timeout. The queue retries with backoff.

**Size:** medium.

## 7. Part 3: vectors in the search indexes

**Goal.** Each job's and company's document carries its vector, so OpenSearch can search by meaning under the usual filters.

**How.**

- **Index layout** (`jobIndexBody()`, `employerIndexBody()`):
  - The setting `knn: true` on these two indexes only, not on the shared `INDEX_SETTINGS`, which would rebuild every index.
  - A `meaning` field: `knn_vector`, 384 dimensions, HNSW, Lucene engine, `cosinesimil`, `m` 16, `ef_construction` 100.
    - The Lucene engine keeps the graph inside the index files, read through the page cache, so there's no separate memory pool to size.
    - It applies filters before picking the nearest.
  - `_source.excludes: ['meaning']`, so no query ever sends 384 numbers back. This is safe because:
    - every write to these indexes is a whole document;
    - rebuilds read from the database, never from the old index;
    - a test fails if a partial `update` operation on these indexes ever appears, since it would silently drop the vector.
  - `_meta.meaning = MEANING_MODEL`, so a model change rebuilds the index on its own (the same trick as `_meta.places`). _Superseded 16 Dec 2026:_ `buildIndex` replaces `_meta` when it builds, so the index bodies are built from `MEANING_FIELDS` instead: adding or removing a field changes the layout's fingerprint, and the field is named by its model version (`meaning_v1`) ([Stage 1 Phase 1.3](../ai-platform/stage-1-meaning-search.md)).
- **The rebuild:** the fingerprint changes, so the next deploy rebuilds jobs and companies in the background and switches the aliases. There's nothing to run by hand.
- **Documents:**
  - `writeJobs`/`syncJobs` (and the employer versions) read each batch's vectors in one query.
  - `jobDocument`/`employerDocument` include the vector only when its hash matches the current text.
  - A missing or stale vector means the document is written without it (keyword search is unaffected) and the ids are queued for embedding.
- **The Phase 2 migration** adds a trigger on `SearchVector`, so a new or changed vector notes its job (`'job'`) or company (`'employer'`) through `search_sync_note`. The poller then writes the document with its vector, usually within a minute.
  - The trigger arrives only in Phase 2. During the Phase 1 backfill, documents don't carry vectors yet, and 40,000 pointless rewrites are avoided.

**How we'll know it works:** Gate C.

**Size:** medium.

## 8. Part 4: the merged agent search

**Goal.** Agents get jobs and companies that match by meaning when the words alone miss them, while exact matches keep the top places.

**How.**

1. **Mode:**
   - `off`: today's path, byte for byte.
   - `shadow`: steps 2–7 run and are recorded, but the answer uses the word lists.
   - `on`: the merged lists are served.
2. **The question's vector:** from `query.words` (the place split off) through the question lane. On a timeout, an error or an open breaker, the answer is words only, and the outcome is recorded.
3. **Jobs:**
   - `searchJobs` gains a `meaning: { vector, k }` option. Its query is `knn` on `meaning` with k = 100, and **every filter the word search uses goes inside the k-NN `filter`**, including what today goes to `post_filter`, so the filters apply before the nearest are picked. (_Superseded 16 Dec 2026:_ `k` and the word list's depth are one fixed window per search, `ai.meaning.window` (200), so every page reads the same merged list, [Stage 1 Phase 1.7](../ai-platform/stage-1-meaning-search.md).)
   - It keeps the same `rankWeight` scaling of external jobs and the same sanitising (`finishPublicSearch`).
   - It skips aggregations, highlights and the did-you-mean retry.
   - Its cache key includes the question text and the model.
   - `searchPublicJobs` passes the option through. The agent search runs both searches in parallel.
   - If the place finds nothing in either search, both are asked again without the place, as today.
4. **The merge** (`services/meaning/fuse.ts`):
   - Reciprocal rank fusion with k = 60: each job scores the sum of `1 / (60 + its place)` over the two lists.
   - A job only the meaning search found counts only if its similarity clears the floor (`FLOOR`).
   - At most half of an answer may be meaning-only, and on a tie the word match comes first.
   - The company the words name keeps its jobs first, as today, and the external-jobs cap (`capExternalShare`) applies to the merged list.
5. **Scores passed on:**
   - `engine` comes from the merged order (0–1, as today).
   - `meaning` (0–1) is the similarity stretched between `FLOOR` (0) and `STRONG` (1).
     - e5's similarities bunch between about 0.7 and 1.0 (its model card says so), so both thresholds are set from data in Phase 0 and Phase 3, never guessed.
     - OpenSearch reports this space's score as `(1 + cosine) / 2`.
6. **Companies:** the same, top 5.
7. **Role pages:** when the words found no role page, the roles in the titles of the top meaning-only jobs (`titleRolesOf`, at most 2 roles) are looked up with `jobPageLandings` in the question's place.
8. **The website** (`rank.ts`, `results.ts`):
   - `relevance = 0.55 × max(word coverage, meaning) + 0.45 × engine`.
   - Role pages found by meaning take the same `max`.
   - Older APIs without `meaning` rank exactly as today.
9. **The answer cache** key becomes `v3` and includes the mode, so a flip never serves an answer from the other mode. Since 16 Dec 2026 the `v3` key also carries `subject=guest` (the cache serves guests only), and Stage 2 adds the shape and the answer language: `cache:agent-search:v3:<shape>:<lang>:guest:<question hash>:<tag versions>` ([Stage 2 Phase 2.3](../ai-platform/stage-2-agents-and-public-help.md)).
10. **Unchanged:** community posts, the sitemap's other pages, plans, help answers and fixed pages (words only in v1; D3).

**Size:** large (the search option, the merge, the website ranking, tests).

## 9. Part 5: watching it

**The AI agents dashboard** (`/super-admin/ai-agents`, permission `analytics.agents`; built 11 Dec 2026, which this part needs committed and live first):

- **`AgentEvent` gains these columns** (new migration):
  - `meaningMode`;
  - `meaningOutcome` (used, timeout, error, breaker, off);
  - `meaningMs`;
  - `meaningAdded`, the results only meaning found;
  - `meaningRescued`, an answer that would otherwise have been empty.
  - _Superseded 16 Dec 2026:_ migration M12 (release R3) adds the `AgentEvent` columns with the names in [appendix §1.7](../ai-platform/appendix-implementation.md), and the outcome takes [Stage 1 Phase 1.8](../ai-platform/stage-1-meaning-search.md)'s values (used, off, timeout, error, breaker, busy, budget, scope, index), so the agent search's path and M12 add one set of columns, not two.
- The backend answer carries this as a small `meaning` block, and the website records it with the event.
- **Search tab:**
  - the share of answers that meaning added to;
  - the answers it saved from being empty;
  - the time to vectorise a question (median and 95th percentile);
  - outcomes over time;
  - a table view, as every chart has.
- **Events:** a "Meaning" column and filter.
- **The "Meaning check" panel:**
  - Staff type one question, or paste up to 50, and see the word-only list beside the merged list, with scores.
  - CSV export.
  - Not counted as agent traffic and not cached.
  - Route: `GET /super-admin/ai-agents/meaning-check` with the same guards as the dashboard's other routes. _Superseded 16 Dec 2026:_ built as the AI console's meaning check tab (`POST /api/v1/super-admin/ai/meaning-check`; `ai.view` to read, `ai.evals.run` to run; [Stage 1 Phase 1.8](../ai-platform/stage-1-meaning-search.md)); the AI agents dashboard links to it. The dashboard's `analytics.agents` permission never runs meaning checks.
  - **This is how the owner reviews the shadow week** (D8).

**Metrics:**

- **Embedder:**
  - requests by lane and status;
  - time per request by lane;
  - texts and tokens;
  - self-test timings;
  - memory.
- **Backend:**
  - `agent_search_meaning_total{mode,outcome}`;
  - question-vector time;
  - `meaning_vectors_missing{kind}`;
  - the embed queue's waiting count.
- **Scraping:** a ServiceMonitor in `infra/k8s/monitoring/servicemonitors/`.

**Alerts** (`alerting-rules/app-alerts.yaml`, all warnings, since answers fall back to words):

- `EmbedderDown`: no ready pod for 10 min;
- `MeaningSlow`: question p95 over 250 ms for 15 min;
- `MeaningBacklog`: more than 5% of open jobs without a current vector for 6 h.

**Size:** medium.

## 10. Part 6: passages from our own pages

**Goal.** A question that a page answers somewhere in its text, such as "can I get my money back after 3 days?", finds the section that answers it. The agent gets that section's text and a link to it, not the page's one-line summary.

**Which pages.**

- The 18 prose pages (section 3). A `passages: true` flag on their `AGENT_PAGES` entries marks them, so a new prose page joins with one line.
- The home page, lists, forms, pricing pages and the help page stay as they are:
  - plans already come from the API;
  - lists are the job search's work;
  - the help page's answers are the help answers.

**How, by words first (no model).**

- **Source: the pages' own Markdown copies,** made by the same render that answers `.md` addresses.
  - One converter for both, no crawl, and the robots rules already apply.
  - No page keeps a second copy of its text, so a passage can't drift from its page.
- **Sections** (`lib/agent/search/passages.ts`):
  - each copy is cut at its `##` and `###` headings;
  - a section under about 40 words joins the next one;
  - a section over about 300 words is cut at a paragraph break;
  - each section keeps its page, its heading and its anchor.
- **Built once per deploy, in the background:**
  - The first agent search after a deploy starts the build on one website pod (a Redis lock). It renders one page at a time, well within the request guard's limits for the site's own renders.
  - Until it finishes, pages are matched as today. An agent's answer never waits for it.
  - The sections go to Redis under the deploy stamp (`NEXT_PUBLIC_SITE_LAST_MODIFIED`) for 24 hours, so the other pods read them instead of rendering, and no number from a page is more than a day old.
  - A page whose render fails is matched as today, and the failure is logged.
- **Matching** (`results.ts`, with `rank.ts` as it is):
  - A section scores as a help answer does today. The question's words in the page title and the section heading count fully, and words in the section's text count half. How much of the heading the question names counts too.
  - A page's result is its best section when that beats the page's own title-and-keywords score. Otherwise the page shows as it does today.
  - One result per page; the page cap (`KIND_CAP`, 3) is unchanged.
- **The answer** (the same fields as today, D6):
  - title: the page and the section, for example "Refund Policy: Refund window — 2 days from purchase";
  - snippet: the section's text, up to 600 characters as for help answers, cut around the question's first matched word;
  - link: the page with the section's anchor, for example `/refund-policy#refund-window-2-days-from-purchase`.
- **Anchors:**
  - One shared helper (`lib/heading-id.ts`) makes an `id` from a heading's text.
  - The prose pages' section headings use it, and the splitter uses the same helper on the same text, so a link always matches its page.
  - The six pages with a `sections` list need one change each, in their `sections.map`. The other prose pages' section headings switch to the helper.
  - A test reads each prose page's HTML and checks that every section anchor exists.
- **Help answers** stay as they are here: each one is already a passage.
- **Switch:** `AGENT_PASSAGES=off` on the website turns it off, as `AGENT_TRAFFIC=off` does for the traffic recording. Answers are then exactly today's. _Superseded 16 Dec 2026:_ the switch is `agentPassages` in SystemConfig `ai.switches`, set in the AI console and audited; the website learns it from the agent search's API answer (`passagesOn`, as it learns `communityOn`), so no environment variable is involved ([Stage 2 Phase 2.1](../ai-platform/stage-2-agents-and-public-help.md)).

**Meaning, later (Phase 5, once the meaning search exists).** _Superseded 16 Dec 2026:_ passages and help answers are found by meaning in the backend's `passages` index, which the website fills after each deploy through the cluster-only `POST /api/v1/internal/passages`, under the switch `agentMeaning` ([Stage 2 Phase 2.2](../ai-platform/stage-2-agents-and-public-help.md)). The website keeps no vectors and gets no egress rule to the embedder. The three bullets below are the first design, kept for reference.

- Each section and each English help answer is embedded once per deploy through the passage lane. The vectors are kept with the sections in Redis: a few hundred texts, under 1 MB.
- The website asks the embedder for the question's vector in parallel with the API call, so no time is added. `frontend-policy.yaml` gets an egress rule to the embedder.
- A section or help answer then scores `max(word coverage, meaning)`, as jobs do in Part 4. A Hindi question can then find the English section or answer, since the model puts them close together.

**How we'll know it works.**

- A labelled set of about 40 questions, each answered by one known section: refunds, cancelling, deleting an account, cookies, accessibility, API keys, webhooks, bots, data sharing.
- About 20 job searches that must not bring up a page.
- Before and after: how often the right section is in an answer's top 3, and that none of the 20 job searches gains a page result.

**Size:**

- Medium for the word-only version: the splitter and store, the ranking change, heading anchors on 18 pages, tests.
- Small for meaning on top, once the meaning search exists.

## 11. Phases, gates and rollback

Each phase ships as one commit after the owner's OK.

**Phase P: page passages by words (Part 6).** Size: medium. This phase is independent of Phases 0–4: it needs no model, so it can go ahead on its own (D9).

- **The passage set comes first:** about 40 questions answered by known sections, and about 20 job searches that must not bring up a page. It's run against today's answers before anything changes.
- **Gate P:**
  - the right section is in the top 3 for clearly more of the 40 questions than today;
  - none of the 20 job searches gains a page result;
  - the first build after a deploy finishes in about a minute, one page at a time, with the website pods' memory staying at its usual level;
  - every section anchor exists on its page.
- **Rollback:** `AGENT_PASSAGES=off` (_superseded 16 Dec 2026:_ `agentPassages` off in the AI console, Part 6).

**Phase 0: settle and measure locally.** Size: small.

- The owner settles D1–D8.
- With D7's OK, I download the model to my machine and check it on about 2,000 public job texts read from our public jobs API (read-only, a few dozen requests):
  - memory, and time per question and per job (a sanity check only; the VPS numbers come in Phase 1);
  - Hindi↔English and Hinglish pairs;
  - unrelated pairs, which give first guesses for `FLOOR` and `STRONG`.
- **A labelled question set:**
  - 150 questions: 60 English, 40 Hinglish, 30 Hindi, and 20 that meaning must not change (exact titles, company names).
  - Kept in the repo for the Meaning check panel.
  - The owner checks a sample of the labels.
- **Gate A:**
  - the local numbers are within about 2× of the estimates in section 12;
  - Hindi and English versions of 20 questions land near each other;
  - D1–D8 are settled.

**Phase 1: the model service and the vector table, dark.** Size: large. Parts 1 and 2: the embedder, the image, policies, monitoring, CD/CI, `SearchVector` (no trigger), the queue, the sweep, the client, and the flag defaulting to `off`. Nothing visible changes. (Wherever this section says "the flag", read `meaningSearch.agent_search` in the AI console since 16 Dec 2026; D5.)

- **Gate B:**
  - the VPS self-test numbers are within about 2× of the estimates;
  - the first night's backfill finishes with under 1% failures;
  - CPU steal stays at its usual level throughout (Hostinger's automatic CPU cap);
  - the embedder uses under 600 MB of memory.
- **Rollback:** revert the embedder manifests. Nothing calls it yet. The table can stay, or be dropped later.

**Phase 2: vectors in the indexes.** Size: medium. Part 3: the `knn` setting and field, documents with vectors, the `SearchVector` trigger. The deploy rebuilds jobs and companies in the background. Still nothing visible.

- **Gate C:**
  - both indexes are switched with their usual document counts;
  - at least 99% of open jobs carry a current vector;
  - each OpenSearch node gains no more than about 150 MB;
  - no search errors during the switch.
- **Rollback:** revert the index layout, and the next deploy rebuilds without the field while search keeps answering.

**Phase 3: the merged search, in shadow.** Size: large. Parts 4 and 5, with the flag set to `shadow` for 7 days.

- **Gate D:**
  - meaning would rescue a clear share of empty answers;
  - in the owner's side-by-side review of 30–50 questions, no more wrong results appear in the top 5;
  - the 95th percentile time added per answer is under 100 ms;
  - the embedder answers at least 99.5% of questions in time.
- **Rollback:** the flag to `off`.

**Phase 4: on.** Size: small.

- The owner sets the flag to `on`.
- Watch the dashboard and alerts for a week.
- Update the wording in the agent docs per D4, plus the walkthrough (the agent search section, the resource tables, the new queue and scheduler job).
- **Rollback:** the flag to `off`. Answers are back to today's within a minute.

**Phase 5: later, each with its own go-ahead.**

- **Help answers and page passages by meaning:** Part 6, "Meaning, later". It needs Phase P and the embedder. (_Superseded 16 Dec 2026:_ built as the backend's `passages` index under `agentMeaning`, [Stage 2 Phase 2.2](../ai-platform/stage-2-agents-and-public-help.md).)
- **Community posts.**
- **Hindi place names in questions** ("दिल्ली में …"): `query.ts` reads English place words only today.
- **The website's own job search box:** every visitor, its own thresholds.
- **A bigger model** (EmbeddingGemma-300m) as a background swap:
  - the new model's rows are filled first;
  - then `MEANING_MODEL` changes, and that rebuilds the indexes;
  - then the old rows are pruned.
  - _Superseded 16 Dec 2026:_ the swap follows Stage 1 Phase 1.3's five-step runbook: a field added to `MEANING_FIELDS`, filled, compared in shadow, flipped per surface with `ai.meaning.serving` (refused before 99% filled and warm), then the old field removed with its rows and cached question vectors. EmbeddingGemma is measured from the start (AI-D5).

## 12. Resources and cost

These are estimates from the model's size. Gates A and B measure them.

| Piece                                    | CPU                                                                         | Memory                                                                                                                                                                                   | Disk                                             |
| ---------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `embedder` pod                           | Limit 1 core of 8. A question takes 10–30 ms of one core, a job 0.1–0.25 s. | 300–450 MB in use, up to ~600 MB if each lane needs its own copy. Reserve 512 MiB, limit 1 GiB.                                                                                          | Image about 150 MB larger than a bare Node image |
| First fill (~40,000 jobs plus companies) | 1–3 hours of one core, once, at night                                       | —                                                                                                                                                                                        | —                                                |
| Each day after                           | Only texts that changed: a few thousand, about 5–15 minutes of one core     | —                                                                                                                                                                                        | —                                                |
| Postgres `SearchVector`                  | Negligible                                                                  | Negligible                                                                                                                                                                               | ~1.6 KB per job or company: 80–100 MB at 50,000  |
| OpenSearch                               | A k-NN search takes a few ms; graphs are built during rebuilds              | +100–150 MB per node at 50,000 vectors; about 400 MB per node at 200,000 jobs (nodes use ~1.8 of 3 GiB today)                                                                            | About the same per copy                          |
| Backend                                  | One more call per question; cached questions skip it                        | ~10 MB for the question cache (_superseded 16 Dec 2026:_ the question cache lives in the cache Redis, within a 64 MB budget, Stage 1 Phase 1.2)                                          | —                                                |
| Page passages (Part 6)                   | 18 page renders once per deploy, one at a time, in the background           | A few hundred sections in Redis and per pod, under 1 MB; with meaning, under 1 MB more (_superseded 16 Dec 2026:_ the vectors live in the backend's `passages` index, Stage 2 Phase 2.2) | —                                                |
| Money                                    | None per question                                                           |                                                                                                                                                                                          |                                                  |

The added time per answer is the question's vector (10–30 ms) plus the meaning search, which runs alongside the word search. The target is under 100 ms at the 95th percentile.

## 13. Risks

| Risk                                                               | How it's handled                                                                                                                               |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Wrong meaning matches ("driver" finding "device driver developer") | The floor, the half-answer cap, words first on ties, the must-not-change questions in the set, and the shadow week                             |
| e5's similarities bunch between 0.7 and 1.0                        | Thresholds set from labelled data, never guessed                                                                                               |
| CPU and Hostinger's automatic cap                                  | The pod is limited to 1 core, the backfill runs at night, the two lanes keep questions moving, and steal is watched during the backfill        |
| OpenSearch memory                                                  | The Lucene engine (no separate native pool), ~100–150 MB per node, checked at Gate C                                                           |
| OpenSearch restarts (a known weakness)                             | The meaning search fails the way the word search does; nothing new                                                                             |
| A partial index update dropping vectors                            | None exist today; a test fails if one appears                                                                                                  |
| Stale vectors after an edit                                        | Hash check; the vector is dropped until the new one is ready                                                                                   |
| Model supply chain                                                 | Pinned commit and SHA-256, no network at run time, licence file in the image                                                                   |
| Privacy                                                            | Only public, masked job and company text is embedded. Questions never leave the server, the embedder logs no text, and no API returns vectors. |
| Rebuild cost                                                       | Vectors come from Postgres, never from the model, during a rebuild                                                                             |
| Queue stuck on a fixed job id                                      | No fixed ids; dedupe by hash; failed jobs removed                                                                                              |
| Answer cache serving the other mode                                | The cache key carries the mode (`v3`), and since 16 Dec 2026 the subject (guests only), the shape and the language (Stage 2 Phase 2.3)         |
| A passage quoting old text                                         | Pages change only with a deploy; sections are rebuilt for each deploy and kept at most 24 hours                                                |
| Policy text coming up for job searches                             | The 20 must-not-match job searches, `rank.ts`'s job-word stopwords and threshold, one result per page and the page cap                         |
| The passage build loading a website pod                            | One pod builds (a Redis lock), one page at a time, in the background, never inside an answer, through the same render as `.md` answers         |
| A section link that goes nowhere                                   | One shared helper makes the anchor on both sides, and a test checks that each anchor exists on its page                                        |

## 14. Tests

**Embedder:**

- prefixes, pooling and normalisation;
- golden vectors: 5 fixed texts must match stored vectors (cosine over 0.999), which catches a model or runtime change;
- a question answers promptly while a passage batch runs;
- input limits;
- ready only after the self-test.

**Backend:**

- **Text recipes:** masking, confidential companies, truncation, the recipe version in the hash.
- **Vectors and the client:**
  - the vector byte format;
  - the client's timeout, breaker and cache;
  - the merge (order, floor, half cap, ties, the named company, the external cap).
- **`searchJobs` with `meaning`:**
  - every filter inside the k-NN filter, including the `post_filter` clauses;
  - `rankWeight` kept;
  - no aggregations.
- **The agent search:**
  - `off` is byte-identical to today;
  - `shadow` serves today's lists plus the `meaning` block;
  - `on` serves the merge;
  - embedder down means words only, with the outcome recorded.
- **Index layout:**
  - index bodies: `knn` on jobs and companies only, the field, the `_source` exclusion, a changed fingerprint;
  - no partial updates on these indexes (a repo check).
- **Sync and vectors:**
  - sync: the vector is written only when its hash matches, and missing ones are queued;
  - the queue: no fixed ids, hash skip;
  - the sweep: missing and stale vectors found, old rows pruned;
  - the trigger SQL notes the right kind.
- **Flag and dashboard:**
  - the flag defaults to `off` (_superseded 16 Dec 2026:_ `meaningSearch.agent_search` in SystemConfig `ai.switches` defaults to `off`, and a flip is audited);
  - `agent-traffic` ingest and report handle the new fields;
  - the Meaning check route: permission, not tracked (_superseded 16 Dec 2026:_ the AI console's meaning check, `ai.view` to read and `ai.evals.run` to run, staff test subjects only).

**Website:**

- **Ranking and results:**
  - rank: a meaning-only job shows only above the floor, and a word match still wins a tie;
  - results from an older API without `meaning` behave as today.
- **Recording:** the handler records the `meaning` block.
- **Dashboard:** the new cards and table views; `backend-limits.test.ts` unchanged.

**Website, page passages (Part 6):**

- splitting: headings, short sections joined, long ones cut at a paragraph, anchors from `headingId`;
- every prose page's section anchors exist in its HTML;
- matching: the section holding the answer beats the page's other sections, there's one result per page, and a page with no sections shows as today;
- the build: one pod at a time (the lock), one page at a time; a failed render leaves that page as today, and an answer never waits;
- the 20 job searches gain no page result;
- `AGENT_PASSAGES=off` gives exactly today's answers (_superseded 16 Dec 2026:_ `agentPassages` off).

**Infrastructure:**

- YAML and Prettier checks on the manifests;
- promtool on the alert rules;
- `humans-txt.test.ts`: update `lib/humans-txt.ts` if the new queue, dependency or workflow job trips it.

## 15. Files (checklist)

**New:**

- **The embedder package:** `embedder/`, with its package files, source, samples and tests.
- **Docker and Kubernetes:**
  - `infra/docker/embedder.Dockerfile`;
  - `infra/k8s/apps/embedder/deployment.yaml` and `service.yaml`;
  - `infra/k8s/security/network-policies/embedder-policy.yaml`;
  - `infra/k8s/monitoring/servicemonitors/embedder-monitor.yaml`.
- **Backend:**
  - `backend/src/services/meaning/` (model id, texts, vectors, client, merge, mode);
  - `backend/src/jobs/search-embed.queue.ts`;
  - the sweep (registered in `jobs/index.ts`, with a case in `scheduler.worker.ts`);
  - migrations: `SearchVector` (Phase 1), its trigger (Phase 2), the `AgentEvent` meaning columns (Phase 3);
  - the Meaning check route and controller (_superseded 16 Dec 2026:_ the AI console's meaning check tab and `POST /api/v1/super-admin/ai/meaning-check`, Stage 1 Phase 1.8).
- **The labelled question set**, under `backend/scripts/data/`.
- **Website (Part 6):**
  - `lib/agent/search/passages.ts` and its tests;
  - `lib/heading-id.ts`;
  - the passage question set, beside the other agent search tests.

**Changed:**

- **Workflows:** `.github/workflows/cd.yml` and `ci.yml`.
- **Infrastructure:**
  - `backend-policy.yaml`;
  - `alerting-rules/app-alerts.yaml`;
  - `infra/k8s/apps/backend/configmap.yaml` (`EMBEDDER_URL`);
  - `infra/docker/docker-compose.yml`;
  - `infra/docker/.env`.
- **Backend:**
  - `config/feature-flags.ts` (_superseded 16 Dec 2026:_ `intelligence/switches/flags.ts`, which reads SystemConfig `ai.switches`; `config/feature-flags.ts` doesn't change);
  - `prisma/schema.prisma`;
  - `services/search.service.ts` (index bodies, documents, writes, `searchJobs` option, the company search);
  - `public-jobs.service.ts` and `public-companies.service.ts`;
  - `services/agent-search/index.ts`;
  - `agent-traffic/*`.
- **Website:**
  - `lib/agent/search/rank.ts`, `results.ts` and `handler.ts`;
  - `lib/agent/traffic.ts`;
  - the AI agents dashboard components, types and service;
  - the agent docs' wording in Phase 4 (`/developers/agents`, `lib/llms/build.ts`, `lib/agent/search/openapi.ts`);
  - `lib/humans-txt.ts` if needed;
  - for Part 6: `lib/agent/search/pages.ts` (the `passages` flag), `results.ts` (`pageResults`), and the section headings of the 18 prose pages (anchors).
- **Docs:** `hire_adda_walkthrough.md` (the agent search section, the resource tables, the queue and scheduler lists).

**Shared lists checked:**

- **Not affected:**
  - staff views of personal data (`audit/reads.ts`): nothing personal is shown;
  - visitor page types: no new public page;
  - export alerts: the Meaning check export is staff-typed questions, not records;
  - Needs Attention: alerts go through Prometheus instead.
- **Affected:** the scheduler and queue lists.

## 16. Not in this plan

- A crawler, copies of pages, or a crawl schedule. We index from our own data as it changes.
- pgvector, or any separate vector database (D2).
- Any outside model or embedding API.
- Answers written by an LLM.
- Candidates' data of any kind.
- Passages from jobs', companies' or community posts' text: the job, company and feed searches already read that text.
- Changes to the website's own search box, help search or recommendations (Phase 5 or other plans).
- Changes to Google Cloud Talent or to the job discovery plan.
