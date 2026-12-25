'use client';

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowRight, ChevronDown, Clock, ShieldOff, Wallet } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useResumeParseQuota } from '@/hooks/use-resume-parse-quota';
import { useClickOutside } from '@/hooks/use-click-outside';
import { useBillingStore } from '@/store/billing.store';
import { usePricingHref } from '@/lib/pricing-href';
import { PremiumAddMonths } from '@/components/billing/plan-terms/PremiumOffer';
import { CANDIDATE_PREMIUM_CODE } from '@/constants/billing';
import { ROUTES } from '@/constants/routes';
import {
  attentionItems,
  creditLevel,
  creditRows,
  overallLevel,
  pickPrimaryEntitlement,
  planLines,
  type AttentionItem,
  type CreditRow,
} from '@/lib/plan-credits';

/**
 * The header's plan-and-credits button (23 Nov 2026), for employers and
 * candidates. It took the place of the plan pill, the two credit pills and the
 * billing alert icon (QuotaBar, BillingAlertBadge).
 *
 * Closed: the main plan's name and a dot (green fine, amber a credit running
 * low or a plan ending soon, red a failed renewal or an ended plan); below lg
 * just the icon and the dot, so tablets and phones have it too.
 *
 * Open: anything needing attention, every credit held (N of M left, which
 * plans it comes from when there are several, Unlimited where a plan says so),
 * each plan's end or renewal, and links to the credits page, pricing and the
 * plans. A mouse opens it by hovering and goes to the credits page by clicking;
 * touch and keyboard open it with a tap, Enter or Space; Esc closes it.
 *
 * Credits update live (useEntitlements listens for consumption). With no
 * active plan it is the amber "No active plan" link, as before.
 */

const HOVER_QUERY = '(hover: hover) and (pointer: fine)';
const OPEN_DELAY_MS = 120;
const CLOSE_DELAY_MS = 200;

