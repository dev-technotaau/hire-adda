'use client';

/**
 * Two one-step prompts for an employed candidate (27 Nov 2026;
 * docs/candidate-career-stage/STAGE-FEATURES.md E2 and E4):
 *  - "Keep your search from {employer}": their profile hidden from their
 *    current employer in one click (the "Hide from these companies" list,
 *    which CV search, matching and shortlists already honour);
 *  - "Serving your notice? Say so": with the last working day, which
 *    employers hiring soon look for.
 * Each can be put off; that choice is kept in this browser only.
 */

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CalendarClock, EyeOff, X } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import DatePicker from '@/components/ui/DatePicker';
import { showToast } from '@/components/ui/Toast';
import { QUERY_KEYS } from '@/constants/config';
import { candidateService } from '@/services/candidate.service';

const LATER_KEY = 'ha:stage-prompts:later';

function readLater(): Record<string, string> {
  try {
    return JSON.parse(window.localStorage.getItem(LATER_KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

/** Put off for 30 days */
function isPutOff(key: string): boolean {
  if (typeof window === 'undefined') return false;
  const at = readLater()[key];
  return Boolean(at) && Date.now() - new Date(at).getTime() < 30 * 86_400_000;
}

function putOff(key: string) {
  try {
    const all = readLater();
    all[key] = new Date().toISOString();
    window.localStorage.setItem(LATER_KEY, JSON.stringify(all));
  } catch {
    // the prompt just shows again
  }
}

/** What these prompts change, not all that's under the profile's key: the coach reads jobs */
function useRefresh() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.PROFILE, exact: true }),
      qc.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.STAGE_INSIGHTS }),
      qc.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.STAGE_ALERTS }),
      qc.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.COMPLETENESS }),
    ]);
}

function Later({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Not now"
      className="cursor-pointer rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
    >
      <X className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

export function HideFromEmployerPrompt({
  company,
  blockedCompanies,
}: {
  company: string;
  blockedCompanies: string[];
}) {
  const refresh = useRefresh();
  const key = `hide:${company.toLowerCase()}`;
  const [hidden, setHidden] = useState(() => isPutOff(key));
  const [busy, setBusy] = useState(false);
  if (hidden) return null;
  async function hide() {
    setBusy(true);
    try {
      await candidateService.updateProfile({
        blockedCompanies: [...new Set([...blockedCompanies, company])],
      });
      showToast.success(`${company} can no longer find or see your profile`);
      await refresh();
    } catch {
      showToast.error('Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100">
          <EyeOff className="h-4 w-4 text-slate-700" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-[var(--text)]">Keep your search from {company}</h3>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Hide your profile from {company}: its recruiters won’t find you in a search, a match or
            a shortlist. Everyone else still can. Undo it any time in Career preferences.
          </p>
          <div className="mt-3">
            <Button size="sm" variant="outline" isLoading={busy} onClick={hide}>
              Hide my profile from {company}
            </Button>
          </div>
        </div>
        <Later
          onClick={() => {
            putOff(key);
            setHidden(true);
          }}
        />
      </div>
    </Card>
  );
}

export function ServingNoticePrompt({ missingDayOnly }: { missingDayOnly: boolean }) {
  const refresh = useRefresh();
  const key = missingDayOnly ? 'notice-day' : 'notice';
  const [hidden, setHidden] = useState(() => isPutOff(key));
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState(false);
  if (hidden) return null;
  async function save() {
    if (!day) {
      showToast.error('Choose your last working day');
      return;
    }
    setBusy(true);
    try {
      await candidateService.updateProfile({ servingNoticePeriod: true, lastWorkingDay: day });
      showToast.success('Saved: employers see you’re serving notice, and your last day');
      await refresh();
    } catch {
      showToast.error('Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50">
          <CalendarClock className="h-4 w-4 text-amber-700" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-[var(--text)]">
            {missingDayOnly ? 'When is your last working day?' : 'Serving your notice? Say so'}
          </h3>
          <p className="mt-0.5 text-sm text-[var(--text-secondary)]">
            Employers who need someone soon look for candidates serving notice, and jobs that take
            your notice period count the days left from your last working day.
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <div className="w-48">
              <DatePicker
                value={day}
                onChange={setDay}
                placeholder="Last working day"
                inputSize="sm"
              />
            </div>
            <Button size="sm" isLoading={busy} onClick={save}>
              {missingDayOnly ? 'Save' : 'I’m serving notice'}
            </Button>
          </div>
        </div>
        <Later
          onClick={() => {
            putOff(key);
            setHidden(true);
          }}
        />
      </div>
    </Card>
  );
}
