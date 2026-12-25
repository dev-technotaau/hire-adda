'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, SkipForward, Check, CornerDownLeft, Loader2 } from 'lucide-react';
import { SeasonLogo } from '@/components/launch/Winter';
import ProgressRobot from '@/components/onboarding/ProgressRobot';
import Button from '@/components/ui/Button';
import Tooltip from '@/components/ui/Tooltip';
import ScrollArrows from '@/components/ui/ScrollArrows';
import { useSidewaysScroll } from '@/hooks/use-sideways-scroll';
import { cn } from '@/lib/utils';
import { PRIVATE } from '@/lib/analytics/privacy';

export interface OnboardingStep {
  key: string;
  label: string;
  icon?: React.ElementType;
  optional?: boolean;
}

interface OnboardingShellProps {
  children: ReactNode;
  steps: OnboardingStep[];
  currentStep: number;
  onNext: () => void;
  onPrev: () => void;
  /** "Skip for now" (the standalone page only) */
  onSkip?: () => void;
  onGoToStep?: (step: number) => void;
  isSubmitting?: boolean;
  isLastStep?: boolean;
  isFirstStep?: boolean;
  nextLabel?: string;
  nextDisabled?: boolean;
  dashboardPath?: string;
  title?: string;
  subtitle?: string;
  editFromReview?: boolean;
  onReturnToReview?: () => void;
  highestVisitedStep?: number;
  /** When false, the Skip button is hidden (used to gate skipping until required
   *  steps are filled). Defaults to true. */
  canSkip?: boolean;
  /**
   * Show Continue on the first step too. Off by default: the candidate and
   * employer wizards open on a Welcome step with its own start button. A
   * wizard whose first step is a form (the vendor profile) needs it, or there
   * is no way forward.
   */
  showNextOnFirstStep?: boolean;
  /**
   * Where it shows. 'page' (the default): a full-screen page with its own
   * header and Skip, for first-time onboarding (candidate, employer).
   * 'dashboard': inside DashboardLayout, for a wizard reached from the
   * sidebar and reopened to edit (the vendor profile): no header, no Skip
   * (the sidebar is there), no keyboard-shortcut hint.
   */
  variant?: 'page' | 'dashboard';
  /**
   * Page-footer slot — rendered INSIDE the max-w-4xl container but BELOW
   * the step card, nav buttons, and autosave hint. Used for the
   * help/contact support strip (AuthSupportFooter) so it reads as page
   * chrome rather than step content — previously it lived inside the
   * white step card and re-rendered as part of every step's form.
   */
  footer?: ReactNode;
}

