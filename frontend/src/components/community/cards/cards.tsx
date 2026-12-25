'use client';

import { useId, type ReactNode } from 'react';
import { CheckCircle2, Crown } from 'lucide-react';
import BrandIcon from '@/components/common/BrandIcon';
import CandidatePremiumCard, {
  leadingFeatures,
  validityOf,
} from '@/components/job-search/CandidatePremiumCard';
import { ROUTES } from '@/constants/routes';
import { WHATSAPP_CHANNEL_URL } from '@/constants/seo';
import type { FacetValue, FeedFilters } from '@/lib/community/api';
import type { CardName } from '@/lib/community/card-looks';
import { choicesFor, walkInsThisWeek, type CardFacts } from '@/lib/community/cards';
import { feedHref, NO_FILTERS } from '@/lib/community/feed-state';
import { withRedirect } from '@/lib/safe-redirect';
import { formatPaise, type Plan } from '@/types/billing';
import { bestLonger, priceFor } from '@/lib/plan-terms';
import { SavingPill } from '@/components/billing/plan-terms/SavingBadge';
import { choiceName } from '../feed/filter-names';
import {
  AlertsArt,
  AnonymousArt,
  ChannelArt,
  FakeJobsArt,
  HiringArt,
  InterviewArt,
  OpenJobsArt,
  PayArt,
  PopularArt,
  ResumeArt,
  StandOutArt,
  WalkInArt,
  WorkPlacesArt,
} from './art';
import CardFrame, { CardActions, CardButton, CardChoice, CardLink, CardText } from './CardFrame';
import FeedbackCard from './FeedbackCard';

/**
 * What each of the feed's cards says and opens (docs/community-feed/PLAN.md
 * 5.10). Who sees which is in lib/community/cards.ts. They only promise what
 * the site really does, and plans come from the live ones.
 *
 * A card that needs an account sends guests to sign up or log in, and from
 * there to the page it's about.
 */

export interface CardProps {
  where: 'rail' | 'between';
  facts: CardFacts;
  /** The Premium plan on sale */
  plan: Plan | null;
  /** On the feed: show posts that match. Elsewhere, cards link to the feed. */
  onApply?: (filters: FeedFilters) => void;
  /** Between posts: hide it for the rest of the visit */
  onHide?: () => void;
  /** It has been answered */
  onDone?: () => void;
}

const { AUTH, BILLING, CANDIDATE, EMPLOYER, PUBLIC } = ROUTES;

/** "community_rail_resume": where a click was, and on which card */
const clicksOn = ({ where }: CardProps, name: string) => `community_${where}_${name}`;

/** A guest's two ways in, to the same page */
function SignUpOrLogIn({
  page,
  button,
  track,
  employer = false,
}: {
  page: string;
  button: string;
  track: string;
  employer?: boolean;
}) {
  return (
    <CardActions>
      <CardButton
        href={withRedirect(employer ? AUTH.REGISTER_EMPLOYER : AUTH.REGISTER_CANDIDATE, page)}
        track={`${track}_signup`}
      >
        {button}
      </CardButton>
      <CardLink
        href={withRedirect(employer ? AUTH.LOGIN_EMPLOYER : AUTH.LOGIN_CANDIDATE, page)}
        track={`${track}_login`}
      >
        Log in
      </CardLink>
    </CardActions>
  );
}

function AlertsCard(props: CardProps) {
  return (
    <CardFrame
      name="alerts"
      art={AlertsArt}
      label="Free job alerts"
      title="Get new jobs by email"
      onHide={props.onHide}
    >
      <CardText>
        Tell us what kind of job you want, and we’ll email you new ones that match. It’s free, and
        you can stop at any time.
      </CardText>
      <SignUpOrLogIn
        page={CANDIDATE.JOB_ALERTS}
        button="Sign up free"
        track={clicksOn(props, 'alerts')}
      />
    </CardFrame>
  );
}

