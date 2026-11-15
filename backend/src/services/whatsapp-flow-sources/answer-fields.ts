import { prisma } from '../../config/prisma';
import type { FlowAnswerOverride } from '../whatsapp-flow-answers';
import { STATUS_TEXT } from './application-status.design';
import type { FlowAnswerFieldSpec } from './types';

/**
 * The ready-made forms' answers in words: a submitted job id reads as the job's
 * title, an application id as the job and its stage, a plan id as the plan.
 * One query per kind for a whole page of submissions, never one per row.
 */

type LookupKind = NonNullable<FlowAnswerFieldSpec['lookup']>;

const ID = /^[A-Za-z0-9-]{8,64}$/;

/** What an id that no longer resolves reads as. */
const GONE: Record<LookupKind, string> = {
  job: 'A job no longer on Hire Adda',
  application: 'An application no longer on record',
  plan: 'A plan no longer offered',
};

const hasOwn = (obj: Record<string, string> | undefined, key: string) =>
  !!obj && Object.prototype.hasOwnProperty.call(obj, key);

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

async function namesFor(kind: LookupKind, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  if (kind === 'job') {
    const jobs = await prisma.jobPost.findMany({
      where: { id: { in: ids } },
      select: { id: true, title: true },
    });
    return new Map(jobs.map((j) => [j.id, j.title]));
  }
  if (kind === 'application') {
    const applications = await prisma.jobApplication.findMany({
      where: { id: { in: ids } },
      select: { id: true, status: true, job: { select: { title: true } } },
    });
    return new Map(
      applications.map((a) => [
        a.id,
        `${a.job?.title ?? 'A job'} · ${STATUS_TEXT[a.status]?.label ?? 'In progress'}`,
      ])
    );
  }
  const plans = await prisma.plan.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
  });
  return new Map(plans.map((p) => [p.id, p.name]));
}

/** Display overrides for each row, in order (empty for a form with no spec). */
export async function resolveAnswerOverrides(
  rows: Array<{ spec?: Record<string, FlowAnswerFieldSpec>; answers: unknown }>
): Promise<Array<Record<string, FlowAnswerOverride>>> {
  const wanted: Record<LookupKind, Set<string>> = {
    job: new Set(),
    application: new Set(),
    plan: new Set(),
  };
  for (const { spec, answers } of rows) {
    if (!spec || !isObj(answers)) continue;
    for (const [key, field] of Object.entries(spec)) {
      const value = answers[key];
      if (
        field.lookup &&
        typeof value === 'string' &&
        ID.test(value) &&
        !hasOwn(field.values, value)
      ) {
        wanted[field.lookup].add(value);
      }
    }
  }
  const [job, application, plan] = await Promise.all([
    namesFor('job', [...wanted.job]),
    namesFor('application', [...wanted.application]),
    namesFor('plan', [...wanted.plan]),
  ]);
  const names: Record<LookupKind, Map<string, string>> = { job, application, plan };

  return rows.map(({ spec, answers }) => {
    if (!spec) return {};
    const out: Record<string, FlowAnswerOverride> = {};
    for (const [key, field] of Object.entries(spec)) {
      const values: Record<string, string> = { ...(field.values ?? {}) };
      const value = isObj(answers) ? answers[key] : undefined;
      if (field.lookup && typeof value === 'string' && value && !hasOwn(values, value)) {
        values[value] = names[field.lookup].get(value) ?? GONE[field.lookup];
      }
      out[key] = { ...(field.label ? { label: field.label } : {}), values };
    }
    return out;
  });
}
