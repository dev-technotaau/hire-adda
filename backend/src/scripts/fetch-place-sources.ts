/**
 * Fetch the place search's sources from data.gov.in
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The five datasets scripts/build-place-data.ts reads, each as NDJSON (one
 * record per line) in its own folder, through the Open Government Data
 * Platform's API (the portal refuses its file links to scripts). The API
 * needs a data.gov.in API key (free, from a data.gov.in account), taken from
 * OGD_API_KEY and never written anywhere or printed. About 700 MB in all;
 * 20 to 40 minutes.
 *
 * Usage (from backend/):
 *   OGD_API_KEY=… npx ts-node --transpile-only src/scripts/fetch-place-sources.ts <folder>
 *
 * Keep the folder outside the repo: only the files the build script writes
 * are committed.
 */
import { createWriteStream, mkdirSync, renameSync, writeFileSync } from 'fs';
import path from 'path';

/**
 * data.gov.in resource ids (Local Government Directory; India Post), each
 * with the field its rows are fetched in order of, so that page after page
 * neither skips nor repeats a row
 */
const RESOURCES: Record<string, { id: string; sort: string }> = {
  subdistricts: { id: '6be51a29-876a-403a-a6da-42fde795e751', sort: 'subdistrict_code' },
  pincodes: { id: '5c2f62fe-5afa-4119-a499-fec9d604d5bd', sort: 'pincode' },
  localbodies: { id: '1a6c26ed-d67c-40ea-aa20-d38d35f341a5', sort: 'localBodyCode' },
  'village-pins': { id: 'f17a1608-5f10-4610-bb50-a63c80d83974', sort: 'villageCode' },
  villages: { id: 'c967fe8f-69c4-42df-8afc-8a2c98057437', sort: 'villageCode' },
};

/** Records per request (the most the API gives) */
const LIMIT = 10_000;

interface Page {
  total?: number | string;
  records?: Array<Record<string, unknown>>;
}

const key = process.env.OGD_API_KEY ?? '';

/** A message with the key taken out, should an error quote the address */
const safe = (text: string) => (key ? text.split(key).join('<key>') : text);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function page(id: string, sort: string, offset: number): Promise<Page> {
  // The API takes its key in the address only
  const url = `https://api.data.gov.in/resource/${id}?api-key=${encodeURIComponent(key)}&format=json&limit=${LIMIT}&offset=${offset}&sort[${sort}]=asc`;
  let delay = 5_000;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as Page;
      if (!Array.isArray(body.records)) throw new Error('no records in the answer');
      return body;
    } catch (err) {
      if (attempt >= 8) throw new Error(safe(`gave up at offset ${offset}: ${String(err)}`));
      console.warn(safe(`  retry ${attempt} at offset ${offset}: ${String(err)}`));
      await wait(delay);
      delay = Math.min(delay * 2, 120_000);
    }
  }
}

async function fetchResource(
  folder: string,
  name: string,
  { id, sort }: { id: string; sort: string }
): Promise<void> {
  const dir = path.join(folder, name);
  mkdirSync(dir, { recursive: true });
  const part = path.join(dir, `${name}.ndjson.part`);
  const out = createWriteStream(part, 'utf8');
  const started = Date.now();
  let offset = 0;
  let total = Infinity;
  while (offset < total) {
    const body = await page(id, sort, offset);
    total = Number(body.total ?? 0);
    const records = body.records ?? [];
    if (records.length === 0) break;
    for (const record of records) out.write(`${JSON.stringify(record)}\n`);
    offset += records.length;
    console.info(`${name}: ${offset}/${total}`);
  }
  await new Promise<void>((resolve, reject) =>
    out.end((err?: Error | null) => (err ? reject(err) : resolve()))
  );
  renameSync(part, path.join(dir, `${name}.ndjson`));
  writeFileSync(
    path.join(dir, 'meta.json'),
    JSON.stringify({
      resource: id,
      total,
      written: offset,
      fetched: new Date().toISOString(),
      seconds: Math.round((Date.now() - started) / 1000),
    })
  );
  console.info(`${name}: done, ${offset} of ${total}`);
}

async function main(): Promise<void> {
  const folder = process.argv[2];
  if (!folder || !key) {
    console.error('Usage: OGD_API_KEY=<your data.gov.in key> fetch-place-sources.ts <folder>');
    process.exit(1);
  }
  await Promise.all(
    Object.entries(RESOURCES).map(([name, resource]) => fetchResource(folder, name, resource))
  );
}

main().catch((err) => {
  console.error(safe(String(err)));
  process.exit(1);
});
