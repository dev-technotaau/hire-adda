/**
 * What this page load knows about each form (shared by
 * components/analytics/AutoTracker and lib/analytics/funnel.ts): when it was
 * started, sent, refused, and whether it went through. Never a value typed.
 */
export interface FormState {
  /** performance.now() at the first thing typed or picked */
  startedAt: number | null;
  submits: number;
  errors: number;
  succeeded: boolean;
  /** The last field's name (its name, never its value) */
  lastField: string | null;
  /** Named by the page (`data-track-form`): done only when the page says so */
  managed: boolean;
  /** Left-unfinished already reported */
  abandoned: boolean;
}

const forms = new Map<string, FormState>();

export function formState(formId: string): FormState {
  let state = forms.get(formId);
  if (!state) {
    state = {
      startedAt: null,
      submits: 0,
      errors: 0,
      succeeded: false,
      lastField: null,
      managed: false,
      abandoned: false,
    };
    forms.set(formId, state);
  }
  return state;
}

/** Every form touched on this page */
export function allFormStates(): [string, FormState][] {
  return [...forms.entries()];
}

/** A new page: start counting afresh */
export function clearFormStates(): void {
  forms.clear();
}
