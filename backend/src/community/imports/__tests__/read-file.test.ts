/**
 * Reading files in a process of their own (PLAN.md 6.7, 8): nothing secret
 * goes with them, and a bad file can only stop that process.
 */
jest.mock('../../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import fs from 'fs';
import os from 'os';
import path from 'path';
import { readFile } from '../read-file';

let folder: string;
/** A small reader that does one thing, in place of the real one */
const reader = (name: string, code: string): string => {
  const file = path.join(folder, `${name}.cjs`);
  fs.writeFileSync(file, code);
  return file;
};
const bytes = Buffer.from('hello');

beforeAll(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'community-reader-'));
});
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

// Each reader is a new process, and outside production it loads ts-node first
jest.setTimeout(90_000);

const answer = (result: string) =>
  `process.once('message', (m) => process.send(${result}, () => process.disconnect()));`;

it('gives it the file, and nothing of ours', async () => {
  process.env.COMMUNITY_TEST_SECRET = 'must-not-be-passed-on';
  const file = reader(
    'echo',
    answer(
      `{ ok: true, result: { sources: [], notes: [
        m.name, Buffer.from(m.bytes).toString(), JSON.stringify(process.env)
      ] } }`
    )
  );
  const { notes } = await readFile('a.txt', bytes, { file });
  delete process.env.COMMUNITY_TEST_SECRET;
  expect(notes.slice(0, 2)).toEqual(['a.txt', 'hello']);
  expect(notes[2]).not.toContain('must-not-be-passed-on');
  expect(notes[2]).not.toMatch(/DATABASE_URL|REDIS_URL|JWT_SECRET/);
});

it('passes on what’s wrong with a file, but never an unexpected error', async () => {
  const refused = reader('refused', answer(`{ ok: false, message: 'This file is empty.' }`));
  await expect(readFile('a.txt', bytes, { file: refused })).rejects.toMatchObject({
    statusCode: 400,
    code: 'COMMUNITY_FILE_UNREADABLE',
    message: 'This file is empty.',
  });
  const broken = reader('broken', answer(`{ ok: false, message: null, error: 'TypeError' }`));
  await expect(readFile('a.txt', bytes, { file: broken })).rejects.toMatchObject({
    statusCode: 400,
    message: expect.stringContaining('paste its text'),
  });
});

it('stops a file that takes too long, or stops the reader', async () => {
  const slow = reader('slow', `process.once('message', () => { for (;;) {} });`);
  await expect(readFile('a.txt', bytes, { file: slow, timeLimit: 4_000 })).rejects.toMatchObject({
    message: expect.stringContaining('too large or complicated'),
  });
  const crash = reader('crash', `process.once('message', () => process.exit(7));`);
  await expect(readFile('a.txt', bytes, { file: crash })).rejects.toMatchObject({
    statusCode: 400,
  });
});

it('reads one at a time, in turn, and asks people to wait when there are too many', async () => {
  const log = path.join(folder, 'log.txt').replace(/\\/g, '/');
  const inTurn = reader(
    'in-turn',
    `const fs = require('fs');
     process.once('message', (m) => {
       fs.appendFileSync('${log}', 'start ' + m.name + '\\n');
       setTimeout(() => {
         fs.appendFileSync('${log}', 'end ' + m.name + '\\n');
         process.send({ ok: true, result: { sources: [], notes: [] } }, () => process.disconnect());
       }, 50);
     });`
  );
  const all = Array.from({ length: 9 }, (_, i) => readFile(String(i), bytes, { file: inTurn }));
  const results = await Promise.allSettled(all);
  expect(results.filter((r) => r.status === 'rejected')).toEqual([
    expect.objectContaining({
      reason: expect.objectContaining({ statusCode: 503, code: 'COMMUNITY_READER_BUSY' }),
    }),
  ]);
  const lines = fs.readFileSync(log, 'utf8').trim().split('\n');
  expect(lines).toEqual(Array.from({ length: 8 }, (_, i) => [`start ${i}`, `end ${i}`]).flat());
  // The queue is free again
  await expect(readFile('last', bytes, { file: inTurn })).resolves.toBeDefined();
});