export default function OnboardingShell({
  children,
  steps,
  currentStep,
  onNext,
  onPrev,
  onSkip,
  onGoToStep,
  isSubmitting,
  isLastStep,
  isFirstStep,
  nextLabel,
  nextDisabled,
  dashboardPath,
  title = 'Complete Your Profile',
  subtitle,
  editFromReview,
  onReturnToReview,
  highestVisitedStep,
  canSkip = true,
  showNextOnFirstStep = false,
  variant = 'page',
  footer,
}: OnboardingShellProps) {
  const inDashboard = variant === 'dashboard';
  const progress = steps.length > 1 ? Math.round((currentStep / (steps.length - 1)) * 100) : 0;
  const scrollRef = useRef<HTMLDivElement>(null);
  // Besides dragging (below): the wheel, arrow buttons and an edge fade for a mouse
  const stepRow = useSidewaysScroll<HTMLDivElement>();
  const setStepRowRef = stepRow.ref;
  const attachStepRow = useCallback(
    (node: HTMLDivElement | null) => {
      scrollRef.current = node;
      setStepRowRef(node);
    },
    [setStepRowRef],
  );
  const activeTabRef = useRef<HTMLButtonElement>(null);
  const dragStateRef = useRef({ isDown: false, startX: 0, scrollLeft: 0, moved: 0 });
  const [isDragging, setIsDragging] = useState(false);

  // Auto-scroll to active tab
  useEffect(() => {
    if (activeTabRef.current && scrollRef.current) {
      activeTabRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
        inline: 'center',
      });
    }
  }, [currentStep]);

  // ── Drag-to-scroll handlers for step tab strip ──
  const handleDragStart = (e: MouseEvent<HTMLDivElement>) => {
    if (!scrollRef.current) return;
    dragStateRef.current = {
      isDown: true,
      startX: e.pageX - scrollRef.current.offsetLeft,
      scrollLeft: scrollRef.current.scrollLeft,
      moved: 0,
    };
  };
  const handleDragMove = (e: MouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.isDown || !scrollRef.current) return;
    e.preventDefault();
    const x = e.pageX - scrollRef.current.offsetLeft;
    const walk = x - dragStateRef.current.startX;
    dragStateRef.current.moved = Math.abs(walk);
    if (dragStateRef.current.moved > 5 && !isDragging) setIsDragging(true);
    scrollRef.current.scrollLeft = dragStateRef.current.scrollLeft - walk;
  };
  const handleDragEnd = () => {
    dragStateRef.current.isDown = false;
    // Defer un-setting isDragging so the click handler on tab buttons can read it
    setTimeout(() => setIsDragging(false), 50);
  };

  return (
    <div className={inDashboard ? undefined : 'min-h-dvh bg-[var(--bg-secondary)]'}>
      {/* Top Bar (the standalone page only: the dashboard has its own) */}
      {!inDashboard && (
        <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-white/90 backdrop-blur-sm">
          <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-2 px-4 sm:h-20 sm:px-6">
            {/* Gives way first: scales down beside "Skip for now" on a small phone */}
            <SeasonLogo size="md" className="min-w-0 object-contain object-left" />
            <div className="flex shrink-0 items-center gap-3">
              <span className="hidden text-xs text-[var(--text-muted)] sm:block">
                Ctrl+S to save &middot; Esc to go back
              </span>
              {canSkip && onSkip && (
                <Tooltip
                  content={
                    isSubmitting ? 'Saving your progress...' : 'Save progress and go to dashboard'
                  }
                >
                  <button
                    onClick={onSkip}
                    disabled={isSubmitting}
                    className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm whitespace-nowrap text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent disabled:hover:text-[var(--text-muted)] sm:px-4"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <SkipForward className="h-4 w-4" />
                    )}
                    {isSubmitting ? 'Saving...' : 'Skip for now'}
                  </button>
                </Tooltip>
              )}
            </div>
          </div>
        </header>
      )}

      <div
        className={
          inDashboard ? 'mx-auto max-w-4xl' : 'mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8'
        }
      >
        {/* Progress Bar */}
        <div className="mb-6">
          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
            <span>
              Step {currentStep + 1} of {steps.length}
            </span>
            <span>{progress}% complete</span>
          </div>
          <ProgressRobot progress={progress} />
          <div className="h-2 overflow-hidden rounded-full bg-[var(--bg-tertiary)]">
            {/* It grows as the robot walks (ProgressRobot) */}
            <div
              className="bg-primary h-full rounded-full transition-all duration-[1400ms] ease-in-out"
              style={{ width: `${progress}%` }}
            />
          </div>
        </div>

        {/* Step Navigator (Scrollable + Draggable) */}
        <div className="relative">
          <div
            ref={attachStepRow}
            style={stepRow.maskStyle}
            className={cn(
              'scrollbar-hide mb-6 overflow-x-auto select-none',
              isDragging ? 'cursor-grabbing' : 'cursor-grab',
            )}
            onMouseDown={handleDragStart}
            onMouseMove={handleDragMove}
            onMouseUp={handleDragEnd}
            onMouseLeave={handleDragEnd}
          >
            <div className="flex min-w-max gap-1">
              {steps.map((step, i) => {
                const isCompleted = i < currentStep;
                const isCurrent = i === currentStep;
                const maxVisited = highestVisitedStep ?? currentStep;
                const isClickable = i <= maxVisited;

                return (
                  <button
                    key={step.key}
                    ref={isCurrent ? activeTabRef : undefined}
                    onClick={() => {
                      // Suppress click triggered at the end of a drag gesture
                      if (dragStateRef.current.moved > 5) return;
                      if (isClickable) onGoToStep?.(i);
                    }}
                    disabled={!isClickable}
                    className={cn(
                      'flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium whitespace-nowrap transition-all',
                      isCurrent && 'bg-secondary text-white shadow-sm',
                      isCompleted &&
                        'bg-success-light hover:bg-success/20 cursor-pointer text-[var(--success-dark)]',
                      !isCurrent &&
                        !isCompleted &&
                        'bg-[var(--bg-tertiary)] text-[var(--text-muted)]',
                      // `pointer-events-none` on disabled chips: browsers
                      // suppress mouse events on disabled form controls
                      // entirely (they don't bubble), which silently broke
                      // drag-to-scroll whenever the gesture STARTED on a
                      // not-yet-reachable step chip — the container's
                      // onMouseDown never fired. Letting events pass
                      // through to the scroll container restores dragging
                      // from anywhere in the strip; the chip stays
                      // non-interactive (disabled + no pointer events).
                      !isClickable && 'pointer-events-none opacity-60',
                    )}
                  >
                    {isCompleted ? (
                      <Check className="h-3 w-3" />
                    ) : (
                      <span
                        className={cn(
                          'flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-bold',
                          isCurrent
                            ? 'bg-white/20 text-white'
                            : 'bg-[var(--border)] text-[var(--text-secondary)]',
                        )}
                      >
                        {i + 1}
                      </span>
                    )}
                    <span className="hidden sm:inline">{step.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <ScrollArrows edges={stepRow.edges} onScroll={stepRow.scrollPage} size="sm" />
        </div>

        {/* Title */}
        <div className="mb-6">
          <h1 className="text-xl font-bold text-[var(--text)] sm:text-2xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-[var(--text-muted)]">{subtitle}</p>}
        </div>

        {/* Step Content */}
        {/* The step shows what the person entered: a placeholder in recordings */}
        <div
          className="rounded-2xl border border-[var(--border)] bg-white p-5 shadow-sm sm:p-8"
          {...PRIVATE}
        >
          {children}
        </div>

        {/* Navigation */}
        <div className="mt-6 flex items-center justify-between gap-3">
          <div>
            {!isFirstStep && (
              <Button
                variant="ghost"
                onClick={onPrev}
                disabled={isSubmitting}
                tooltip="Go to previous step"
              >
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back
              </Button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {editFromReview && onReturnToReview && (
              <Button
                variant="outline"
                onClick={onReturnToReview}
                leftIcon={<CornerDownLeft className="h-4 w-4" />}
                tooltip="Save changes and go back to review"
              >
                Save & Return to Review
              </Button>
            )}
            {!editFromReview && steps[currentStep]?.optional && (
              <Button
                variant="ghost"
                onClick={onNext}
                disabled={isSubmitting}
                tooltip="Skip this optional step"
              >
                Skip this step
              </Button>
            )}
            {!editFromReview && (!isFirstStep || showNextOnFirstStep) && (
              <Button
                onClick={onNext}
                isLoading={isSubmitting}
                disabled={nextDisabled}
                rightIcon={!isLastStep ? <ArrowRight className="h-4 w-4" /> : undefined}
                tooltip={isLastStep ? 'Complete your profile setup' : 'Proceed to next step'}
              >
                {nextLabel || (isLastStep ? 'Complete Setup' : 'Continue')}
              </Button>
            )}
          </div>
        </div>

        {/* Footer hint */}
        <p className="mt-4 text-center text-xs text-[var(--text-muted)]">
          {inDashboard || !onSkip ? (
            <>Your progress is saved each time you continue.</>
          ) : canSkip ? (
            <>
              Your progress is automatically saved. You can{' '}
              <Tooltip
                content={isSubmitting ? 'Saving your progress...' : 'Go to your dashboard now'}
                inline
              >
                <button
                  type="button"
                  onClick={onSkip}
                  disabled={isSubmitting}
                  className="text-primary cursor-pointer hover:underline disabled:cursor-not-allowed disabled:no-underline disabled:opacity-60"
                >
                  {isSubmitting ? 'saving progress…' : 'skip to dashboard'}
                </button>
              </Tooltip>{' '}
              and complete later.
            </>
          ) : (
            <>Your progress is automatically saved. Complete the required steps to unlock skip.</>
          )}
        </p>

        {/* Page-footer slot — help/contact strip lives here, below ALL
            step chrome, so it doesn't repeat inside every step card. */}
        {footer}
      </div>
    </div>
  );
}
