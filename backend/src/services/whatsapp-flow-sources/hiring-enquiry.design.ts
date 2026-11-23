import { clip } from './format';
import type { FlowOption, FlowScreenReply } from './types';

/**
 * Employer hiring enquiry: the form's design and its screen builders (pure).
 *
 * ABOUT  the company, who is asking, the roles, how many and how soon
 * PLAN   what Hire Adda suggests for that need, with the matching plans from the
 *        pricing page; "Send enquiry" completes, and the answers become a hiring
 *        enquiry like one from the website form (hiring-enquiry.ts)
 *
 * The checks here are the enquiry service's own (hiring-enquiry.service clean),
 * so an answer the PLAN screen accepted is never refused at completion, when the
 * form is closed and the customer can no longer fix it.
 */

/** Openings: the range picked, and the lower bound stored as `positions`. */
export const OPENINGS: Array<FlowOption & { positions: number; phrase: string }> = [
  { id: 'n1', title: '1 person', positions: 1, phrase: 'one hire' },
  { id: 'n2_5', title: '2 to 5 people', positions: 2, phrase: '2 to 5 hires' },
  { id: 'n6_10', title: '6 to 10 people', positions: 6, phrase: '6 to 10 hires' },
  { id: 'n11_25', title: '11 to 25 people', positions: 11, phrase: '11 to 25 hires' },
  { id: 'n26_plus', title: 'More than 25', positions: 26, phrase: 'more than 25 hires' },
];

/** The enquiry service's timelines (ENQUIRY_TIMELINES), worded as its emails word them. */
export const TIMELINES: Array<FlowOption & { phrase: string }> = [
  { id: 'IMMEDIATE', title: 'Immediately', phrase: 'needed right away' },
  { id: 'WITHIN_MONTH', title: 'Within a month', phrase: 'within a month' },
  { id: 'WITHIN_QUARTER', title: 'Within 3 months', phrase: 'within three months' },
  { id: 'EXPLORING', title: 'Just exploring', phrase: '' },
];

/** The "no plan yet" choice, always offered. */
export const TALK_ID = 'talk';
const TALK: FlowOption = {
  id: TALK_ID,
  title: 'Talk to our team first',
  description: "We'll call you, understand the roles and suggest what fits.",
};

/** Plans offered for one need: the pricing page's first few in that category. */
export const PLANS_SHOWN = 5;

/** What we suggest. Each is one of the enquiry service's ENQUIRY_SERVICES. */
export type EnquiryService = 'JOB_POSTING' | 'ASSISTED_HIRING' | 'BULK_HIRING';

/** The pricing page category each suggestion's plans come from; bulk is priced per drive. */
export const SERVICE_PLAN_CATEGORY: Record<EnquiryService, string | null> = {
  JOB_POSTING: 'EMPLOYER_JOB_POST',
  ASSISTED_HIRING: 'EMPLOYER_ASSISTED_HIRING',
  BULK_HIRING: null,
};

/** A plan the customer picked, back to the service it is for. */
export const PLAN_CATEGORY_SERVICE: Record<string, string> = {
  EMPLOYER_JOB_POST: 'JOB_POSTING',
  EMPLOYER_CV_DATABASE: 'CV_DATABASE',
  EMPLOYER_ASSISTED_HIRING: 'ASSISTED_HIRING',
  VENDOR_CONNECT: 'VENDOR_CONNECT',
};

/**
 * One or two hires: post the job and pick from who applies. Several, or a few
 * needed now: Assisted Hiring, where the team does the finding. More than 25: a
 * bulk drive, priced by the team.
 */
export function recommend(openings: string, timeline: string): EnquiryService {
  if (openings === 'n26_plus') return 'BULK_HIRING';
  if (openings === 'n6_10' || openings === 'n11_25') return 'ASSISTED_HIRING';
  if (openings === 'n2_5' && timeline === 'IMMEDIATE') return 'ASSISTED_HIRING';
  return 'JOB_POSTING';
}