/** In the rail, the same card as on /jobs. Between posts, a wide one. */
function PremiumCard({ where, plan, onHide }: CardProps) {
  if (where === 'rail') return <CandidatePremiumCard />;
  if (!plan) return null;
  const validity = validityOf(plan);
  const longer = bestLonger(plan);
  return (
    <CardFrame
      name="premium"
      art={StandOutArt}
      label={plan.badgeText || 'Premium'}
      title="Stand out to recruiters"
      onHide={onHide}
    >
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-[var(--card-text)]">
        <span className="text-2xl font-extrabold text-[var(--card-heading)]">
          {formatPaise(plan.basePricePaise, plan.currency)}
        </span>
        {validity && <span>{validity}</span>}
        {plan.gstInclusive && plan.gstRatePercent > 0 && <span>(GST included)</span>}
      </p>
      {longer && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--card-text)]">
          <span>or {priceFor(longer, plan.currency)}</span>
          <SavingPill percent={longer.savingPercent} />
        </p>
      )}
      <ul className="grid grid-cols-1 gap-x-5 gap-y-2 @xl:grid-cols-2">
        {leadingFeatures(plan).map((feature) => (
          <li key={feature.key} className="flex items-start gap-2 text-sm text-[var(--card-text)]">
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--card-label)]"
              aria-hidden="true"
            />
            <span className="min-w-0 [overflow-wrap:anywhere]">{feature.label}</span>
          </li>
        ))}
      </ul>
      <CardActions>
        <CardButton
          href={`/pricing/${encodeURIComponent(plan.slug)}`}
          track="community_between_premium"
        >
          <Crown className="h-4 w-4 shrink-0" aria-hidden="true" />
          Get {plan.name}
        </CardButton>
        <CardLink href={BILLING.PRICING_CANDIDATE} track="community_between_premium_compare">
          See everything it includes
        </CardLink>
      </CardActions>
    </CardFrame>
  );
}

function ResumeCard(props: CardProps) {
  const track = clicksOn(props, 'resume');
  return (
    <CardFrame
      name="resume"
      art={ResumeArt}
      label="Resume builder"
      title="Build your resume"
      onHide={props.onHide}
    >
      <CardText>
        Your profile fills it in for you. Choose a template, check the live preview, then download
        the PDF. Some templates are free.
      </CardText>
      {props.facts.viewer.kind === 'guest' ? (
        <SignUpOrLogIn page={CANDIDATE.RESUME_BUILDER} button="Build my resume" track={track} />
      ) : (
        <CardActions>
          <CardButton href={CANDIDATE.RESUME_BUILDER} track={track}>
            Open the resume builder
          </CardButton>
        </CardActions>
      )}
    </CardFrame>
  );
}

function OpenJobsCard(props: CardProps) {
  const { openJobs, viewer } = props.facts;
  const count = openJobs ?? 0;
  return (
    <CardFrame
      name="openJobs"
      art={OpenJobsArt}
      label="Jobs on Hire Adda"
      title={`${count.toLocaleString('en-IN')} open ${count === 1 ? 'job' : 'jobs'}`}
      onHide={props.onHide}
    >
      <CardText>Search by role, city, pay and more, and see each job’s full details.</CardText>
      <CardActions>
        <CardButton
          href={viewer.kind === 'candidate' ? CANDIDATE.JOBS : PUBLIC.JOBS}
          track={clicksOn(props, 'open_jobs')}
        >
          See open jobs
        </CardButton>
      </CardActions>
    </CardFrame>
  );
}

