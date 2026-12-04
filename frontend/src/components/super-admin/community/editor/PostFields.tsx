'use client';

import { ClipboardList, MessageSquareText } from 'lucide-react';
import { blankContact, blankRequirement } from '@/lib/community/post-content';
import type { SmartFilled } from '@/lib/community/smart-fill';
import type { CommunityPost, CommunityPostType } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import type { PostChecks } from '@/types/community-admin';
import ContactsField from './ContactsField';
import { useEditorContext } from './context';
import { ExtrasSection } from './ExtrasFields';
import FilesField from './FilesField';
import MediaField from './MediaField';
import OptionsField from './OptionsField';
import PublisherField from './PublisherField';
import RequirementForm from './RequirementForm';
import { FindingSection, SocialTextSection } from './TextFields';

/**
 * Everything in a post (docs/community-feed/PLAN.md 6.2, 6.3): what kind it
 * is, who it's from, and its form. Create Post and Bulk Post both use it,
 * inside an EditorProvider.
 */

const TYPES: Array<{ type: CommunityPostType; label: string; icon: typeof ClipboardList }> = [
  { type: 'SOCIAL', label: 'Social post', icon: MessageSquareText },
  { type: 'REQUIREMENT', label: 'Requirement', icon: ClipboardList },
];

export default function PostFields({
  preview,
  offered,
  typeFixed,
  onFilled,
}: {
  /** The post as the preview has it; null until it has loaded */
  preview: CommunityPost | null;
  /** Numbers and emails in its text that can be added as contacts */
  offered: PostChecks['offered'];
  /** Only a draft can change between a social post and a requirement */
  typeFixed: boolean;
  onFilled: (fill: SmartFilled | null) => void;
}) {
  const { content, change, readOnly } = useEditorContext();

  const changeType = (type: CommunityPostType) =>
    change((c) =>
      c.type === type
        ? c
        : {
            ...c,
            type,
            // Kept while it's a social post, so changing back brings it all back
            requirement:
              type === 'REQUIREMENT' ? (c.requirement ?? blankRequirement()) : c.requirement,
            contacts:
              type === 'REQUIREMENT' && c.contacts.length === 0 ? [blankContact()] : c.contacts,
          },
    );

  return (
    <>
      <div className="flex flex-col gap-4 rounded-xl border border-[var(--border)] bg-white p-4 shadow-sm sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label="Type of post"
          className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--bg-tertiary)] p-1 lg:w-80"
        >
          {TYPES.map(({ type, label, icon: Icon }) => {
            const chosen = content.type === type;
            return (
              <button
                key={type}
                type="button"
                aria-pressed={chosen}
                disabled={!chosen && (typeFixed || readOnly)}
                onClick={() => changeType(type)}
                className={cn(
                  'focus-visible:ring-primary/50 inline-flex min-h-11 items-center justify-center gap-2 rounded-md px-1 text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9',
                  chosen
                    ? 'bg-white text-[var(--text)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text)]',
                )}
              >
                <Icon className="h-4 w-4 shrink-0 max-[339px]:hidden" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
        <PublisherField shown={preview?.publisher ?? null} />
      </div>

      {content.type === 'REQUIREMENT' ? (
        <RequirementForm written={preview?.title ?? ''} offered={offered} onFilled={onFilled} />
      ) : (
        <>
          <SocialTextSection />
          <MediaField />
          <ExtrasSection />
          <FilesField />
          <ContactsField offered={offered} />
          <FindingSection />
        </>
      )}
      <OptionsField />
    </>
  );
}