const OPTION_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      title: { type: 'string' },
      description: { type: 'string' },
    },
  },
};

const ABOUT_FIELDS = ['company', 'name', 'email', 'role', 'city'] as const;

export function hiringEnquiryDesign(): Record<string, unknown> {
  const options = (list: FlowOption[]) => list.map(({ id, title }) => ({ id, title }));
  return {
    version: '7.0',
    data_api_version: '3.0',
    routing_model: { ABOUT: ['PLAN'], PLAN: [] },
    screens: [
      {
        id: 'ABOUT',
        title: 'Hire with Hire Adda',
        data: {
          company: { type: 'string', __example__: 'Acme Logistics' },
          name: { type: 'string', __example__: 'Priya Sharma' },
          email: { type: 'string', __example__: 'priya@acme.in' },
          role: { type: 'string', __example__: 'Delivery drivers' },
          city: { type: 'string', __example__: 'Ludhiana' },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            {
              type: 'TextBody',
              text: "Tell us who you need and we'll suggest the quickest way to hire them.",
            },
            {
              type: 'TextInput',
              name: 'company',
              label: 'Company name',
              'input-type': 'text',
              required: true,
              'min-chars': 2,
              'max-chars': 150,
              'init-value': '${data.company}',
            },
            {
              type: 'TextInput',
              name: 'name',
              label: 'Your name',
              'input-type': 'text',
              required: true,
              'min-chars': 2,
              'max-chars': 100,
              'init-value': '${data.name}',
            },
            {
              type: 'TextInput',
              name: 'email',
              label: 'Email',
              'input-type': 'email',
              required: true,
              'max-chars': 254,
              'init-value': '${data.email}',
            },
            {
              type: 'TextInput',
              name: 'role',
              label: 'Roles to fill',
              'input-type': 'text',
              required: true,
              'min-chars': 3,
              'max-chars': 200,
              'helper-text': 'For example: delivery drivers, an accountant',
              'init-value': '${data.role}',
            },
            {
              type: 'TextInput',
              name: 'city',
              label: 'Job location',
              'input-type': 'text',
              required: false,
              'max-chars': 80,
              'init-value': '${data.city}',
            },
            {
              type: 'Dropdown',
              name: 'openings',
              label: 'How many people',
              'data-source': options(OPENINGS),
              required: true,
            },
            {
              type: 'Dropdown',
              name: 'timeline',
              label: 'When you need them',
              'data-source': options(TIMELINES),
              required: true,
            },
            {
              type: 'Footer',
              label: 'See what fits',
              'on-click-action': {
                name: 'data_exchange',
                payload: {
                  ...Object.fromEntries(ABOUT_FIELDS.map((f) => [f, `\${form.${f}}`])),
                  openings: '${form.openings}',
                  timeline: '${form.timeline}',
                },
              },
            },
          ],
        },
      },
      {
        id: 'PLAN',
        title: 'What we suggest',
        terminal: true,
        data: {
          company: { type: 'string', __example__: 'Acme Logistics' },
          name: { type: 'string', __example__: 'Priya Sharma' },
          email: { type: 'string', __example__: 'priya@acme.in' },
          role: { type: 'string', __example__: 'Delivery drivers' },
          city: { type: 'string', __example__: 'Ludhiana' },
          openings: { type: 'string', __example__: 'n6_10' },
          timeline: { type: 'string', __example__: 'IMMEDIATE' },
          heading: { type: 'string', __example__: 'Assisted Hiring' },
          recommendation: {
            type: 'string',
            __example__:
              'For 6 to 10 hires needed right away, we suggest Assisted Hiring: our team finds and screens candidates and sends you a shortlist.',
          },
          plans: {
            ...OPTION_SCHEMA,
            __example__: [
              { id: 'plan-1', title: 'Assisted Hiring', description: '₹24,999 one-time incl. GST' },
              TALK,
            ],
          },
        },
        layout: {
          type: 'SingleColumnLayout',
          children: [
            { type: 'TextSubheading', text: '${data.heading}' },
            { type: 'TextBody', text: '${data.recommendation}' },
            {
              type: 'RadioButtonsGroup',
              name: 'plan',
              label: 'What would you like?',
              'data-source': '${data.plans}',
              required: true,
            },
            {
              type: 'TextArea',
              name: 'message',
              label: 'Anything else?',
              required: false,
              'max-length': 600,
              'helper-text': 'Pay, shifts, skills: anything that helps us find the right people',
            },
            {
              type: 'Footer',
              label: 'Send enquiry',
              'on-click-action': {
                name: 'complete',
                payload: {
                  ...Object.fromEntries(ABOUT_FIELDS.map((f) => [f, `\${data.${f}}`])),
                  openings: '${data.openings}',
                  timeline: '${data.timeline}',
                  plan: '${form.plan}',
                  message: '${form.message}',
                },
              },
            },
          ],
        },
      },
    ],
  };
}

