'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  GraduationCap,
  House,
  IndianRupee,
  MapPin,
  NotebookPen,
  type LucideIcon,
} from 'lucide-react';
import PlacePicker from '@/components/search/PlacePicker';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { QUERY_KEYS } from '@/constants/config';
import { ROUTES } from '@/constants/routes';
import { errorMessage } from '@/lib/api';
import { errorCodeOf, formFailed, formSucceeded } from '@/lib/analytics/funnel';
import { candidateService } from '@/services/candidate.service';
import type { CandidateProfile } from '@/types/candidate';
import { alertFor, goalAmong, GOALS, goalsFor, type GoalDetails, type GoalKey } from './goals';
import SeasonCard from './SeasonCard';
import { useWinter } from './season';

const ICONS: Record<GoalKey, LucideIcon> = {
  FIRST_JOB: GraduationCap,
  INTERNSHIP: NotebookPen,
  NEW_JOB: Briefcase,
  BETTER_PAY: IndianRupee,
  WORK_FROM_HOME: House,
  NEAR_HOME: MapPin,
};

const LAKH = 100_000;
const PAY_STEPS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50];
const PAY_OPTIONS = PAY_STEPS.map((lakhs) => ({
  value: String(lakhs * LAKH),
  label: `₹${lakhs} lakh a year or more`,
}));

type Known = Pick<
  CandidateProfile,
  | 'currentRole'
  | 'preferredLocations'
  | 'city'
  | 'currSalary'
  | 'expectedSalaryMin'
  | 'salaryCurrency'
>;

/** What their profile already says */
function startWith(key: GoalKey, profile: Partial<Known> | null | undefined): GoalDetails {
  const places = key === 'NEAR_HOME' ? [profile?.city] : (profile?.preferredLocations ?? []);
  // The pay they hope for, or the next step above what they earn; in rupees only
  const rupees = (profile?.salaryCurrency ?? 'INR') === 'INR';
  const hoped = rupees
    ? Number(profile?.expectedSalaryMin ?? 0) || Number(profile?.currSalary ?? 0) + 1
    : 0;
  const step = PAY_STEPS.find((lakhs) => lakhs * LAKH >= hoped) ?? PAY_STEPS.at(-1)!;
  return {
    role: profile?.currentRole ?? '',
    location: places
      .filter((place): place is string => !!place)
      .slice(0, 3)
      .join('|'),
    place: '',
    pay: hoped > 1 ? String(step * LAKH) : '',
  };
}

/**
 * On the candidate's dashboard until the end of January: what they want from
 * the year, turned into a daily job alert (goals.ts).
 */
