'use client';

import { EyeOff } from 'lucide-react';
import Tooltip from '@/components/ui/Tooltip';

/**
 * "Anonymous" on a candidate an employer may not see yet (STAGE-FEATURES EP4):
 * the name shown is a stand-in made from their role, years, industry and city.
 */
export default function AnonymousBadge({ className = '' }: { className?: string }) {
  return (
    <Tooltip
      inline
      content="This candidate keeps their name, photo, current company and contact details private. Ask to connect: once they accept, you can see who they are and unlock them as usual."
    >
      <span
        className={`inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-slate-700 ring-1 ring-slate-200 ${className}`}
      >
        <EyeOff className="h-3 w-3" aria-hidden="true" /> Anonymous
      </span>
    </Tooltip>
  );
}
