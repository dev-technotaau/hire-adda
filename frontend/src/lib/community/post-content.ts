import type { CommunityPostType } from './types';
import type {
  ContactContent,
  PollContent,
  PostContent,
  RequirementContent,
  RoleContent,
} from '@/types/community-admin';

/** New, empty parts of a post, as the API would save them (backend content.ts). */

export const blankRole = (): RoleContent => ({
  title: '',
  openings: null,
  department: '',
  jobType: null,
  workMode: null,
  shift: null,
  places: [],
  experienceMin: null,
  experienceMax: null,
  freshers: false,
  education: null,
  degrees: [],
  subjects: [],
  batches: [],
  skills: [],
  goodSkills: [],
  languages: [],
  certificates: [],
  licence: null,
  joining: '',
  ageMin: null,
  ageMax: null,
  gender: null,
  payMin: null,
  payMax: null,
  currency: 'INR',
  payPeriod: null,
  payHidden: false,
  payNegotiable: false,
  incentives: '',
  responsibilities: '',
  requirements: '',
  benefits: '',
  benefitItems: [],
  travel: false,
  accommodation: false,
  bond: '',
});

export const blankRequirement = (): RequirementContent => ({
  companyName: '',
  companyHidden: false,
  industry: '',
  about: '',
  website: '',
  agencyName: '',
  roles: [blankRole()],
  walkIn: {
    on: false,
    from: null,
    to: null,
    timeFrom: '',
    timeTo: '',
    venue: '',
    mapUrl: '',
    documents: '',
  },
  interviewRounds: '',
  interviewMode: '',
  applyUrl: '',
  applyText: '',
  applyBy: null,
  applyNote: '',
  reference: '',
});

export const blankContact = (): ContactContent => ({
  name: '',
  title: '',
  phone: '',
  whatsapp: '',
  email: '',
  bestTime: '',
});

/** A key that stays with its option, so votes do too */
export const optionKey = (): string => `o${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;

export const blankPoll = (): PollContent => ({
  question: '',
  options: [
    { key: optionKey(), text: '' },
    { key: optionKey(), text: '' },
  ],
  multiple: false,
  results: 'AFTER_VOTE',
  closesAt: null,
});

export const blankContent = (type: CommunityPostType): PostContent => ({
  type,
  headline: '',
  body: '',
  background: null,
  publisher: null,
  labels: [],
  hashtags: [],
  place: '',
  media: [],
  files: [],
  poll: null,
  video: '',
  link: null,
  button: null,
  contacts: type === 'REQUIREMENT' ? [blankContact()] : [],
  contactConsent: false,
  endsOn: null,
  pin: false,
  source: '',
  notes: '',
  requirement: type === 'REQUIREMENT' ? blankRequirement() : null,
});

/** Whether two posts hold the same things, whatever order their parts were made in. */
export function sameContent(a: PostContent, b: PostContent): boolean {
  if (a === b) return true;
  return stable(a) === stable(b);
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)))
      : v,
  );
}

/**
 * The day a post's own dates close it, if they do: its last day, or a
 * requirement's last date to apply, whichever comes first (the API's
 * `ownLastDay()` in backend store.ts). Without one, a requirement closes
 * after Settings' days open.
 */
export function ownLastDay(content: Pick<PostContent, 'type' | 'endsOn' | 'requirement'>): string | null {
  const applyBy = content.type === 'REQUIREMENT' ? (content.requirement?.applyBy ?? null) : null;
  const days = [content.endsOn, applyBy].filter((day): day is string => Boolean(day));
  // Days are written YYYY-MM-DD, so the first in order is the earliest
  return days.sort()[0] ?? null;
}

/** Whether anything has been put in a new post yet: an empty one isn't worth a draft. */
export const isStarted = (content: PostContent): boolean =>
  !sameContent(content, {
    ...blankContent(content.type),
    // What the form fills in by itself doesn't count
    poll:
      content.poll && !content.poll.question && content.poll.options.every((o) => !o.text)
        ? content.poll
        : null,
  });

/** A part of a post by its path ("requirement.roles.0.title"), for the form to find its field */
export const parentPath = (path: string): string | null => {
  const at = path.lastIndexOf('.');
  return at === -1 ? null : path.slice(0, at);
};

/** What each part of a post is called, in its history and "what changed" */
export const PART_NAMES: Record<string, string> = {
  headline: 'Headline',
  text: 'Text',
  background: 'Background',
  publisher: 'Publisher',
  labels: 'Labels',
  hashtags: 'Hashtags',
  place: 'Place',
  media: 'Photos and videos',
  files: 'Files',
  poll: 'Poll',
  video: 'Video link',
  link: 'Link',
  button: 'Button',
  contacts: 'Contacts',
  endDate: 'End date',
  pin: 'Pin',
  source: 'Source',
  notes: 'Notes',
  company: 'Company',
  roles: 'Roles',
  walkIn: 'Walk-in',
  interview: 'Interview',
  apply: 'How to apply',
};

export const partNames = (parts: string[]): string =>
  parts.map((part) => PART_NAMES[part] ?? part).join(', ');
