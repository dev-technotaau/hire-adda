import { fork } from 'child_process';
import path from 'path';
import logger from '../../config/logger';
import { AppError } from '../../middleware/error';
import type { ReadAnswer, ReadRequest } from './reader-process';
import type { ReadResult } from './sources';

/**
 * Reading one of Bulk Post's files safely (PLAN.md 6.7, 8). Each is read in
 * a process of its own, with limits on its time and memory. A damaged, huge
 * or unsafe file can only stop that process, never the site.
 *
 * Each server reads one file at a time. A few more wait their turn.
 */

const TIME_LIMIT_MS = 20_000;
const MEMORY_MB = 256;
const MOST_WAITING = 8;

/** In development, the API runs its TypeScript files as they are */
const DEV = __filename.endsWith('.ts');
const READER = path.join(__dirname, `reader-process.${DEV ? 'ts' : 'js'}`);

export const cantRead = (message: string): AppError =>
  new AppError(message, 400, 'COMMUNITY_FILE_UNREADABLE');

const TOO_MUCH =
  'This file is too large or complicated to read. Split it into smaller files, and add each one.';

export interface ReaderOptions {
  /** For tests */
  file?: string;
  timeLimit?: number;
}

function start(request: ReadRequest, opts: ReaderOptions): Promise<ReadResult> {
  return new Promise((resolve, reject) => {
    const reader = fork(opts.file ?? READER, [], {
      // Nothing of the API's own: no keys, passwords or connections
      env: { NODE_ENV: process.env.NODE_ENV, TZ: 'UTC' },
      execArgv: [
        `--max-old-space-size=${MEMORY_MB}`,
        ...(DEV ? ['-r', 'ts-node/register/transpile-only'] : []),
      ],
      // Sends the file as it is, not as text
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });

    let done = false;
    const finish = (settle: () => void) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      reader.kill('SIGKILL');
      settle();
    };
    const timer = setTimeout(
      () => finish(() => reject(cantRead(TOO_MUCH))),
      opts.timeLimit ?? TIME_LIMIT_MS
    );

    reader.once('message', (answer: ReadAnswer) =>
      finish(() => {
        if (answer.ok) resolve(answer.result);
        else {
          if (!answer.message) {
            logger.warn('Community feed: a file couldn’t be read', { error: answer.error });
          }
          reject(
            cantRead(
              answer.message ??
                'This file can’t be read. Open it, save it again, then add the new copy. You can also paste its text.'
            )
          );
        }
      })
    );
    reader.once('error', (err) =>
      finish(() => {
        logger.error('Community feed: the file reader didn’t start', { err: err.message });
        reject(
          new AppError(
            'Files can’t be read at the moment. Please try again in a few minutes.',
            503,
            'COMMUNITY_READER_UNAVAILABLE'
          )
        );
      })
    );
    // It stopped without an answer: out of memory, almost always
    reader.once('exit', (code, signal) =>
      finish(() => {
        logger.warn('Community feed: the file reader stopped', { code, signal });
        reject(cantRead(TOO_MUCH));
      })
    );
    reader.send(request, (err) => {
      if (err) finish(() => reject(cantRead(TOO_MUCH)));
    });
  });
}

let waiting = 0;
let last: Promise<unknown> = Promise.resolve();

/** What's in a file, or an error with what to do about it. Its bytes aren't kept. */
export async function readFile(
  name: string,
  bytes: Buffer,
  opts: ReaderOptions = {}
): Promise<ReadResult> {
  if (waiting >= MOST_WAITING) {
    throw new AppError(
      'Several files are being read already. Please try again in a minute.',
      503,
      'COMMUNITY_READER_BUSY'
    );
  }
  waiting += 1;
  const turn = last.then(() => start({ name, bytes }, opts));
  last = turn.catch(() => undefined);
  try {
    return await turn;
  } finally {
    waiting -= 1;
  }
}
