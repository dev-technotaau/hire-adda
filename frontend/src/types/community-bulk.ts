import type {
  CommunityPost,
  MediaView,
  Person,
  PostContent,
  PostIssue,
  PostStatus,
  PublisherContent,
} from './community-admin';

/** Bulk Post in the panel (backend src/community/imports; docs/community-feed/PLAN.md 6.7). */

export type BatchStatus =
  /** Files and text are being added */
  | 'ADDING'
  /** Its posts are being made, to check */
  | 'READING'
  /** Waiting for staff to check them */
  | 'REVIEW'
  /** They're being posted */
  | 'RUNNING'
  | 'DONE'
  /** It had to stop */
  | 'FAILED'
  | 'CANCELLED'
  /** Its posts were moved to Trash */
  | 'UNDONE';

export type ItemStatus =
  | 'READY'
  | 'NEEDS_FIX'
  /** A possible repeat */
  | 'DUPLICATE'
  /** Not allowed, whoever posts it */
  | 'BLOCKED'
  /** Someone's details were removed from it */
  | 'SKIPPED'
  | 'CREATED'
  | 'FAILED';

export type SourceKind = 'TABLE' | 'TEXT' | 'CHAT' | 'PICTURES';

/** AUTO: a requirement when it names a role */
export type PostsKind = 'AUTO' | 'REQUIREMENT' | 'SOCIAL';

/** A file, text or set of pictures in a batch */
export interface BatchSource {
  id: string;
  name: string;
  kind: SourceKind;
  /** Its rows, characters, messages or pictures */
  amount: number;
  /** About how many posts it makes */
  posts: number;
  /** What staff should know, such as pages that weren't read */
  notes: string[];
}

export type BatchAction =
  | { mode: 'DRAFTS' }
  | { mode: 'PUBLISH' }
  | { mode: 'SAME'; at: string }
  | { mode: 'SPREAD'; start: string; gapMinutes: number; from: string; to: string };

/** What's chosen for a whole batch. Each post's own values win. */
export interface ForAll {
  /** Null: the default publisher */
  publisher: PublisherContent | null;
  labels: string[];
  hashtags: string[];
  source: string;
  endsOn: string | null;
  contactConsent: boolean;
}

export interface BatchRow {
  id: string;
  name: string;
  status: BatchStatus;
  createdBy: Person | null;
  createdAt: string;
  finishedAt: string | null;
  /** When what was read for it was cleared */
  clearedAt: string | null;
  counts: Partial<Record<ItemStatus, number>>;
}

export interface Batch extends BatchRow {
  error: string | null;
  sources: BatchSource[];
  reading: { done: number; total: number };
  /** Pictures that no row names */
  unused: string[];
  /** How many ticked posts each action is for */
  toPost: { drafts: number; publish: number };
  /** Posted, or couldn't be (and isn't ticked to try again) */
  handled: number;
  choices: { forAll: ForAll; action: BatchAction } | null;
  /** The posts it made, by where they are now */
  posts: Partial<Record<PostStatus, number>>;
  undo: { by: Person | null; done: boolean } | null;
}

export interface BatchList {
  rows: BatchRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TableSetup {
  /** Which row has the headings, from 0; -1: there are none */
  header: number;
  /** What each column is; null: left out */
  columns: Array<string | null>;
  posts: PostsKind;
}

export interface TextSetup {
  /** The line each post starts on, from 0 */
  starts: number[];
  /** The ones of those that are left out */
  skip: number[];
  posts: PostsKind;
}

export interface ChatSetup {
  /** The messages that are posts, by their place in the chat */
  chosen: number[];
  posts: PostsKind;
}

export interface PicturesSetup {
  /** A post for each picture, or only for the rows that name them */
  use: 'EACH' | 'MATCH';
}

export interface ChatMessage {
  index: number;
  /** "2026-12-01T10:15", as the chat says */
  at: string;
  text: string;
  likely: boolean;
  tooLong: boolean;
}

export interface TablePreview extends BatchSource {
  kind: 'TABLE';
  setup: TableSetup;
  rows: Array<{ number: number; cells: string[] }>;
  names: string[];
  problems: Array<{ row: number; message: string }>;
  problemCount: number;
}
export interface TextPreview extends BatchSource {
  kind: 'TEXT';
  setup: TextSetup;
  text: string;
}
export interface ChatPreview extends BatchSource {
  kind: 'CHAT';
  setup: ChatSetup;
  messages: ChatMessage[];
  /** Every message that matches the search, newest first */
  matching: number[];
  page: number;
  pageSize: number;
  from: string;
  to: string;
}
export interface PicturesPreview extends BatchSource {
  kind: 'PICTURES';
  setup: PicturesSetup;
  pictures: Array<{ id: string; name: string; media: MediaView | null }>;
}
export type SourcePreview = TablePreview | TextPreview | ChatPreview | PicturesPreview;

/** Which of a chat's messages to show */
export interface ChatQuery {
  page: number;
  from?: string;
  to?: string;
  q?: string;
  likely?: boolean;
}

/** A post in a batch */
export interface BatchItem {
  id: string;
  position: number;
  /** The file or text it came from, and where in it */
  source: string;
  ref: string | null;
  status: ItemStatus;
  selected: boolean;
  /** As visitors would see it. Null: its details were cleared. */
  post: CommunityPost | null;
  errors: PostIssue[];
  warnings: PostIssue[];
  notes: string[];
  /** Changed on the page, so it isn't what's in the file */
  edited: boolean;
  repeats: Array<{ id: string; number: number; headline: string; status: PostStatus }>;
  /** Earlier posts in this batch it may repeat, by position */
  repeatsInBatch: number[];
  error: string | null;
  /** The post it became */
  made: { id: string; number: number; status: PostStatus } | null;
  updatedAt: string;
}

export interface BatchItems {
  rows: BatchItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface BatchItemDetail extends BatchItem {
  content: PostContent | null;
  media: Record<string, MediaView>;
  /** What it was read from: each row's cells by name, or a whole text */
  original: Array<Array<{ name: string; value: string }>>;
}

/** What the page needs besides the batch itself */
export interface BulkSetup {
  /** The files it takes: ".xlsx", ".csv" and so on */
  files: string[];
  limits: {
    files: number;
    fileBytes: number;
    pictures: number;
    posts: number;
    text: number;
    /** The longest text that can be one post */
    message: number;
  };
  columns: Array<{
    name: string;
    /** `many`: several of a sheet's columns can be matched to it */
    columns: Array<{ key: string; name: string; many: boolean }>;
  }>;
  samples: Array<{ type: string; name: string }>;
}
