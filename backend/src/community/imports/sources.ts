/**
 * What Bulk Post keeps of each file or text it's given (PLAN.md 6.7). Never
 * the file itself: only what was read from it, for 30 days at most
 * (upkeep.ts), or until someone's details are removed (remove-details.ts).
 */

const MB = 1024 * 1024;

export const IMPORT_LIMITS = {
  /** Files and pasted texts in a batch */
  files: 10,
  fileBytes: 10 * MB,
  /** What a compressed file (.xlsx, .docx) may open up to, and hold */
  openedBytes: 150 * MB,
  openedParts: 5_000,
  pictures: 100,
  posts: 500,
  /** What's kept from one file: the characters in all of it, and its parts */
  characters: 1_500_000,
  text: 500_000,
  rows: 5_000,
  columns: 100,
  cell: 20_000,
  messages: 5_000,
  pages: 100,
  sheets: 10,
} as const;

/** Something wrong with one row of a sheet */
export interface RowProblem {
  /** Its number in the file, from 1 */
  row: number;
  message: string;
}

export interface TableData {
  rows: string[][];
  /** Each row's number in the file: empty rows aren't kept */
  numbers: number[];
  problems: RowProblem[];
}

export interface TextData {
  text: string;
  /** The lines (from 0) that were headings in the file */
  headings: number[];
}

/** A chat message. Who sent it is never kept. */
export interface ChatMessage {
  /** "2026-12-01T10:15", as the chat says */
  at: string;
  text: string;
}

export interface ChatData {
  messages: ChatMessage[];
}

export interface PicturesData {
  pictures: Array<{ id: string; name: string }>;
}

/** One thing read from a file: a workbook has one for each sheet */
export type ReadSource =
  | ({ kind: 'TABLE'; name: string } & TableData)
  | ({ kind: 'TEXT'; name: string } & TextData)
  | ({ kind: 'CHAT'; name: string } & ChatData);

export interface ReadResult {
  sources: ReadSource[];
  /** What staff should know, such as pages that weren't read */
  notes: string[];
}

/** A file that can't be read, with what to do about it. Staff see the message. */
export class UnreadableFile extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnreadableFile';
  }
}

const charactersIn = (source: ReadSource): number => {
  switch (source.kind) {
    case 'TABLE':
      return source.rows.reduce((n, row) => row.reduce((m, cell) => m + cell.length, n), 0);
    case 'CHAT':
      return source.messages.reduce((n, message) => n + message.text.length, 0);
    case 'TEXT':
      return source.text.length;
  }
};

/** Stop at a file with more in it than is kept. */
export function assertFits(sources: ReadSource[]): void {
  const total = sources.reduce((n, source) => n + charactersIn(source), 0);
  if (total > IMPORT_LIMITS.characters) {
    throw new UnreadableFile(
      'This file has too much text to read at once. Split it into smaller files, and add each one.'
    );
  }
}
