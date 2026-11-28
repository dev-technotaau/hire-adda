/**
 * Funnel steps and form results (conversion tracking, 12 Nov 2026): where
 * people leave sign-up, onboarding, posting a job and checkout, and which
 * forms fail or are left unfinished. Read at /super-admin/conversions →
 * Funnels and Forms; the funnels and their steps are listed in
 * backend src/tracking/catalog.ts.
 *
 *   useFunnelStep('register_candidate', step);            // each step shown
 *   trackFunnelStep('checkout', 'payment');                // a moment, once
 *   formSucceeded('contact');  formFailed('contact', 'VALIDATION_ERROR');
 *
 * A step is counted once per page load, however often it re-renders. Form
 * starts, sends and abandons are seen by components/analytics/AutoTracker
 * on any <form>; a form named with `data-track-form="<id>"` is counted
 * under that id and only counts as done when the page says so here.
 */
import { useEffect } from 'react';
import { analytics } from './track';
import { formState } from './form-state';

export type FunnelId =
  | 'register'
  | 'register_candidate'
  | 'register_employer'
  | 'login'
  | 'onboarding_candidate'
  | 'onboarding_employer'
  | 'job_post'
  | 'checkout'
  | 'company_claim';

/** Steps already counted in this page load */
const seen = new Set<string>();

/** Count a funnel step (once per page load unless `again`) */
export function trackFunnelStep(
  funnel: FunnelId,
  step: string,
  opts: { index?: number; again?: boolean; props?: Record<string, string | number | boolean> } = {},
): void {
  if (typeof window === 'undefined' || !step) return;
  const key = `${funnel}:${step}`;
  if (seen.has(key) && !opts.again) return;
  seen.add(key);
  analytics.track(
    { name: 'funnel_step', props: opts.props ?? {} },
    { subject: funnel, step, stepIndex: opts.index },
  );
}

/** Count each step a wizard shows, as it shows it */
export function useFunnelStep(
  funnel: FunnelId,
  step: string | null | undefined,
  opts: {
    index?: number;
    enabled?: boolean;
    /** One flat value the step carries, never personal data (the candidate's stage) */
    stage?: string;
  } = {},
): void {
  const { index, enabled = true, stage } = opts;
  useEffect(() => {
    if (!enabled || !step) return;
    trackFunnelStep(funnel, step, { index, ...(stage ? { props: { stage } } : {}) });
  }, [funnel, step, index, enabled, stage]);
}

/** Begin a funnel afresh (e.g. a second sign-up in the same page load) */
export function resetFunnel(funnel: FunnelId): void {
  for (const key of [...seen]) if (key.startsWith(`${funnel}:`)) seen.delete(key);
}

/** The form went through: counted, and not "left unfinished" */
export function formSucceeded(
  formId: string,
  props: Record<string, string | number | boolean> = {},
): void {
  const state = formState(formId);
  state.succeeded = true;
  analytics.track(
    {
      name: 'form_success',
      props: {
        ...props,
        ...(state.startedAt ? { ms: Math.round(performance.now() - state.startedAt) } : {}),
      },
    },
    { subject: formId },
  );
}

/**
 * The form was refused: by the page's checks (`VALIDATION`), or by the
 * server (its error code). Never the message, which can quote what was typed.
 */
export function formFailed(
  formId: string,
  code: string,
  props: Record<string, string | number | boolean> = {},
): void {
  formState(formId).errors += 1;
  analytics.track(
    {
      name: 'form_error',
      props: { ...props, code: String(code || 'UNKNOWN').slice(0, 60) },
    },
    { subject: formId },
  );
}

/** The error code of a failed request, for formFailed */
export function errorCodeOf(error: unknown): string {
  const e = error as {
    code?: unknown;
    response?: { status?: number; data?: { code?: unknown; error?: { code?: unknown } } };
    status?: unknown;
  };
  const code =
    e?.response?.data?.code ??
    e?.response?.data?.error?.code ??
    e?.code ??
    e?.response?.status ??
    e?.status;
  return typeof code === 'string' || typeof code === 'number' ? String(code) : 'UNKNOWN';
}
