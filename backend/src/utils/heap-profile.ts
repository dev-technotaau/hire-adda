import fs from 'fs';
import inspector from 'inspector';
import path from 'path';
import logger from '../config/logger';

/**
 * What holds a long-lived process's heap, for finding a leak in production
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A heap snapshot doesn't work here. Writing one takes about 7x the heap in extra
 * memory (measured on Node 24: 1.7 GiB at a 250 MiB heap), and on 1 Nov 2026 the
 * kernel killed the ingest worker 15 seconds into one, leaving an empty file.
 *
 * V8's sampling heap profiler costs next to nothing, so it runs from the start. It
 * notes which code allocated a sample of the objects and forgets those the garbage
 * collector takes, so a profile lists the code behind what is still in memory. It's
 * saved every few minutes, so a crash leaves one no older than that. It holds
 * function names and sizes, never data. Chrome DevTools opens it: Memory → Load.
 */

const SAMPLE_EVERY_BYTES = 256 * 1024;
const SAVE_EVERY_MS = 5 * 60_000;
/** One file per process start: the one a crash left, and a few before it to compare. */
const PROFILES_KEPT = 5;

function earlierProfiles(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.heapprofile'))
    .map((name) => ({ name, at: fs.statSync(path.join(dir, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at)
    .map(({ name }) => name);
}

function startSampling(session: inspector.Session): Promise<void> {
  return new Promise((resolve, reject) => {
    session.post('HeapProfiler.startSampling', { samplingInterval: SAMPLE_EVERY_BYTES }, (err) =>
      err ? reject(err) : resolve()
    );
  });
}

function currentProfile(
  session: inspector.Session
): Promise<inspector.HeapProfiler.SamplingHeapProfile> {
  return new Promise((resolve, reject) => {
    session.post('HeapProfiler.getSamplingProfile', (err, result) =>
      err ? reject(err) : resolve(result.profile)
    );
  });
}

async function saveProfile(session: inspector.Session, file: string): Promise<void> {
  try {
    const profile = await currentProfile(session);
    const partial = path.join(path.dirname(file), 'saving.tmp');
    await fs.promises.writeFile(partial, JSON.stringify(profile));
    await fs.promises.rename(partial, file);
  } catch (err) {
    logger.warn(`Couldn't save the heap profile (${err instanceof Error ? err.message : err})`);
  }
}

/** Start recording, and saving to `dir`. A process runs just the same if this fails. */
export async function startHeapProfile(dir: string): Promise<void> {
  try {
    const earlier = earlierProfiles(dir);
    for (const name of earlier.slice(PROFILES_KEPT - 1)) {
      fs.rmSync(path.join(dir, name), { force: true });
    }
    if (earlier[0]) logger.info(`Heap profile from before this start: ${earlier[0]} in ${dir}`);

    const session = new inspector.Session();
    session.connect();
    await startSampling(session);
    const started = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(dir, `worker-${started}.heapprofile`);
    setInterval(() => void saveProfile(session, file), SAVE_EVERY_MS).unref();
  } catch (err) {
    logger.warn(`Heap profile is off (${err instanceof Error ? err.message : err})`);
  }
}