/** The ABOUT answers, tidied: what the enquiry is made of. */
export interface EnquiryAbout {
  company: string;
  name: string;
  email: string;
  role: string;
  city: string;
  openings: string;
  timeline: string;
}

export const EMPTY_ABOUT: EnquiryAbout = {
  company: '',
  name: '',
  email: '',
  role: '',
  city: '',
  openings: '',
  timeline: '',
};

/** Whitespace collapsed and cut to the column's size (answers are typed text: no ellipsis). */
function tidy(value: unknown, max: number): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

export function aboutOf(data: Record<string, unknown>): EnquiryAbout {
  return {
    company: tidy(data.company, 150),
    name: tidy(data.name, 100),
    email: tidy(data.email, 254).toLowerCase(),
    role: tidy(data.role, 200),
    city: tidy(data.city, 80),
    openings: tidy(data.openings, 20),
    timeline: tidy(data.timeline, 20),
  };
}

/** The enquiry service's email rule (hiring-enquiry.service clean). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Why the answers can't become an enquiry yet, or null when they can. */
export function aboutProblem(about: EnquiryAbout): string | null {
  if (about.company.length < 2) return 'Enter your company name.';
  if (about.name.length < 2) return 'Enter your name.';
  if (!EMAIL.test(about.email)) return 'Enter a valid email address.';
  if (about.role.length < 3) return 'Tell us which roles you are hiring for.';
  if (!OPENINGS.some((o) => o.id === about.openings)) return 'Pick how many people you need.';
  if (!TIMELINES.some((t) => t.id === about.timeline)) return 'Pick when you need them.';
  return null;
}

/** ABOUT, pre-filled (a verified employer's details), or as typed after a problem. */
export function aboutScreen(about: EnquiryAbout, errorMessage?: string): FlowScreenReply {
  return {
    screen: 'ABOUT',
    data: {
      company: about.company,
      name: about.name,
      email: about.email,
      role: about.role,
      city: about.city,
      ...(errorMessage ? { error_message: errorMessage } : {}),
    },
  };
}

/** A plan as the pricing page lists it (plan.service listPublicPlans). */
export interface EnquiryPlan {
  id: string;
  name: string;
  category: string;
  billingCycle: string;
  basePricePaise: number;
  currency: string;
  gstRatePercent: number;
  gstInclusive: boolean;
  validityDays: number | null;
  requiresQuote: boolean;
  shortDescription: string | null;
}

const IN_DIGITS = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

const CYCLE: Record<string, string> = {
  ONE_TIME: ' one-time',
  MONTHLY: ' a month',
  QUARTERLY: ' a quarter',
  HALF_YEARLY: ' every 6 months',
  YEARLY: ' a year',
};

/**
 * A subscription's custom cycle in days (22 Nov 2026: Vendor Connect renews
 * every 15 days): a CUSTOM plan with a validity and no quote. Null otherwise.
 */
