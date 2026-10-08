'use client';

import { Crown } from 'lucide-react';
import Button from '@/components/ui/Button';
import { useUpgradeModal } from '@/components/billing/UpgradeModal';

interface PremiumContactCtaProps {
  /** Plan feature the contact needs; picks the upgrade modal's copy and plan. */
  feature: string;
  fullWidth?: boolean;
  className?: string;
}

/**
 * "Get Premium to see contact info" for a free candidate where a recruiter's
 * contact is on offer: the application page and the job page's Call HR /
 * WhatsApp HR. Opens the usual upgrade modal for that feature.
 */
export default function PremiumContactCta({
  feature,
  fullWidth = false,
  className,
}: PremiumContactCtaProps) {
  const upgrade = useUpgradeModal();
  return (
    <>
      <Button
        variant="highlight"
        size="sm"
        fullWidth={fullWidth}
        className={className}
        leftIcon={<Crown className="h-4 w-4" />}
        onClick={() => upgrade.open({ feature })}
      >
        Get Premium to see contact info
      </Button>
      {upgrade.modal}
    </>
  );
}
