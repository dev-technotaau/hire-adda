import {
  CareerContentKind,
  CareerContentStatus,
  type CareerContent,
  type Prisma,
} from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../config/prisma';
import { AppError } from '../exceptions';
import { holdsStageFeature } from '../config/stage-features';
import { familiesOf, skillKey } from '../matching/vocabulary';
import { careerStage, educationTimeline } from './career-stage';
import { stageFeatureOn } from './stage-settings.service';

/**
 * Career content: project briefs and first-job interview questions
 * ═══════════════════════════════════════════════════════════════════════
 *
 * docs/candidate-career-stage/STAGE-FEATURES.md FP2, FP4 and §9.2 (27 Nov 2026).
 *  - Staff (the super admin's Career stage page): list, write, edit, approve,
 *    archive; "Load Hire Adda's drafts" adds the drafted briefs and questions
 *    (src/data/career-content) as drafts, skipping any already there. Every
 *    change is audited by its route.
 *  - Candidates (the fresher toolkit): only APPROVED content, a project brief
 *    for each skill they're missing (FP2), and the interview prep area (FP4):
 *    the HR round's questions, their role family's, and a "tell me about
 *    yourself" draft filled in from their own profile (a template, no AI).
 */

export const ROLE_FAMILY_LABELS: Record<string, string> = {
  'hr-round': 'HR round',
  recruitment: 'Recruitment',
  hr: 'Human resources',
  sales: 'Sales',
  customersupport: 'Customer support',
  accounts: 'Accounts and finance',
  banking: 'Banking',
  software: 'Software development',
  data: 'Data and analytics',
  dataentry: 'Data entry and back office',
  design: 'Design',
  marketing: 'Marketing',
  operations: 'Operations',
  teaching: 'Teaching',
  healthcare: 'Healthcare',
  logistics: 'Logistics',
  hospitality: 'Hospitality',
  facilities: 'Facilities',
  trades: 'Trades and technicians',
  engineering: 'Engineering',
  legal: 'Legal',
};

// ── Staff ─────────────────────────────────────────────────────────────

export const careerContentInputSchema = z.object({
  kind: z.nativeEnum(CareerContentKind),
  topic: z.string().trim().min(1).max(80),
  title: z.string().trim().min(3).max(300),
  body: z.string().trim().min(10).max(5000),
  extra: z.string().trim().max(1000).nullable().optional(),
  note: z.string().trim().max(120).nullable().optional(),
  sortOrder: z.number().int().min(0).max(10_000).optional(),
});
export type CareerContentInput = z.infer<typeof careerContentInputSchema>;

export const careerContentListSchema = z.object({
  kind: z.nativeEnum(CareerContentKind).optional(),
  status: z.nativeEnum(CareerContentStatus).optional(),
  topic: z.string().max(80).optional(),
  q: z.string().max(120).optional(),
});

