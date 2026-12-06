import type { BenefitItem } from '@/lib/benefits-catalog';
import type { PostBackground } from './palette';

/**
 * The community feed, as the API sends it (docs/community-feed/PLAN.md 7.7).
 * Keep in step with backend/src/community: public-view.ts for a post,
 * feed.ts for the lists and filters, live.ts for counts and reactions.
 */

export type CommunityPostType = 'SOCIAL' | 'REQUIREMENT';

export interface Publisher {
  name: string;
  line: string | null;
  /** The default publisher's logo; null: the letter on its gradient */
  logo: string | null;
  letter: string;
  gradient: number;
  official: boolean;
  kind: 'PERSON' | 'COMPANY';
}

export interface ImageSize {
  width: number;
  url: string;
}

export type CommunityMediaKind = 'IMAGE' | 'GIF' | 'VIDEO' | 'AUDIO' | 'FILE' | 'PICTURE';

export interface PostMedia {
  id: string;
  kind: CommunityMediaKind;
  url: string;
  sizes: ImageSize[];
  /** A GIF's first frame */
  still: string | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  mimeType: string;
  /** A tiny blurred copy, as a data: address */
  blur: string | null;
  alt: string;
  caption: string;
  cover: { url: string; sizes: ImageSize[] } | null;
}

export interface PostFile {
  id: string;
  kind: CommunityMediaKind;
  url: string;
  name: string;
  mimeType: string;
  size: number;
  pages: number | null;
  durationMs: number | null;
}

export interface PostPoll {
  question: string;
  options: Array<{ key: string; text: string }>;
  multiple: boolean;
  results: 'ALWAYS' | 'AFTER_VOTE' | 'AFTER_END';
  closesAt: string | null;
  closed: boolean;
}

/** A link and its site. No address: it's a contact detail, shown after the tap. */
export interface PostLink {
  url: string | null;
  site: string;
}

export interface PostRole {
  title: string;
  openings: number | null;
  department: string | null;
  jobType: string | null;
  workMode: string | null;
  shift: string | null;
  places: string[];
  experience: string;
  freshers: boolean;
  education: string | null;
  degrees: string[];
  subjects: string[];
  batches: number[];
  skills: string[];
  goodSkills: string[];
  languages: string[];
  certificates: string[];
  licence: string | null;
  joining: string;
  ageMin: number | null;
  ageMax: number | null;
  gender: string | null;
  pay: string;
  incentives: string;
  responsibilities: string;
  requirements: string;
  benefits: string;
  benefitItems: BenefitItem[];
  travel: boolean;
  accommodation: boolean;
  bond: string;
}

export interface PostWalkIn {
  from: string | null;
  to: string | null;
  timeFrom: string;
  timeTo: string;
  venue: string;
  mapUrl: string | null;
  documents: string;
  over: boolean;
}

export interface PostRequirement {
  company: string | null;
  companyHidden: boolean;
  industry: string;
  about: string;
  website: PostLink | null;
  agency: string;
  roles: PostRole[];
  walkIn: PostWalkIn | null;
  interviewRounds: string;
  interviewMode: string;
  apply: PostLink | null;
  applyText: string;
  applyBy: string | null;
  applyNote: string;
  reference: string;
}

export interface PostContact {
  name: string;
  title: string;
  phone: string;
  whatsapp: string;
  email: string;
  bestTime: string;
}

export interface VideoLink {
  kind: 'youtube' | 'vimeo';
  id: string;
  hash: string | null;
  start: number | null;
}

export interface CommunityPost {
  id: string;
  /** Null in the panel's preview of a post that hasn't been saved */
  number: number | null;
  slug: string | null;
  type: CommunityPostType;
  title: string;
  /** Whether the title is shown above the text */
  showTitle: boolean;
  excerpt: string;
  publisher: Publisher;
  body: string;
  background: PostBackground | null;
  labels: string[];
  hashtags: string[];
  place: string;
  media: PostMedia[];
  files: PostFile[];
  poll: PostPoll | null;
  video: VideoLink | null;
  link: {
    url: string;
    site: string;
    title: string;
    description: string;
    picture: { url: string; width: number | null; height: number | null } | null;
  } | null;
  button: (PostLink & { text: string }) | null;
  requirement: PostRequirement | null;
  /** The kinds of contact details there are to show. Null: none, or the post is closed. */
  contact: { call: boolean; whatsapp: boolean; email: boolean; people: number } | null;
  /** The details: after the tap, or always when one-tap contact is off */
  contacts: PostContact[] | null;
  publishedAt: string | null;
  feedAt: string | null;
  repostedAt: string | null;
  editedAt: string | null;
  endsAt: string | null;
  closed: boolean;
  pinned: boolean;
}

// ── The page ──────────────────────────────────────────────────────────

export const COMMUNITY_SORTS = [
  'newest',
  'trending',
  'useful',
  'shared',
  'viewed',
  'closing',
] as const;
export type CommunitySort = (typeof COMMUNITY_SORTS)[number];

export const COMMUNITY_VIEWS = ['full', 'compact', 'grid'] as const;
export type CommunityView = (typeof COMMUNITY_VIEWS)[number];

/** Whether the page is on, and what visitors' pages need to know (never staff settings). */
export interface CommunityPageSettings {
  on: boolean;
  offMessage: string;
  /** The rest only comes while the page is on, or to staff who may see it early */
  page: {
    heading: string;
    intro: string;
    seoTitle: string;
    seoDescription: string;
    publisher: string;
    pageSize: 10 | 20 | 50;
    sort: CommunitySort;
    view: CommunityView;
    cards: boolean;
    cardEvery: number;
    reactions: {
      useful: boolean;
      notUseful: boolean;
      share: boolean;
      polls: boolean;
    };
    oneTapContact: boolean;
    safetyMessage: string;
    openDays: number;
    /** Whether closed posts move to Archive by themselves. Missing from an older API: they do. */
    autoArchive?: boolean;
    archiveDays: number;
  } | null;
  /** A staff member's early look, while it's off for everyone else */
  preview: boolean;
}

export type NotUsefulReason = 'EXPIRED' | 'WRONG_DETAILS' | 'NO_REPLY' | 'LOOKS_FAKE';

export type ReportReason =
  | 'ASKS_FOR_MONEY'
  | 'LOOKS_FAKE'
  | 'WRONG_DETAILS'
  | 'ALREADY_FILLED'
  | 'OFFENSIVE'
  | 'REMOVE_DETAILS'
  | 'OTHER';

export type ShareChannel =
  | 'WHATSAPP'
  | 'LINKEDIN'
  | 'X'
  | 'FACEBOOK'
  | 'TELEGRAM'
  | 'EMAIL'
  | 'COPY_LINK'
  | 'NATIVE';

/** A poll's results, when this visitor may see them */
export interface PollResults {
  voters: number;
  votes: Record<string, number>;
}

/** One post's live numbers, and what this browser has done. Loaded apart from the post. */
export interface PostLive {
  /** Null: not shown to visitors (Settings) */
  useful: number | null;
  notUseful: number | null;
  shares: number | null;
  reaction: 'USEFUL' | 'NOT_USEFUL' | null;
  reason: NotUsefulReason | null;
  poll: {
    closed: boolean;
    /** The options this browser chose; null: it hasn't voted */
    mine: string[] | null;
    results: PollResults | null;
  } | null;
}
