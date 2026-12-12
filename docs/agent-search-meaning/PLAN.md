# Agent search: matching by meaning

12 Dec 2026 · **Planned, not built.** Build only when the owner says go. · Settle first: section 2 (D1–D8)

Written after the owner's questions of 11 Dec 2026 about Cloudflare's AI Search (crawler, vector database, indexing): which model to run, its size and cost, and where the vectors would live.

## 1. The plan in short

Today the agent search (`/.well-known/search` and the MCP `search` tool) finds results by their words. A question worded differently from a job, such as "someone to look after my shop accounts", misses "Accountant – Retail" because no word is shared. This plan adds matching by meaning, the way Cloudflare's AI Search does it, but built on our own data and our own server:

1. **A small language model we run ourselves** (`multilingual-e5-small`, about 120 MB) turns a text into 384 numbers, called a vector. Texts that mean the same thing get similar vectors, whether they're in English, Hindi or Hinglish. The model only makes vectors. It never searches.
2. **Every open job and every listed company gets a vector,** worked out when its text changes. A copy is kept in Postgres, so rebuilding a search index never runs the model again.
3. **OpenSearch stores the vectors in the documents it already searches** and finds the nearest ones (k-NN), under the same filters as today's search.
4. **Each agent question runs two searches,** one by words and one by meaning, and merges the two lists the way Cloudflare does (reciprocal rank fusion). A result that names what was asked still comes first.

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
  - help answers and our own pages;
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

**D6. The answer format.** _Recommended: unchanged in v1._

- Agents get the same fields as today. The meaning score only changes which results come and in what order.
- A per-result `match` field ("words", "meaning", "both") could come later. It would change the OpenAPI and MCP schemas, so it's left out for now.

**D7. Downloading the model.** _Needs the owner's OK._

- What's downloaded: the model, about 120 MB, plus its tokenizer files, about 20 MB, from Hugging Face, pinned to one commit and checked against SHA-256 hashes.
- When:
  - once to my machine for Phase 0;
  - in the embedder's image build for Phase 1, never at run time.
- The source repository, commit and hashes are written into the Dockerfile.
- Prefer the publisher's own ONNX export. Otherwise use the widely used `Xenova/multilingual-e5-small` conversion, after checking that its licence matches.

**D8. The shadow period.** _Recommended: 7 days._

- The owner reviews 30–50 sampled questions side by side (the "Meaning check" panel, Part 5) before switching on.

**Locked:**

- Google Cloud Talent stays exactly as it is: fed, never read (owner, 9 Dec 2026; `docs/job-discovery/PLAN.md` D2).
- This plan doesn't touch the job discovery plan. That plan's job-title map makes no model calls by its D3.

## 3. What exists today (checked in the code on 12 Dec 2026)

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

**Feature flags:** Firebase Remote Config with code defaults (`config/feature-flags.ts`: `getFlag`, 60 s cache).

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
- **Model identity:** every answer names the model, for example `e5-small-q8@<commit>`. The backend stores and uses only vectors whose model matches its `MEANING_MODEL`, so vectors of two models never mix.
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

**How we'll know it works:** Gate B (section 10).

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
    - an in-process cache of 5,000 questions for 1 hour;
    - a breaker: after 5 failures in 30 s, the meaning search is skipped for 30 s.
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
  - `_meta.meaning = MEANING_MODEL`, so a model change rebuilds the index on its own (the same trick as `_meta.places`).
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
   - `searchJobs` gains a `meaning: { vector, k }` option. Its query is `knn` on `meaning` with k = 100, and **every filter the word search uses goes inside the k-NN `filter`**, including what today goes to `post_filter`, so the filters apply before the nearest are picked.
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
9. **The answer cache** key becomes `v3` and includes the mode, so a flip never serves an answer from the other mode.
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
  - Route: `GET /super-admin/ai-agents/meaning-check` with the same guards as the dashboard's other routes.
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

## 10. Phases, gates and rollback

Each phase ships as one commit after the owner's OK.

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
  - the local numbers are within about 2× of the estimates in section 11;
  - Hindi and English versions of 20 questions land near each other;
  - D1–D8 are settled.

**Phase 1: the model service and the vector table, dark.** Size: large. Parts 1 and 2: the embedder, the image, policies, monitoring, CD/CI, `SearchVector` (no trigger), the queue, the sweep, the client, and the flag defaulting to `off`. Nothing visible changes.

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