export async function listCareerContent(
  filter: z.infer<typeof careerContentListSchema>
): Promise<CareerContent[]> {
  const where: Prisma.CareerContentWhereInput = {
    ...(filter.kind ? { kind: filter.kind } : {}),
    ...(filter.status ? { status: filter.status } : {}),
    ...(filter.topic ? { topic: filter.topic } : {}),
    ...(filter.q
      ? {
          OR: [
            { title: { contains: filter.q, mode: 'insensitive' } },
            { topic: { contains: filter.q, mode: 'insensitive' } },
            { body: { contains: filter.q, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  return prisma.careerContent.findMany({
    where,
    orderBy: [{ kind: 'asc' }, { topic: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    take: 1000,
  });
}

/** Counts by kind and status, for the page's header. */
export async function careerContentCounts(): Promise<
  Record<CareerContentKind, Record<CareerContentStatus, number>>
> {
  const rows = await prisma.careerContent.groupBy({
    by: ['kind', 'status'],
    _count: { _all: true },
  });
  const zero = () => ({ DRAFT: 0, APPROVED: 0, ARCHIVED: 0 });
  const out = { PROJECT_BRIEF: zero(), INTERVIEW_QUESTION: zero() };
  for (const r of rows) out[r.kind][r.status] = r._count._all;
  return out;
}

export async function createCareerContent(
  input: CareerContentInput,
  actorId: string
): Promise<CareerContent> {
  return prisma.careerContent.create({
    data: {
      kind: input.kind,
      topic: input.topic,
      title: input.title,
      body: input.body,
      extra: input.extra ?? null,
      note: input.note ?? null,
      sortOrder: input.sortOrder ?? 0,
      status: CareerContentStatus.DRAFT,
      createdById: actorId,
      updatedById: actorId,
    },
  });
}

/** Edit a row. An approved row stays approved: staff own what they change. */
export async function updateCareerContent(
  id: string,
  input: Partial<CareerContentInput>,
  actorId: string
): Promise<CareerContent> {
  const row = await prisma.careerContent.findUnique({ where: { id }, select: { id: true } });
  if (!row) throw new AppError('Content not found', 404);
  return prisma.careerContent.update({
    where: { id },
    data: {
      ...(input.kind !== undefined ? { kind: input.kind } : {}),
      ...(input.topic !== undefined ? { topic: input.topic } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.body !== undefined ? { body: input.body } : {}),
      ...(input.extra !== undefined ? { extra: input.extra } : {}),
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      updatedById: actorId,
    },
  });
}

/**
 * Approve (candidates see it), archive, or take back to a draft. Only rows
 * not already in that status change (28 Nov 2026): a bulk approve over a
 * whole list keeps who approved the approved ones and when, and the count
 * says what changed.
 */
export async function setCareerContentStatus(
  ids: string[],
  status: CareerContentStatus,
  actorId: string
): Promise<number> {
  const res = await prisma.careerContent.updateMany({
    where: { id: { in: ids }, status: { not: status } },
    data: {
      status,
      updatedById: actorId,
      ...(status === CareerContentStatus.APPROVED
        ? { approvedAt: new Date(), approvedById: actorId }
        : { approvedAt: null, approvedById: null }),
    },
  });
  return res.count;
}

export async function deleteCareerContent(id: string): Promise<void> {
  const row = await prisma.careerContent.findUnique({
    where: { id },
    select: { status: true },
  });
  if (!row) throw new AppError('Content not found', 404);
  if (row.status === CareerContentStatus.APPROVED) {
    throw new AppError('Take it back to a draft or archive it before deleting', 409);
  }
  await prisma.careerContent.delete({ where: { id } });
}

/**
 * Add Hire Adda's drafted briefs and questions as drafts, skipping any whose
 * kind, topic and title are already there (whatever their status), so it
 * can be run again after new drafts are written.
 */
export async function loadCareerContentDrafts(
  actorId: string
): Promise<{ added: number; skipped: number }> {
  const [{ PROJECT_BRIEF_DRAFTS }, { INTERVIEW_QUESTION_DRAFTS }] = await Promise.all([
    import('../data/career-content/project-briefs'),
    import('../data/career-content/interview-questions'),
  ]);
  const drafts: Prisma.CareerContentCreateManyInput[] = [
    ...PROJECT_BRIEF_DRAFTS.map((d, i) => ({
      kind: CareerContentKind.PROJECT_BRIEF,
      topic: d.skill,
      title: d.title,
      body: [d.brief, '', ...d.steps.map((step, n) => `${n + 1}. ${step}`)].join('\n'),
      extra: d.resumeLine,
      note: d.timeNeeded,
      sortOrder: i,
    })),
    ...INTERVIEW_QUESTION_DRAFTS.map((d, i) => ({
      kind: CareerContentKind.INTERVIEW_QUESTION,
      topic: d.family,
      title: d.question,
      body: d.howToAnswer,
      extra: d.whyAsked,
      sortOrder: i,
    })),
  ];
  const existing = await prisma.careerContent.findMany({
    select: { kind: true, topic: true, title: true },
  });
  const have = new Set(existing.map((e) => `${e.kind}|${e.topic}|${e.title}`));
  const fresh = drafts
    .filter((d) => !have.has(`${d.kind}|${d.topic}|${d.title}`))
    .map((d) => ({
      ...d,
      status: CareerContentStatus.DRAFT,
      createdById: actorId,
      updatedById: actorId,
    }));
  if (fresh.length) await prisma.careerContent.createMany({ data: fresh });
  return { added: fresh.length, skipped: drafts.length - fresh.length };
}

// ── Candidates ────────────────────────────────────────────────────────

export interface ProjectBrief {
  skill: string;
  title: string;
  body: string;
  resumeLine: string | null;
  timeNeeded: string | null;
}

/**
 * The approved project brief for each of these skills (FP2), by the skill as
 * asked: matched by skill key, so "MS Excel" finds the Excel brief. Null
 * without the fresher toolkit, or with briefs switched off.
 */
export async function projectBriefsFor(
  userId: string,
  skills: string[]
): Promise<Record<string, ProjectBrief> | null> {
  if (!(await stageFeatureOn('projectBriefs'))) return null;
  if (!(await holdsStageFeature(userId, 'fresherToolkit'))) return null;
  const wanted = new Map<string, string>();
  for (const s of skills.slice(0, 20)) {
    const key = skillKey(s);
    if (key) wanted.set(key, s);
  }
  if (!wanted.size) return {};
  const rows = await prisma.careerContent.findMany({
    where: { kind: CareerContentKind.PROJECT_BRIEF, status: CareerContentStatus.APPROVED },
    orderBy: [{ sortOrder: 'asc' }],
  });
  const out: Record<string, ProjectBrief> = {};
  for (const r of rows) {
    const asked = wanted.get(skillKey(r.topic));
    if (!asked || out[asked]) continue;
    out[asked] = {
      skill: r.topic,
      title: r.title,
      body: r.body,
      resumeLine: r.extra,
      timeNeeded: r.note,
    };
  }
  return out;
}

/** Whether there's an interview prep area to tell people about: switched on, with approved questions */
export async function interviewQuestionsReady(): Promise<boolean> {
  if (!(await stageFeatureOn('interviewPrep'))) return false;
  const one = await prisma.careerContent.findFirst({
    where: { kind: CareerContentKind.INTERVIEW_QUESTION, status: CareerContentStatus.APPROVED },
    select: { id: true },
  });
  return one !== null;
}

export interface InterviewPrep {
  enabled: boolean;
  /** It's for a first job: an experienced candidate gets nothing of it, and no offer */
  fresher: boolean;
  /** A fresher without the toolkit: what it holds, nothing of it */
  locked: boolean;
  /** Their role family, from the role they want (else none) */
  family: string | null;
  families: Array<{ key: string; label: string; count: number }>;
  hrRound: Array<{ id: string; question: string; whyAsked: string | null; howToAnswer: string }>;
  roleQuestions: Array<{
    id: string;
    question: string;
    whyAsked: string | null;
    howToAnswer: string;
  }>;
  /** "Tell me about yourself", filled from their profile; the parts it lacks are said */
  intro: { text: string; missing: string[] } | null;
}

type Entry = Record<string, unknown>;
const list = (v: unknown): Entry[] =>
  Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Entry[]) : [];
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The first clause of a description, for one line of the intro. */
function firstClause(text: string | null): string | null {
  if (!text) return null;
  const clean = text
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const cut = clean.split(/(?<=[.;!?])\s/)[0] ?? clean;
  const short = cut.length > 140 ? `${cut.slice(0, 137).trimEnd()}…` : cut;
  return short.replace(/[.;!?]+$/, '');
}

/**
 * "Tell me about yourself", for a first interview: who they are, what they
 * studied, a project, an internship, their skills, and what they want next,
 * each only from what their profile says. A frame to say in their own words.
 */
export function introFromProfile(p: {
  firstName: string | null;
  education: unknown;
  projects: unknown;
  experience: unknown;
  skills: string[];
  role: string | null;
}): { text: string; missing: string[] } {
  const missing: string[] = [];
  const parts: string[] = [];
  parts.push(p.firstName ? `I’m ${p.firstName}.` : 'I’m [your name].');

  const edu = list(p.education)
    .map((e) => ({
      degree: str(e.degree),
      field: str(e.field) ?? str(e.fieldOfStudy) ?? str(e.specialization),
      institution: str(e.institution),
      end: str(e.endDate),
    }))
    .sort((a, b) => (b.end ?? '').localeCompare(a.end ?? ''))[0];
  if (edu?.degree) {
    const { graduationYear, studying } = educationTimeline(p.education);
    const what = [edu.degree, edu.field ? `in ${edu.field}` : null].filter(Boolean).join(' ');
    const where = edu.institution ? ` from ${edu.institution}` : '';
    parts.push(
      studying
        ? `I’m in my final stage of a ${what}${where}${graduationYear ? `, finishing in ${graduationYear}` : ''}.`
        : `I completed a ${what}${where}${graduationYear ? ` in ${graduationYear}` : ''}.`
    );
  } else {
    missing.push('your degree');
  }

  const project = list(p.projects)[0];
  if (project && str(project.name)) {
    const about = firstClause(str(project.description));
    parts.push(
      `In college I built ${str(project.name)}${about ? `: ${about.charAt(0).toLowerCase()}${about.slice(1)}` : ''}.`
    );
  } else {
    missing.push('a project');
  }

  const internship = list(p.experience).find((e) =>
    /\bintern(?:ship)?\b/i.test(String(e.role ?? e.title ?? ''))
  );
  if (internship && str(internship.company)) {
    const did = firstClause(str(internship.description));
    parts.push(
      `I interned at ${str(internship.company)}${str(internship.role) ? ` as ${str(internship.role)}` : ''}${
        did ? `, where I ${did.charAt(0).toLowerCase()}${did.slice(1)}` : ''
      }.`
    );
  } else {
    missing.push('an internship');
  }

  if (p.skills.length) {
    const top = p.skills.slice(0, 3);
    const said =
      top.length > 1 ? `${top.slice(0, -1).join(', ')} and ${top[top.length - 1]}` : top[0];
    parts.push(`I’m comfortable with ${said}.`);
  } else {
    missing.push('your skills');
  }

  parts.push(
    p.role
      ? `I’m looking for a ${p.role} role where I can [what you want to learn or do there].`
      : 'I’m looking for a role where I can [what you want to learn or do].'
  );
  if (!p.role) missing.push('the role you want');
  return { text: parts.join(' '), missing };
}

function asQuestion(r: CareerContent) {
  return { id: r.id, question: r.title, whyAsked: r.extra, howToAnswer: r.body };
}

/**
 * Interview prep for a first job: freshers with the toolkit. Until 30 Nov
 * 2026 the career stage wasn't checked, and experienced candidates were
 * offered the fresher toolkit for it.
 */
export async function interviewPrep(
  userId: string,
  familyAsked?: string | null
): Promise<InterviewPrep> {
  const empty: InterviewPrep = {
    enabled: true,
    fresher: true,
    locked: false,
    family: null,
    families: [],
    hrRound: [],
    roleQuestions: [],
    intro: null,
  };
  const [on, profile] = await Promise.all([
    stageFeatureOn('interviewPrep'),
    prisma.candidateProfile.findUnique({
      where: { userId },
      select: {
        education: true,
        projects: true,
        experience: true,
        skills: true,
        preferredRoleCategories: true,
        currentRole: true,
        headline: true,
        experienceLevel: true,
        experienceYears: true,
        totalExperienceMonths: true,
        workStatus: true,
        hasCareerBreak: true,
        user: { select: { firstName: true } },
      },
    }),
  ]);
  // The stage comes before the plan, so nobody is told to buy what isn't for them
  const fresher = careerStage(profile ?? {}).stage === 'FRESHER';
  if (!on) return { ...empty, fresher, enabled: false };
  if (!fresher) return { ...empty, fresher };
  if (!(await holdsStageFeature(userId, 'fresherToolkit'))) return { ...empty, locked: true };

  const rows = await prisma.careerContent.findMany({
    where: { kind: CareerContentKind.INTERVIEW_QUESTION, status: CareerContentStatus.APPROVED },
    orderBy: [{ topic: 'asc' }, { sortOrder: 'asc' }],
  });
  const role =
    str(profile?.preferredRoleCategories?.[0]) ??
    str(profile?.currentRole) ??
    str(profile?.headline);
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.topic, (counts.get(r.topic) ?? 0) + 1);
  const theirs = role ? (familiesOf(role).find((f) => counts.has(f)) ?? null) : null;
  const family =
    familyAsked && familyAsked !== 'hr-round' && counts.has(familyAsked) ? familyAsked : theirs;

  return {
    enabled: true,
    fresher,
    locked: false,
    family,
    families: [...counts.entries()]
      .filter(([key]) => key !== 'hr-round')
      .map(([key, count]) => ({ key, label: ROLE_FAMILY_LABELS[key] ?? key, count }))
      .sort((a, b) => a.label.localeCompare(b.label)),
    hrRound: rows.filter((r) => r.topic === 'hr-round').map(asQuestion),
    roleQuestions: family ? rows.filter((r) => r.topic === family).map(asQuestion) : [],
    intro: profile
      ? introFromProfile({
          firstName: profile.user?.firstName ?? null,
          education: profile.education,
          projects: profile.projects,
          experience: profile.experience,
          skills: profile.skills ?? [],
          role,
        })
      : null,
  };
}