function customCycleDays(plan: EnquiryPlan): number | null {
  return plan.billingCycle === 'CUSTOM' && !plan.requiresQuote && plan.validityDays
    ? plan.validityDays
    : null;
}

/** "₹4,999 one-time incl. GST", "Free", "Price on request": the pricing card's wording. */
export function planPrice(plan: EnquiryPlan): string {
  if (plan.requiresQuote) return 'Price on request';
  if (plan.basePricePaise <= 0) return 'Free';
  const amount = plan.basePricePaise / 100;
  const money =
    plan.currency === 'INR'
      ? `₹${IN_DIGITS.format(amount)}`
      : `${plan.currency} ${IN_DIGITS.format(amount)}`;
  const gst = plan.gstRatePercent > 0 ? (plan.gstInclusive ? ' incl. GST' : ' + GST') : '';
  const days = customCycleDays(plan);
  const cycle = days ? ` every ${days} days` : (CYCLE[plan.billingCycle] ?? '');
  return `${money}${cycle}${gst}`;
}

export function planOption(plan: EnquiryPlan): FlowOption {
  const days = customCycleDays(plan);
  const validity =
    plan.billingCycle === 'MONTHLY'
      ? 'renews monthly'
      : days
        ? `renews every ${days} days`
        : plan.validityDays && !plan.requiresQuote
          ? `valid ${plan.validityDays} days`
          : null;
  return {
    id: plan.id,
    title: clip(plan.name, 30) || 'Plan',
    description: clip(
      [planPrice(plan), validity, plan.shortDescription].filter(Boolean).join(' · '),
      300
    ),
  };
}

const HEADING: Record<EnquiryService, string> = {
  JOB_POSTING: 'Post your job',
  ASSISTED_HIRING: 'Assisted Hiring',
  BULK_HIRING: 'A bulk hiring drive',
};

function recommendation(service: EnquiryService, about: EnquiryAbout, planCount: number): string {
  const openings = OPENINGS.find((o) => o.id === about.openings)?.phrase ?? 'your hiring';
  const when = TIMELINES.find((t) => t.id === about.timeline)?.phrase ?? '';
  const need = when ? `${openings} ${when}` : openings;
  const pick =
    planCount > 0
      ? ' Pick a plan below, or talk to our team first.'
      : ' Send the enquiry and our team will suggest a plan when they call.';
  switch (service) {
    case 'BULK_HIRING':
      return (
        `For ${need}, our team plans a bulk hiring drive with you: sourcing, screening ` +
        "and joining, priced for your volume. Send the enquiry and we'll call you."
      );
    case 'ASSISTED_HIRING':
      return (
        `For ${need}, we suggest Assisted Hiring: our team finds and screens candidates ` +
        `and sends you a shortlist, so you only meet people who fit.${pick}`
      );
    default:
      return (
        `For ${need}, we suggest posting the job on Hire Adda: candidates apply to you ` +
        `directly and you choose who to call.${pick}`
      );
  }
}

/** PLAN: the suggestion for these answers, its plans, and "talk to us first". */
export function planScreen(
  about: EnquiryAbout,
  service: EnquiryService,
  plans: EnquiryPlan[]
): FlowScreenReply {
  const shown = plans.slice(0, PLANS_SHOWN);
  return {
    screen: 'PLAN',
    data: {
      company: about.company,
      name: about.name,
      email: about.email,
      role: about.role,
      city: about.city,
      openings: about.openings,
      timeline: about.timeline,
      heading: HEADING[service],
      recommendation: recommendation(service, about, shown.length),
      plans: [...shown.map(planOption), TALK],
    },
  };
}

/** The openings range as a sentence for the enquiry's message. */
export function openingsLabel(id: string): string | null {
  return OPENINGS.find((o) => o.id === id)?.title ?? null;
}

export function positionsOf(id: string): number | null {
  return OPENINGS.find((o) => o.id === id)?.positions ?? null;
}