- **Help answers and our own pages by meaning (website side):**
  - Their few hundred texts are embedded once and kept in Redis by text hash.
  - The website asks the embedder for the question's vector in parallel with the API call, so no time is added.
  - `frontend-policy.yaml` gets an egress rule.
- **Community posts.**
- **Hindi place names in questions** ("दिल्ली में …"): `query.ts` reads English place words only today.
- **The website's own job search box:** every visitor, its own thresholds.
- **A bigger model** (EmbeddingGemma-300m) as a background swap:
  - the new model's rows are filled first;
  - then `MEANING_MODEL` changes, and that rebuilds the indexes;
  - then the old rows are pruned.

## 11. Resources and cost

These are estimates from the model's size. Gates A and B measure them.

| Piece                                    | CPU                                                                         | Memory                                                                                                        | Disk                                             |
| ---------------------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `embedder` pod                           | Limit 1 core of 8. A question takes 10–30 ms of one core, a job 0.1–0.25 s. | 300–450 MB in use, up to ~600 MB if each lane needs its own copy. Reserve 512 MiB, limit 1 GiB.               | Image about 150 MB larger than a bare Node image |
| First fill (~40,000 jobs plus companies) | 1–3 hours of one core, once, at night                                       | —                                                                                                             | —                                                |
| Each day after                           | Only texts that changed: a few thousand, about 5–15 minutes of one core     | —                                                                                                             | —                                                |
| Postgres `SearchVector`                  | Negligible                                                                  | Negligible                                                                                                    | ~1.6 KB per job or company: 80–100 MB at 50,000  |
| OpenSearch                               | A k-NN search takes a few ms; graphs are built during rebuilds              | +100–150 MB per node at 50,000 vectors; about 400 MB per node at 200,000 jobs (nodes use ~1.8 of 3 GiB today) | About the same per copy                          |
| Backend                                  | One more call per question; cached questions skip it                        | ~10 MB for the question cache                                                                                 | —                                                |
| Money                                    | None per question                                                           |                                                                                                               |                                                  |

The added time per answer is the question's vector (10–30 ms) plus the meaning search, which runs alongside the word search. The target is under 100 ms at the 95th percentile.

## 12. Risks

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
| Answer cache serving the other mode                                | The cache key carries the mode (`v3`)                                                                                                          |

## 13. Tests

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
  - the flag defaults to `off`;
  - `agent-traffic` ingest and report handle the new fields;
  - the Meaning check route: permission, not tracked.

**Website:**

- **Ranking and results:**
  - rank: a meaning-only job shows only above the floor, and a word match still wins a tie;
  - results from an older API without `meaning` behave as today.
- **Recording:** the handler records the `meaning` block.
- **Dashboard:** the new cards and table views; `backend-limits.test.ts` unchanged.

**Infrastructure:**

- YAML and Prettier checks on the manifests;
- promtool on the alert rules;
- `humans-txt.test.ts`: update `lib/humans-txt.ts` if the new queue, dependency or workflow job trips it.

## 14. Files (checklist)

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
  - the Meaning check route and controller.
- **The labelled question set**, under `backend/scripts/data/`.

**Changed:**

- **Workflows:** `.github/workflows/cd.yml` and `ci.yml`.
- **Infrastructure:**
  - `backend-policy.yaml`;
  - `alerting-rules/app-alerts.yaml`;
  - `infra/k8s/apps/backend/configmap.yaml` (`EMBEDDER_URL`);
  - `infra/docker/docker-compose.yml`;
  - `infra/docker/.env`.
- **Backend:**
  - `config/feature-flags.ts`;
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
  - `lib/humans-txt.ts` if needed.
- **Docs:** `hire_adda_walkthrough.md` (the agent search section, the resource tables, the queue and scheduler lists).

**Shared lists checked:**

- **Not affected:**
  - staff views of personal data (`audit/reads.ts`): nothing personal is shown;
  - visitor page types: no new public page;
  - export alerts: the Meaning check export is staff-typed questions, not records;
  - Needs Attention: alerts go through Prometheus instead.
- **Affected:** the scheduler and queue lists.

## 15. Not in this plan

- A crawler, copies of pages, or a crawl schedule. We index from our own data as it changes.
- pgvector, or any separate vector database (D2).
- Any outside model or embedding API.
- Answers written by an LLM.
- Candidates' data of any kind.
- Changes to the website's own search box, help search or recommendations (Phase 5 or other plans).
- Changes to Google Cloud Talent or to the job discovery plan.
