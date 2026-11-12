'use client';

import { useState } from 'react';
import { Phone, UserRound } from 'lucide-react';
import { SiWhatsapp } from 'react-icons/si';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';
import PremiumContactCta from '@/components/jobs/PremiumContactCta';
import { useEntitlements } from '@/hooks/use-entitlements';
import { useAuthGate } from '@/hooks/use-auth-gate';
import { useAuthStore } from '@/store/auth.store';
import { jobService } from '@/services/job.service';
import { FEATURE_KEYS } from '@/types/entitlement';
import type { ApiError } from '@/types/api';
import type { HiringTeamMember, HrContactChannel, HrContactReveal } from '@/types/job';
import { analytics } from '@/lib/analytics/track';
import { PRIVATE } from '@/lib/analytics/privacy';

interface HiringTeamCardProps {
  jobId: string;
  jobTitle: string;
  /** Name + designation from the API; null/undefined when the job hides it. */
  hiringTeam?: HiringTeamMember | null;
  /** Whether the job offers "Call HR / WhatsApp HR". */
  directHrContact?: boolean;
  padding?: 'sm' | 'md' | 'lg';
}

const FEATURE = FEATURE_KEYS.DIRECT_HR_CONTACT;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? '';
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
  return (first + last).toUpperCase();
}

function whatsappUrl(number: string, jobTitle: string): string {
  const text = `Hi, I saw your job post "${jobTitle}" on Hire Adda and would like to know more.`;
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}

/**
 * "Hiring team" and "Call HR / WhatsApp HR" on the job page, public and
 * candidate views alike. The number is never in the job payload: a candidate
 * on a paid plan reveals it with one press, which the server logs and
 * rate-limits. Guests are sent to log in, free candidates get the upgrade
 * prompt, and other roles only see who the buttons are for.
 */
