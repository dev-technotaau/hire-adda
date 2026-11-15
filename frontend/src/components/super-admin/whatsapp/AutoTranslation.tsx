'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { Languages } from 'lucide-react';
import {
  getAutoTranslate,
  subscribeAutoTranslate,
  translateIncoming,
  type IncomingTranslation,
} from '@/lib/wa-auto-translate';
import { languageName } from '@/lib/wa-on-device-ai';

/**
 * Under a customer's message, when this browser translates them as they come
 * (the assistant panel's switch): the message in the agent's language, made by
 * Chrome on this computer. A language Chrome has still to download is offered
 * as a button, since only a click may start the download. Nothing otherwise.
 */
export default function AutoTranslation({ messageId, text }: { messageId: string; text: string }) {
  const on = useSyncExternalStore(subscribeAutoTranslate, getAutoTranslate, () => false);
  const [result, setResult] = useState<IncomingTranslation | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!on) return;
    let live = true;
    void translateIncoming(messageId, text).then((r) => {
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [on, messageId, text]);

  if (!on || !result || result.state === 'same' || result.state === 'unsupported') return null;
  if (result.state === 'needs-click') {
    return (
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setResult(await translateIncoming(messageId, text, { clicked: true }));
          setBusy(false);
        }}
        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:underline disabled:opacity-60"
      >
        <Languages className="h-3 w-3" aria-hidden="true" />
        {busy ? 'Translating…' : `Translate from ${languageName(result.from)}`}
      </button>
    );
  }
  return (
    <div className="mt-1 border-t border-black/10 pt-1 text-[13px] whitespace-pre-line text-[var(--text-secondary)]">
      <span className="mb-0.5 flex items-center gap-1 text-[10px] font-medium tracking-wide text-[var(--text-muted)] uppercase">
        <Languages className="h-3 w-3" aria-hidden="true" /> From {languageName(result.from)}
      </span>
      {result.text}
    </div>
  );
}
