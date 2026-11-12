'use client';

import type { ReactNode } from 'react';
import { BellOff, BellRing, CheckCircle2, Smartphone } from 'lucide-react';
import Button from '@/components/ui/Button';
import { toastBrowserPushResult } from '@/components/notifications/BrowserNotificationsPrompt';
import { isAppleMobile, useBrowserPush } from '@/hooks/use-browser-push';

/**
 * Under the notification switches in settings: whether THIS browser shows
 * notifications. The switches are the account's; each browser also needs the
 * person's permission, asked from the "Turn on" click here.
 */
export default function BrowserPushStatus() {
  const { state, busy, enable } = useBrowserPush();

  let icon: ReactNode;
  let text: string;
  let action: ReactNode = null;
  switch (state) {
    case 'granted':
      icon = <CheckCircle2 className="h-5 w-5 text-[var(--success)]" />;
      text = 'Browser notifications are on for this browser.';
      break;
    case 'denied':
      icon = <BellOff className="h-5 w-5" />;
      text =
        'This browser blocks notifications from Hire Adda. To get them, allow notifications in its site settings (the icon beside the address).';
      break;
    case 'default':
      icon = <BellRing className="text-primary h-5 w-5" />;
      text = "Browser notifications aren't turned on in this browser yet.";
      action = (
        <Button
          size="sm"
          variant="outline"
          isLoading={busy}
          onClick={async () => toastBrowserPushResult(await enable())}
          tooltip="Let this browser show Hire Adda's notifications"
        >
          Turn on
        </Button>
      );
      break;
    default:
      icon = <Smartphone className="h-5 w-5" />;
      text = isAppleMobile()
        ? 'On iPhone and iPad, notifications need Hire Adda on your Home Screen: tap Share, then Add to Home Screen, and open it from there.'
        : "This browser can't show notifications from Hire Adda.";
  }

  return (
    <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[var(--border)] p-4">
      <div className="shrink-0 text-[var(--text-muted)]">{icon}</div>
      <p className="min-w-0 flex-1 text-xs text-[var(--text-secondary)]">{text}</p>
      {action}
    </div>
  );
}
