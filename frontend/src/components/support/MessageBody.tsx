'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { safeMessageHtml } from '@/lib/rich-text';

/**
 * A ticket message's body. Stored bodies are already sanitised by the API;
 * this applies the same allow-list again before rendering (lib/rich-text).
 */
export default function MessageBody({
  html,
  className,
  invert = false,
}: {
  html: string;
  className?: string;
  /** Light text on a coloured bubble */
  invert?: boolean;
}) {
  const safe = useMemo(() => safeMessageHtml(html), [html]);
  if (!safe) return null;
  return (
    <div
      className={cn(
        'prose prose-sm max-w-none break-words [&_ol]:my-1 [&_p]:my-1 [&_ul]:my-1',
        invert && 'prose-invert [&_a]:text-white [&_a]:underline',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}