/** A heading, and links to the feed for a few values of one filter */
function PopularList({
  title,
  filter,
  values,
  onApply,
}: {
  title: string;
  filter: 'place' | 'role' | 'tag';
  values: FacetValue[];
  onApply: CardProps['onApply'];
}) {
  const id = useId();
  if (values.length === 0) return null;
  return (
    <div>
      <p id={id} className="text-sm font-semibold text-[var(--card-heading)]">
        {title}
      </p>
      <ul aria-labelledby={id} className="mt-1.5 flex flex-wrap gap-2">
        {values.map(({ value, label }) => {
          const only = { [filter]: [value] };
          const track = `community_popular_${filter}`;
          const name = filter === 'tag' ? `#${label}` : label;
          return (
            <li key={value} className="max-w-full">
              {onApply ? (
                <CardChoice onClick={() => onApply({ ...NO_FILTERS, ...only })} track={track}>
                  {name}
                </CardChoice>
              ) : (
                <CardChoice href={feedHref(only)} track={track}>
                  {name}
                </CardChoice>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const MOST_POPULAR = 5;

function PopularCard({ facts, onApply, onHide }: CardProps) {
  const popular = facts.summary?.popular;
  if (!popular) return null;
  const lists = [
    { title: 'Cities', filter: 'place', values: popular.places },
    { title: 'Roles', filter: 'role', values: popular.roles },
    { title: 'Hashtags', filter: 'tag', values: popular.tags },
  ] as const;
  return (
    <CardFrame
      name="popular"
      art={PopularArt}
      label="On the feed"
      title="Popular now"
      onHide={onHide}
    >
      {lists.map(({ title, filter, values }) => (
        <PopularList
          key={filter}
          title={title}
          filter={filter}
          values={values.slice(0, MOST_POPULAR)}
          onApply={onApply}
        />
      ))}
    </CardFrame>
  );
}

function FakeJobsCard(props: CardProps) {
  return (
    <CardFrame
      name="fakeJobs"
      art={FakeJobsArt}
      label="Stay safe"
      title="How to spot a fake job"
      onHide={props.onHide}
    >
      <CardText>
        A genuine employer never asks you to pay for a job. Learn the other warning signs, and how
        to report a post.
      </CardText>
      <CardActions>
        <CardButton
          href={`${PUBLIC.COMMUNITY_GUIDELINES}#fake-jobs`}
          track={clicksOn(props, 'fake_jobs')}
        >
          See the warning signs
        </CardButton>
      </CardActions>
    </CardFrame>
  );
}

function ChannelCard(props: CardProps) {
  return (
    <CardFrame
      name="channel"
      art={ChannelArt}
      label="WhatsApp channel"
      title="Get job updates on WhatsApp"
      onHide={props.onHide}
    >
      <CardText>Follow the Hire Adda channel for new jobs and hiring updates.</CardText>
      <CardActions>
        <CardButton href={WHATSAPP_CHANNEL_URL} outside track={clicksOn(props, 'channel')}>
          <BrandIcon name="whatsapp" className="h-4 w-4 shrink-0" />
          Join the channel
        </CardButton>
      </CardActions>
    </CardFrame>
  );
}

function HiringCard(props: CardProps) {
  const track = clicksOn(props, 'hiring');
  return (
    <CardFrame
      name="hiring"
      art={HiringArt}
      label="For employers"
      title="Hiring? Post a job"
      onHide={props.onHide}
    >
      <CardText>
        Post a job on Hire Adda, and see how well each person who applies matches it.
      </CardText>
      {props.facts.viewer.kind === 'guest' ? (
        <SignUpOrLogIn employer page={EMPLOYER.POST_JOB} button="Post a job" track={track} />
      ) : (
        <CardActions>
          <CardButton href={EMPLOYER.POST_JOB} track={track}>
            Post a job
          </CardButton>
        </CardActions>
      )}
    </CardFrame>
  );
}

/** Choices that filter the feed in one tap */
function Choices({
  filter,
  values,
  onPick,
}: {
  filter: 'pay' | 'workMode';
  values: FacetValue[];
  onPick: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {values.map((choice) => (
        <CardChoice
          key={choice.value}
          onClick={() => onPick(choice.value)}
          track={`community_filter_${filter}`}
        >
          {choiceName(filter, choice.value, values)}
        </CardChoice>
      ))}
    </div>
  );
}

function PayCard({ facts: { feed }, onApply, onHide }: CardProps) {
  if (!feed || !onApply) return null;
  return (
    <CardFrame name="pay" art={PayArt} label="Pay" title="Looking for better pay?" onHide={onHide}>
      <CardText>Show only posts that pay at least:</CardText>
      <Choices
        filter="pay"
        values={choicesFor(feed, 'pay')}
        onPick={(value) => onApply({ ...feed.filters, pay: Number(value) })}
      />
    </CardFrame>
  );
}

function WalkInsCard({ facts: { feed }, onApply, onHide }: CardProps) {
  if (!feed || !onApply) return null;
  const count = walkInsThisWeek(feed);
  return (
    <CardFrame
      name="walkIns"
      art={WalkInArt}
      label="Walk-ins"
      title="Walk-ins this week"
      onHide={onHide}
    >
      <CardText>
        {count === 1
          ? '1 post has a walk-in interview in the next 7 days.'
          : `${count.toLocaleString('en-IN')} posts have walk-in interviews in the next 7 days.`}
      </CardText>
      <CardActions>
        <CardButton
          onClick={() => onApply({ ...feed.filters, walkIn: 'week' })}
          track="community_filter_walk_in"
        >
          See walk-ins
        </CardButton>
      </CardActions>
    </CardFrame>
  );
}

function WorkModeCard({ facts: { feed }, onApply, onHide }: CardProps) {
  if (!feed || !onApply) return null;
  return (
    <CardFrame
      name="workMode"
      art={WorkPlacesArt}
      label="Work mode"
      title="How do you like to work?"
      onHide={onHide}
    >
      <CardText>Show only posts for:</CardText>
      <Choices
        filter="workMode"
        values={choicesFor(feed, 'workMode')}
        onPick={(value) => onApply({ ...feed.filters, workMode: [value] })}
      />
    </CardFrame>
  );
}

/** What says a card is about Premium, unless they already have it */
const withPremium = (has: boolean, plan: Plan | null): string =>
  has || !plan ? 'Included in your plan' : `With ${plan.name}`;

function InterviewCard(props: CardProps) {
  const { facts, plan, onHide } = props;
  const track = clicksOn(props, 'interview');
  const guest = facts.viewer.kind === 'guest';
  return (
    <CardFrame
      name="interview"
      art={InterviewArt}
      label={withPremium(facts.viewer.has.interviewQuestions, plan)}
      title="First job? Get ready for the interview"
      onHide={onHide}
    >
      <CardText>
        See the questions freshers are asked, why they’re asked, and how to answer them.
      </CardText>
      <CardActions>
        {guest && plan ? (
          <CardButton href={`/pricing/${encodeURIComponent(plan.slug)}`} track={track}>
            See what’s included
          </CardButton>
        ) : (
          <CardButton href={CANDIDATE.INTERVIEW_PREP} track={track}>
            Open interview prep
          </CardButton>
        )}
      </CardActions>
    </CardFrame>
  );
}

function AnonymousCard(props: CardProps) {
  const { facts, plan, onHide } = props;
  const track = clicksOn(props, 'anonymous');
  const guest = facts.viewer.kind === 'guest';
  return (
    <CardFrame
      name="anonymous"
      art={AnonymousArt}
      label={withPremium(facts.viewer.has.anonymousProfile, plan)}
      title="Job hunting while employed?"
      onHide={onHide}
    >
      <CardText>
        For experienced candidates: employers who find your profile see your experience and skills.
        Your name, photo, current company and contact details stay hidden until you accept their
        request to connect.
      </CardText>
      <CardActions>
        {/* It's in an experienced candidate's settings, so guests see the plan first */}
        {guest && plan ? (
          <CardButton href={`/pricing/${encodeURIComponent(plan.slug)}`} track={track}>
            See what’s included
          </CardButton>
        ) : (
          <CardButton href={`${CANDIDATE.SETTINGS}?tab=privacy`} track={track}>
            Open privacy settings
          </CardButton>
        )}
      </CardActions>
    </CardFrame>
  );
}

const CARDS: Record<CardName, (props: CardProps) => ReactNode> = {
  alerts: AlertsCard,
  premium: PremiumCard,
  resume: ResumeCard,
  openJobs: OpenJobsCard,
  popular: PopularCard,
  fakeJobs: FakeJobsCard,
  channel: ChannelCard,
  hiring: HiringCard,
  pay: PayCard,
  walkIns: WalkInsCard,
  workMode: WorkModeCard,
  interview: InterviewCard,
  anonymous: AnonymousCard,
  feedback: FeedbackCard,
};

export default function Card({ name, ...props }: CardProps & { name: CardName }) {
  const Content = CARDS[name];
  return <Content {...props} />;
}