export default function HiringTeamCard({
  jobId,
  jobTitle,
  hiringTeam,
  directHrContact,
  padding = 'md',
}: HiringTeamCardProps) {
  const user = useAuthStore((s) => s.user);
  const { gatedAction } = useAuthGate();
  const { hasFeature, isLoading: entitlementsLoading } = useEntitlements();
  const upgrade = useUpgradeModal();
  const [revealed, setRevealed] = useState<HrContactReveal | null>(null);
  const [pending, setPending] = useState<HrContactChannel | null>(null);

  if (!hiringTeam && !directHrContact) return null;

  const isCandidate = user?.role === 'CANDIDATE';
  // While entitlements load we let the press through; the server's 402 still
  // routes a free candidate to the upgrade prompt.
  const locked = isCandidate && !entitlementsLoading && !hasFeature(FEATURE);

  const openChannel = (
    channel: HrContactChannel,
    contact: HrContactReveal,
    waWindow: Window | null = null,
  ) => {
    if (channel === 'CALL') {
      waWindow?.close();
      // Conversion: a candidate calling the recruiter (never the number)
      analytics.track({ name: 'call_click', props: { target: 'hr', place: 'job', jobId } });
      window.location.href = `tel:${contact.phoneE164 ?? contact.phone}`;
      return;
    }
    if (!contact.whatsappNumber) {
      waWindow?.close();
      showToast.error("This number can't be opened in WhatsApp. Please call instead.");
      return;
    }
    analytics.track({ name: 'whatsapp_click', props: { target: 'hr', place: 'job', jobId } });
    const url = whatsappUrl(contact.whatsappNumber, jobTitle);
    if (waWindow) {
      waWindow.opener = null;
      waWindow.location.href = url;
    } else {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handlePress = async (channel: HrContactChannel) => {
    if (gatedAction('contact')) return;
    if (!isCandidate) return;
    if (locked) {
      upgrade.open({ feature: FEATURE });
      return;
    }
    if (revealed) {
      openChannel(channel, revealed);
      return;
    }
    // Open the WhatsApp tab inside the click, before the request, so the
    // browser doesn't block it as a popup once the reveal resolves.
    const waWindow = channel === 'WHATSAPP' ? window.open('', '_blank') : null;
    setPending(channel);
    try {
      const res = await jobService.revealHrContact(jobId, channel);
      setRevealed(res.data);
      openChannel(channel, res.data, waWindow);
    } catch (err) {
      waWindow?.close();
      const error = err as unknown as ApiError;
      if (error.statusCode === 402) {
        upgrade.open({ feature: FEATURE });
      } else {
        showToast.error(error.message || "Couldn't get the HR number. Please try again.");
      }
    } finally {
      setPending(null);
    }
  };

  return (
    <Card padding={padding}>
      {/* The hiring team's names and numbers: a placeholder in recordings */}
      <div {...PRIVATE}>
        {hiringTeam && (
          <div>
            <h3 className="mb-3 text-xs font-bold tracking-wider text-[var(--text-muted)] uppercase">
              Hiring team
            </h3>
            <div className="flex items-center gap-3">
              <div
                aria-hidden
                className="bg-primary-light text-primary flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold"
              >
                {initials(hiringTeam.name) || <UserRound className="h-5 w-5" />}
              </div>
              <div className="min-w-0">
                <p className="truncate font-semibold text-[var(--text)]">{hiringTeam.name}</p>
                {hiringTeam.designation && (
                  <p className="truncate text-sm text-[var(--text-muted)]">
                    {hiringTeam.designation}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {directHrContact && (
          <div className={hiringTeam ? 'mt-4 border-t border-[var(--border)] pt-4' : undefined}>
            <h3 className="mb-1 text-sm font-semibold text-[var(--text)]">Talk to HR directly</h3>

            {revealed ? (
              <div className="mt-2 space-y-3">
                <div>
                  {revealed.name && (
                    <p className="text-sm text-[var(--text-secondary)]">
                      {revealed.name}
                      {revealed.designation ? ` · ${revealed.designation}` : ''}
                    </p>
                  )}
                  <a
                    data-track-target="hr"
                    href={`tel:${revealed.phoneE164 ?? revealed.phone}`}
                    className="text-primary text-base font-semibold hover:underline"
                  >
                    {revealed.phone}
                  </a>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    data-track-target="hr"
                    href={`tel:${revealed.phoneE164 ?? revealed.phone}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)]"
                  >
                    <Phone className="h-4 w-4" /> Call
                  </a>
                  {revealed.whatsappNumber && (
                    <a
                      data-track-target="hr"
                      href={whatsappUrl(revealed.whatsappNumber, jobTitle)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)]"
                    >
                      <SiWhatsapp className="h-4 w-4 text-[#25D366]" /> WhatsApp
                    </a>
                  )}
                </div>
              </div>
            ) : user && !isCandidate ? (
              <p className="text-sm text-[var(--text-muted)]">
                Candidates on a paid plan can call or WhatsApp HR from this job page.
              </p>
            ) : locked ? (
              <>
                <p className="mb-3 text-sm text-[var(--text-muted)]">
                  Call or WhatsApp the recruiter for this job. The number comes with Candidate
                  Premium.
                </p>
                <PremiumContactCta feature={FEATURE} />
              </>
            ) : (
              <>
                <p className="mb-3 text-sm text-[var(--text-muted)]">
                  {!user
                    ? 'Log in as a candidate to call or WhatsApp the recruiter.'
                    : 'Reach the recruiter straight away by phone or WhatsApp.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Phone className="h-4 w-4" />}
                    isLoading={pending === 'CALL'}
                    disabled={pending !== null}
                    onClick={() => void handlePress('CALL')}
                  >
                    Call HR
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<SiWhatsapp className="h-4 w-4 text-[#25D366]" />}
                    isLoading={pending === 'WHATSAPP'}
                    disabled={pending !== null}
                    onClick={() => void handlePress('WHATSAPP')}
                  >
                    WhatsApp HR
                  </Button>
                </div>
              </>
            )}
          </div>
        )}
        {upgrade.modal}
      </div>
    </Card>
  );
}
