'use client';

import { useSyncExternalStore } from 'react';
import { BellRing, X } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';
import { showToast } from '@/components/ui/Toast';
import { useBrowserPush } from '@/hooks/use-browser-push';
import type { BrowserPushState } from '@/services/push.service';

const DISMISSED_KEY = 'ha_push_prompt_dismissed';

// "Not now", remembered in this browser (and for this page when storage is unavailable)
let dismissedHere = false;
const dismissListeners = new Set<() => void>();

function subscribeDismissed(onChange: () => void): () => void {
  dismissListeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    dismissListeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

function readDismissed(): boolean {
  if (dismissedHere) return true;
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function dismissPrompt(): void {
  dismissedHere = true;
  try {
    localStorage.setItem(DISMISSED_KEY, '1');
  } catch {
    // Storage unavailable: hidden for this page only
  }
  for (const listener of dismissListeners) listener();
}

/** What to say once the browser has answered a "Turn on" click */
export function toastBrowserPushResult(state: BrowserPushState): void {
  if (state === 'granted') showToast.success('Notifications are on for this browser');
  else if (state === 'denied') {
    showToast.error('Your browser blocked notifications. You can allow them in its site settings.');
  }
}

/**
 * At the top of the bell's dropdown: offer browser notifications on this
 * device. The browser only asks after this click (it never asks on page
 * load, which Firefox and Safari ignore). Hidden once they're on, blocked,
 * unsupported or dismissed here.
 */
export default function BrowserNotificationsPrompt() {
  const { state, busy, enable } = useBrowserPush();
  // Hidden on the server: no flash for someone who dismissed it
  const dismissed = useSyncExternalStore(subscribeDismissed, readDismissed, () => true);

  if (state !== 'default' || dismissed) return null;

  const turnOn = async () => toastBrowserPushResult(await enable());

  return (
    <div className="flex shrink-0 items-start gap-3 border-b border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-3">
      <BellRing className="text-primary mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-[var(--text-secondary)]">
          Get notified on this device when something happens, even with Hire Adda closed.
        </p>
        <button
          type="button"
          onClick={turnOn}
          disabled={busy}
          className="text-primary mt-1 text-xs font-medium hover:underline disabled:opacity-50"
        >
          {busy ? 'Turning on…' : 'Turn on notifications'}
        </button>
      </div>
      <Tooltip content="Not now">
        <button
          type="button"
          onClick={dismissPrompt}
          aria-label="Not now"
          className="shrink-0 rounded p-0.5 text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </Tooltip>
    </div>
  );
}
