import { readDocument } from './read-document';
import { UnreadableFile, type ReadResult } from './sources';

/**
 * Reads one of Bulk Post's files in a process of its own, started by
 * read-file.ts. It opens no connections, and answers once: with what's in
 * the file, or why it can't be read.
 */

export interface ReadRequest {
  name: string;
  bytes: Uint8Array;
}

export type ReadAnswer =
  | { ok: true; result: ReadResult }
  /** For staff, when the file itself is the problem */
  | { ok: false; message: string | null; error?: string };

process.once('message', (request: ReadRequest) => {
  readDocument(request.name, Buffer.from(request.bytes))
    .then((result): ReadAnswer => ({ ok: true, result }))
    .catch(
      (err: unknown): ReadAnswer =>
        err instanceof UnreadableFile
          ? { ok: false, message: err.message }
          : { ok: false, message: null, error: err instanceof Error ? err.name : 'Error' }
    )
    .then((answer) => process.send?.(answer, () => process.disconnect?.()))
    .catch(() => process.exit(1));
});