export default function GoalCard({
  profile,
  fresher,
}: {
  profile?: Partial<Known> | null;
  fresher: boolean;
}) {
  const winter = useWinter();
  const id = useId();
  const queryClient = useQueryClient();
  const [picked, setPicked] = useState<GoalKey | null>(null);
  const [changes, setChanges] = useState(false);
  const [details, setDetails] = useState<GoalDetails>(() => startWith('NEW_JOB', null));
  const [missing, setMissing] = useState(false);

  const { data, isSuccess } = useQuery({
    queryKey: QUERY_KEYS.CANDIDATES.JOB_ALERTS,
    queryFn: () => candidateService.getJobAlerts(),
    enabled: winter,
  });
  const goal = goalAmong(data?.data ?? []);

  const save = useMutation({
    mutationFn: async (request: NonNullable<ReturnType<typeof alertFor>>) =>
      goal
        ? candidateService.updateJobAlert(goal.alert.id, { ...request, isActive: true })
        : candidateService.createJobAlert(request),
    onSuccess: async () => {
      formSucceeded('job_alert');
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.CANDIDATES.JOB_ALERTS });
      setPicked(null);
      setChanges(false);
    },
    onError: (err) => formFailed('job_alert', errorCodeOf(err)),
  });

  // Nothing until their alerts are read: the card must not ask someone who has a goal
  if (!winter || !isSuccess) return null;

  const pick = (key: GoalKey) => {
    setPicked(key);
    setMissing(false);
    setDetails(startWith(key, profile));
    save.reset();
  };
  const submit = () => {
    const request = picked && alertFor(picked, details);
    setMissing(!request);
    if (request) save.mutate(request);
    else formFailed('job_alert', 'VALIDATION', { step: 'goal' });
  };

  if (picked) {
    const { label, needs } = GOALS[picked];
    return (
      <SeasonCard
        title={`${label} in 2027`}
        text="We’ll look for these jobs every day and send you the new ones."
        area="goal_card"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <div className="grid items-start gap-3 sm:grid-cols-2">
            <Input
              id={`${id}-role`}
              label={needs === 'role' ? 'Job title or skill' : 'Job title or skill (if you like)'}
              placeholder="e.g. Data Analyst"
              value={details.role}
              error={missing && needs === 'role' ? 'Say which job you want' : undefined}
              onChange={(e) => setDetails((was) => ({ ...was, role: e.target.value }))}
            />
            {picked !== 'WORK_FROM_HOME' && (
              <div>
                <PlacePicker
                  scope="jobs"
                  id={`${id}-place`}
                  label={needs === 'place' ? 'Where' : 'Where (if it matters)'}
                  placeholder="City, state or pincode"
                  maxPlaces={3}
                  location={details.location || undefined}
                  place={details.place || undefined}
                  onChange={(next) =>
                    setDetails((was) => ({
                      ...was,
                      location: next.location ?? '',
                      place: next.place ?? '',
                    }))
                  }
                />
                {missing && needs === 'place' && (
                  <p className="text-error mt-1 text-xs">Say where you want to work</p>
                )}
              </div>
            )}
            {needs === 'pay' && (
              <Select
                id={`${id}-pay`}
                label="Pay"
                placeholder="Choose the least you want"
                options={PAY_OPTIONS}
                value={details.pay}
                error={missing ? 'Choose the least you want' : undefined}
                onChange={(pay) => setDetails((was) => ({ ...was, pay }))}
              />
            )}
          </div>
          {save.isError && (
            <p role="alert" className="text-error mt-3 text-sm">
              {errorCodeOf(save.error) === 'MAX_ALERTS_REACHED' ? (
                <>
                  You already have 10 job alerts, the most there can be.{' '}
                  <Link href={ROUTES.CANDIDATE.JOB_ALERTS} className="font-semibold underline">
                    Delete one
                  </Link>{' '}
                  to set this goal.
                </>
              ) : (
                errorMessage(save.error, 'We couldn’t save your goal. Please try again.')
              )}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" isLoading={save.isPending} data-track-cta="goal_set">
              Set my goal
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPicked(null)}
              leftIcon={<ArrowLeft className="h-4 w-4" />}
            >
              Other goals
            </Button>
          </div>
        </form>
      </SeasonCard>
    );
  }

  if (goal && !changes) {
    const paused = !goal.alert.isActive || goal.alert.frequency === 'OFF';
    // What the alert has found since they last looked. Asking for its jobs here
    // would count as looking, and clear the count on the Job Alerts page.
    const fresh = goal.alert.newMatchCount;
    return (
      <SeasonCard
        title={`Your goal for 2027: ${goal.label}`}
        text={
          paused
            ? 'Its job alert is paused.'
            : fresh > 0
              ? `${fresh.toLocaleString('en-IN')} new ${fresh === 1 ? 'job' : 'jobs'} for it since you last looked.`
              : 'We look for it every day and send you the new jobs.'
        }
        cheers={save.isSuccess}
        area="goal_card"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`${ROUTES.CANDIDATE.JOB_ALERTS}${paused ? '' : `?matches=${goal.alert.id}`}`}
              data-track-cta="goal_jobs"
            >
              <Button size="sm" rightIcon={<ArrowRight className="h-4 w-4" />}>
                {paused ? 'Turn it on' : 'See the jobs'}
              </Button>
            </Link>
            <Button variant="ghost" size="sm" onClick={() => setChanges(true)}>
              Change
            </Button>
          </div>
        }
      />
    );
  }

  return (
    <SeasonCard
      title="What’s your goal for 2027?"
      text="Pick one, and we’ll send you new jobs for it."
      area="goal_card"
    >
      <div className="flex flex-wrap gap-2">
        {goalsFor(fresher).map((key) => {
          const Icon = ICONS[key];
          return (
            <button
              key={key}
              type="button"
              onClick={() => pick(key)}
              data-track-cta={`goal_${key.toLowerCase()}`}
              className="text-primary-dark hover:border-primary hover:bg-primary-50 inline-flex min-h-10 items-center gap-2 rounded-full border border-[#bcd3f2] bg-white px-4 py-2 text-sm font-semibold shadow-sm transition-colors focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:outline-none"
            >
              <Icon className="text-primary h-4 w-4" aria-hidden="true" />
              {GOALS[key].label}
            </button>
          );
        })}
        {goal && (
          <Button variant="ghost" size="sm" onClick={() => setChanges(false)}>
            Keep “{goal.label}”
          </Button>
        )}
      </div>
    </SeasonCard>
  );
}
