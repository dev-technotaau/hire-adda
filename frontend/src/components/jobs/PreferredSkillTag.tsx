'use client';

/**
 * A preferred (nice-to-have) skill on a job page (12 Nov 2026): a filled star
 * before it and a warm tint, so it reads apart from the required skills.
 * The public job page and the signed-in candidate's job page both use it.
 */

import { Star } from 'lucide-react';
import Tag from '@/components/ui/Tag';

export default function PreferredSkillTag({
  skill,
  size = 'md',
}: {
  skill: string;
  size?: 'sm' | 'md';
}) {
  return (
    <Tag
      label={skill}
      size={size}
      variant="secondary"
      title={`Preferred skill: ${skill}`}
      icon={
        <Star className={size === 'sm' ? 'h-3 w-3 fill-current' : 'h-3.5 w-3.5 fill-current'} />
      }
    />
  );
}

/** The heading's star for a list of preferred skills */
export function PreferredSkillsIcon() {
  return <Star className="h-4 w-4 fill-current text-[var(--secondary)]" aria-hidden="true" />;
}