function subscribeHover(onChange: () => void): () => void {
  const mq = window.matchMedia(HOVER_QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

/** A mouse (or trackpad) that can hover; false on touch screens and on the server */
function useCanHover(): boolean {
  return useSyncExternalStore(
    subscribeHover,
    () => window.matchMedia(HOVER_QUERY).matches,
    () => false,
  );
}

const day = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const DOT: Record<'ok' | 'warning' | 'danger', string> = {
  ok: 'bg-emerald-400',
  warning: 'bg-amber-400',
  danger: 'bg-red-500',
};

interface Props {
  role: 'EMPLOYER' | 'CANDIDATE';
  /** May buy credits and manage plans (an employer's team permission); hides those links */
  canManageBilling?: boolean;
  /** A team member: the credits are the company's */
  companyCredits?: boolean;
}

export default function PlanCreditsMenu({
  role,
  canManageBilling = true,
  companyCredits = false,
}: Props) {
  const { snapshot: snap, isLoading } = useEntitlements();
  const hasFailingRenewal = useBillingStore((s) => s.hasFailingRenewal);
  const pricingHref = usePricingHref();
  const router = useRouter();
  const canHover = useCanHover();
  const panelId = useId();

  const [open, setOpen] = useState(false);
  // The day count's "now", refreshed each time the menu opens
  const [now, setNow] = useState(() => Date.now());
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A candidate's AI resume parses have their own allowance; read when opened
  const { quota: parseQuota, isLoading: parseLoading } = useResumeParseQuota(
    role === 'CANDIDATE' && open,
  );

  useClickOutside(wrapRef, () => setOpen(false), open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(
    () => () => {
      if (openTimer.current) clearTimeout(openTimer.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  const view = useMemo(() => {
    if (!snap?.hasAnyActive) return null;
    const rows = creditRows(snap);
    const plans = planLines(snap, now);
    const attention = attentionItems({
      hasFailingRenewal,
      plans,
      rows,
      nextExpiryAt: snap.nextExpiryAt,
      now,
    });
    return {
      rows,
      plans,
      attention,
      level: overallLevel(attention),
      primary: pickPrimaryEntitlement(snap.entitlements),
    };
  }, [snap, now, hasFailingRenewal]);

  if (isLoading || !snap) return null;

  if (!view) {
    // No active plan: straight to the plans, as before (no menu)
    return (
      <Tooltip content="No active plan: see the plans">
        <Link
          href={pricingHref}
          aria-label="No active plan: see the plans"
          className={cn(
            'inline-flex items-center gap-1.5 rounded-full text-xs font-semibold transition-colors',
            'max-lg:rounded-lg max-lg:p-2 max-lg:text-amber-600 max-lg:hover:bg-amber-50 sm:max-lg:p-2.5',
            'lg:bg-amber-500 lg:px-3 lg:py-1.5 lg:text-white lg:shadow-sm lg:hover:bg-amber-600',
          )}
        >
          <ShieldOff className="h-[18px] w-[18px] lg:hidden" aria-hidden="true" />
          <span className="hidden lg:inline">No active plan — See plans →</span>
        </Link>
      </Tooltip>
    );
  }

  const { rows, plans, attention, level, primary } = view;
  const extraPlans = Math.max(0, plans.length - 1);
  const levelWords =
    level === 'danger'
      ? 'needs attention now'
      : level === 'warning'
        ? 'something to check'
        : 'all good';

  function cancelTimers() {
    if (openTimer.current) clearTimeout(openTimer.current);
    if (closeTimer.current) clearTimeout(closeTimer.current);
    openTimer.current = null;
    closeTimer.current = null;
  }
  function show() {
    setNow(Date.now());
    setOpen(true);
  }
  function onEnter() {
    if (!canHover) return;
    cancelTimers();
    if (!open) openTimer.current = setTimeout(show, OPEN_DELAY_MS);
  }
  function onLeave() {
    if (!canHover) return;
    cancelTimers();
    closeTimer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  }
  function onTriggerClick(e: React.MouseEvent<HTMLButtonElement>) {
    cancelTimers();
    // A mouse click goes to the credits page (hovering showed the menu);
    // a tap, Enter or Space (detail 0) opens and closes the menu
    if (canHover && e.detail !== 0) {
      setOpen(false);
      router.push(ROUTES.BILLING.CREDITS);
      return;
    }
    if (open) setOpen(false);
    else show();
  }
  const close = () => {
    cancelTimers();
    setOpen(false);
  };

  return (
    <div ref={wrapRef} className="relative" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={`${companyCredits ? "Your company's plan" : 'Your plan'}: ${primary?.planName ?? 'plans'}${
          extraPlans ? ` and ${extraPlans} more` : ''
        }. Credits: ${levelWords}.`}
        onClick={onTriggerClick}
        className={cn(
          'relative inline-flex items-center gap-1.5 rounded-full text-xs font-semibold transition-colors',
          // Below lg: an icon button beside the bell
          'max-lg:rounded-lg max-lg:p-2 max-lg:text-[var(--text-secondary)] max-lg:hover:bg-[var(--bg-secondary)] sm:max-lg:p-2.5',
          // lg and up: the brand pill with the plan's name
          'lg:bg-[var(--primary)] lg:px-3 lg:py-1.5 lg:text-white lg:shadow-sm lg:hover:bg-[var(--primary-hover)]',
        )}
      >
        <Wallet className="h-[18px] w-[18px] lg:h-3.5 lg:w-3.5" aria-hidden="true" />
        <span className="hidden max-w-[11rem] truncate lg:inline">{primary?.planName}</span>
        {extraPlans > 0 && <span className="hidden opacity-80 lg:inline">+{extraPlans}</span>}
        <span
          aria-hidden="true"
          className={cn(
            'h-2 w-2 flex-none rounded-full ring-2 ring-white',
            DOT[level],
            level !== 'ok' && 'animate-pulse',
            'max-lg:absolute max-lg:top-1.5 max-lg:right-1.5',
          )}
        />
        <ChevronDown
          className={cn('hidden h-3 w-3 transition-transform lg:inline', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label={companyCredits ? "Your company's plan and credits" : 'Your plan and credits'}
          className={cn(
            'animate-scale-in absolute top-full right-0 z-50 mt-2 flex max-h-[calc(100dvh-6.5rem)] w-80 flex-col rounded-xl border border-[var(--border)] bg-white text-left shadow-lg sm:w-96',
            // A phone: across the screen under the header, as the notifications are
            'max-sm:fixed max-sm:inset-x-2 max-sm:top-20 max-sm:w-auto',
          )}
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
            <h3 className="font-semibold text-[var(--text)]">
              {companyCredits ? "Your company's plan & credits" : 'Your plan & credits'}
            </h3>
          </div>

          <div data-lenis-prevent className="min-h-0 overflow-y-auto overscroll-contain">
            {attention.length > 0 && (
              <ul className="space-y-1 border-b border-[var(--border)] p-2">
                {attention.map((item, i) => (
                  <AttentionRow
                    key={`${item.kind}-${i}`}
                    item={item}
                    pricingHref={pricingHref}
                    renewHref={
                      role === 'CANDIDATE'
                        ? ROUTES.BILLING.PLAN_DETAIL('CANDIDATE_PREMIUM', CANDIDATE_PREMIUM_CODE)
                        : ROUTES.BILLING.MY_PLANS
                    }
                    canManageBilling={canManageBilling}
                    onNavigate={close}
                  />
                ))}
              </ul>
            )}

            <section className="px-4 py-3">
              <h4 className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                Credits
              </h4>
              {rows.length === 0 && role !== 'CANDIDATE' ? (
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  Your plan has no credits to count: its features are on.
                </p>
              ) : (
                <ul className="mt-2 space-y-3">
                  {role === 'CANDIDATE' && (
                    <ParseRow loading={parseLoading} quota={parseQuota ?? null} />
                  )}
                  {rows.map((row) => (
                    <CreditLine key={row.unit} row={row} />
                  ))}
                </ul>
              )}
            </section>

            <section className="border-t border-[var(--border)] px-4 py-3">
              <h4 className="text-xs font-semibold tracking-wider text-[var(--text-muted)] uppercase">
                {plans.length === 1 ? 'Plan' : 'Plans'}
              </h4>
              <ul className="mt-2 space-y-1.5">
                {plans.map((p) => (
                  <li key={p.id} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate text-[var(--text)]">
                      {p.name}
                      {p.free && (
                        <span className="ml-1.5 text-xs text-[var(--text-muted)]">Free</span>
                      )}
                    </span>
                    <span
                      className={cn(
                        'shrink-0 text-xs whitespace-nowrap',
                        p.endingSoon ? 'font-medium text-amber-700' : 'text-[var(--text-muted)]',
                      )}
                    >
                      {p.renews ? 'renews' : 'until'} {day(p.validUntil)} · {p.daysLeft} day
                      {p.daysLeft === 1 ? '' : 's'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border)] px-4 py-2.5 text-sm">
            <Link
              href={ROUTES.BILLING.CREDITS}
              onClick={close}
              className="text-primary inline-flex items-center gap-1 font-medium hover:underline"
            >
              All credits <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            {canManageBilling ? (
              <>
                {role === 'CANDIDATE' ? (
                  <PremiumAddMonths onClick={close} className="text-primary hover:underline" />
                ) : (
                  <Link
                    href={pricingHref}
                    onClick={close}
                    className="text-primary inline-flex items-center gap-1 font-medium hover:underline"
                  >
                    Buy more <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                )}
                <Link
                  href={ROUTES.BILLING.MY_PLANS}
                  onClick={close}
                  className="text-primary inline-flex items-center gap-1 font-medium hover:underline"
                >
                  My plans <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </>
            ) : (
              <span className="text-xs text-[var(--text-muted)]">
                Ask your account owner to add credits.
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function AttentionRow({
  item,
  pricingHref,
  renewHref,
  canManageBilling,
  onNavigate,
}: {
  item: AttentionItem;
  pricingHref: string;
  /** Where a plan that is ending is bought again: a candidate's one plan, or the list */
  renewHref: string;
  canManageBilling: boolean;
  onNavigate: () => void;
}) {
  const Icon = item.kind === 'ending' ? Clock : AlertTriangle;
  const action = !canManageBilling
    ? null
    : item.kind === 'renewal'
      ? { href: ROUTES.BILLING.PAYMENT_METHODS, label: 'Update' }
      : item.kind === 'credit'
        ? { href: pricingHref, label: 'Buy more' }
        : { href: renewHref, label: 'Renew' };
  return (
    <li
      className={cn(
        'flex items-start gap-2 rounded-lg px-2.5 py-2 text-sm',
        item.tone === 'danger' ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900',
      )}
    >
      <Icon className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
      <span className="min-w-0 flex-1">{item.text}</span>
      {action && (
        <Link
          href={action.href}
          onClick={onNavigate}
          className="shrink-0 font-semibold whitespace-nowrap underline underline-offset-2"
        >
          {action.label}
        </Link>
      )}
    </li>
  );
}

const BAR: Record<'ok' | 'low' | 'out', string> = {
  ok: 'bg-[var(--primary)]',
  low: 'bg-amber-500',
  out: 'bg-red-500',
};

function CreditLine({ row }: { row: CreditRow }) {
  const level = creditLevel(row);
  const pct = row.total > 0 ? Math.min(100, Math.round((row.remaining / row.total) * 100)) : 0;
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-[var(--text-secondary)]">{row.label}</span>
        {row.unlimited ? (
          <span className="font-semibold text-[var(--text)]">
            Unlimited
            {row.used > 0 && (
              <span className="ml-1 text-xs font-normal text-[var(--text-muted)]">
                · {row.used} used
              </span>
            )}
          </span>
        ) : (
          <span className="font-semibold text-[var(--text)] tabular-nums">
            {row.remaining}
            <span className="font-normal text-[var(--text-muted)]"> of {row.total} left</span>
          </span>
        )}
      </div>
      {!row.unlimited && (
        <div
          className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-secondary)]"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={row.total}
          aria-valuenow={row.remaining}
          aria-label={`${row.remaining} of ${row.total} ${row.label.toLowerCase()} left`}
        >
          <div className={cn('h-full rounded-full', BAR[level])} style={{ width: `${pct}%` }} />
        </div>
      )}
      {/* Spent soonest-ending first: which plan's go next */}
      {row.sources.length > 1 && (
        <p className="mt-1 text-[11px] leading-snug text-[var(--text-muted)]">
          {row.sources
            .map((s) => `${s.remaining} end ${day(s.validUntil)} (${s.planName})`)
            .join(' · ')}
        </p>
      )}
    </li>
  );
}

function ParseRow({
  loading,
  quota,
}: {
  loading: boolean;
  quota: { limit: number; remaining: number; resetsAt: string } | null;
}) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="text-[var(--text-secondary)]">AI resume parses</span>
        {quota ? (
          <span className="font-semibold text-[var(--text)] tabular-nums">
            {quota.remaining}
            <span className="font-normal text-[var(--text-muted)]"> of {quota.limit} left</span>
          </span>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">{loading ? 'Loading…' : '—'}</span>
        )}
      </div>
      {quota && (
        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
          This month · resets {day(quota.resetsAt)}
        </p>
      )}
    </li>
  );
}
