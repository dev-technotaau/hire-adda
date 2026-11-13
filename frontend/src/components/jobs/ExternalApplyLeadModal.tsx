'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ExternalLink, Mail, MapPin, User } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import PhoneInput from '@/components/ui/PhoneInput';
import { ROUTES } from '@/constants/routes';
import {
  APPLY_LEAD_LIMITS,
  applyLeadErrors,
  rememberApplyLead,
  rememberedApplyLead,
  setApplyLeadCookie,
  type ApplyLeadDetails,
} from '@/lib/apply-lead';
import { formFailed, formSucceeded } from '@/lib/analytics/funnel';

interface Props {
  onClose: () => void;
  /**
   * Go on to the employer's site. Called inside the submit's click, so the
   * new tab it opens isn't taken for a popup.
   */
  onContinue: () => void;
  /** Where "Sign in" brings them back to */
  returnTo?: string;
}

/**
 * A guest's details before they apply on the employer's site (lib/apply-lead.ts):
 * name, email and, if they like, a mobile number (the sitewide PhoneInput with
 * its country-code picker, checked as every optional phone field is) and where
 * they are. Filled with what this browser gave last time. Signing in instead
 * skips it: a candidate's details come from their account.
 */
export default function ExternalApplyLeadModal({ onClose, onContinue, returnTo }: Props) {
  // Mounted only when asked for, so the saved details are read then
  const [details, setDetails] = useState<ApplyLeadDetails>(() => rememberedApplyLead());
  const [errors, setErrors] = useState<Partial<Record<keyof ApplyLeadDetails, string>>>({});

  const set = (field: keyof ApplyLeadDetails) => (value: string) => {
    setDetails((d) => ({ ...d, [field]: value }));
    if (errors[field]) setErrors((e) => ({ ...e, [field]: undefined }));
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const found = applyLeadErrors(details);
    if (Object.keys(found).length > 0) {
      formFailed('external_apply_lead', 'VALIDATION', { fields: Object.keys(found).length });
      setErrors(found);
      return;
    }
    rememberApplyLead(details);
    setApplyLeadCookie(details);
    // The apply itself is counted by ExternalApplyLink (job_apply_external)
    formSucceeded('external_apply_lead');
    onContinue();
  };

  const signIn = `${ROUTES.AUTH.LOGIN_CANDIDATE}${returnTo ? `?redirect=${encodeURIComponent(returnTo)}` : ''}`;

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Before you apply"
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => submit()}>
            Continue to apply
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          </Button>
        </>
      }
    >
      <form
        onSubmit={submit}
        noValidate
        className="space-y-4"
        data-track-form="external_apply_lead"
      >
        <p className="text-sm text-[var(--text-secondary)]">
          Tell us who you are, then we&apos;ll take you to the employer&apos;s site to finish your
          application.
        </p>
        <Input
          label="Full name"
          name="name"
          autoComplete="name"
          required
          maxLength={APPLY_LEAD_LIMITS.name}
          value={details.name}
          onChange={(e) => set('name')(e.target.value)}
          error={errors.name}
          leftIcon={<User className="h-4 w-4" />}
        />
        <Input
          label="Email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          maxLength={APPLY_LEAD_LIMITS.email}
          value={details.email}
          onChange={(e) => set('email')(e.target.value)}
          error={errors.email}
          leftIcon={<Mail className="h-4 w-4" />}
        />
        <PhoneInput
          label="Mobile number (optional)"
          name="mobile"
          autoComplete="tel"
          placeholder="9876xxxxxx"
          value={details.mobile}
          onValueChange={set('mobile')}
          error={errors.mobile}
        />
        <Input
          label="Location (optional)"
          name="location"
          autoComplete="address-level2"
          placeholder="City"
          maxLength={APPLY_LEAD_LIMITS.location}
          value={details.location}
          onChange={(e) => set('location')(e.target.value)}
          error={errors.location}
          leftIcon={<MapPin className="h-4 w-4" />}
        />
        {/* Enter in a field submits, as the footer button does (rendered, so every browser does it) */}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true" />
        <p className="text-xs text-[var(--text-muted)]">
          We keep these details with your application on Hire Adda; the employer doesn&apos;t get
          them from us. See our{' '}
          <Link href={ROUTES.PUBLIC.PRIVACY} className="text-primary hover:underline">
            privacy policy
          </Link>
          . Have an account?{' '}
          <Link href={signIn} className="text-primary font-medium hover:underline">
            Sign in
          </Link>{' '}
          and we&apos;ll skip this.
        </p>
      </form>
    </Modal>
  );
}
