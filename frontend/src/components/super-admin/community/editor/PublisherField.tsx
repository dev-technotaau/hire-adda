'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, Pencil } from 'lucide-react';
import PublisherAvatar from '@/components/community/PublisherAvatar';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import RadioGroup from '@/components/ui/Radio';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import type { Publisher } from '@/lib/community/types';
import { cn } from '@/lib/utils';
import { communityAdmin } from '@/services/community-admin.service';
import type { PublisherContent, SavedPublisher } from '@/types/community-admin';
import { Field, useEditorContext } from './context';
import { COMMUNITY_KEYS } from '../keys';

/**
 * Who a post is from (docs/community-feed/PLAN.md 6.8): Hire Adda unless
 * staff choose a saved publisher or type another name, for this post only.
 */

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

const KINDS = [
  { value: 'PERSON', label: 'A person', description: 'A recruiter, for example' },
  { value: 'COMPANY', label: 'A company' },
];

/** A publisher to choose: their picture, name and line */
function Choice({
  publisher,
  about,
  chosen,
  onChoose,
}: {
  publisher: Publisher;
  about?: string;
  chosen: boolean;
  onChoose: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onChoose}
      aria-pressed={chosen}
      className={cn(
        'focus-visible:ring-primary/50 flex w-full min-w-0 items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:outline-none',
        chosen
          ? 'border-primary bg-blue-50'
          : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
      )}
    >
      <PublisherAvatar publisher={publisher} size="sm" />
      <span className="min-w-0 flex-1">
        <span
          dir="auto"
          className="block text-sm font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
        >
          {publisher.name}
        </span>
        {(publisher.line || about) && (
          <span
            dir="auto"
            className="block text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]"
          >
            {publisher.line || about}
          </span>
        )}
      </span>
      {chosen && <Check className="text-primary h-5 w-5 shrink-0" aria-hidden="true" />}
    </button>
  );
}

/**
 * Choose the publisher of one post, or of several at once (the lists' bulk
 * action). Null is the default publisher.
 */
export function PublisherDialog({
  value,
  standard,
  saved,
  limits,
  title = 'Who is this post from?',
  confirmLabel = 'Use for this post',
  onChoose,
  onClose,
}: {
  value: PublisherContent | null;
  standard: Publisher;
  saved: SavedPublisher[];
  limits: { publisher: number; publisherLine: number };
  title?: string;
  confirmLabel?: string;
  /** It can take a moment, and the window stays open if it fails */
  onChoose: (publisher: PublisherContent | null) => void | Promise<void>;
  onClose: () => void;
}) {
  const { can } = usePermissions();
  const client = useQueryClient();
  const known = value ? saved.some((p) => sameName(p.name, value.name)) : true;
  const [chosen, setChosen] = useState<PublisherContent | null>(value);
  const [typing, setTyping] = useState(!known);
  const [own, setOwn] = useState<PublisherContent>(
    value && !known ? value : { name: '', line: '', kind: 'PERSON' },
  );
  const [keep, setKeep] = useState(false);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  const matching = saved.filter((p) =>
    `${p.name} ${p.line ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const name = own.name.trim();
  const ready = !typing || name.length >= 2;

  const use = async () => {
    const publisher = typing ? { ...own, name, line: own.line.trim() } : chosen;
    setBusy(true);
    try {
      if (typing && keep && publisher) {
        const already = saved.find((p) => sameName(p.name, name));
        await communityAdmin.savePublisher(publisher, already?.id);
        await client.invalidateQueries({ queryKey: COMMUNITY_KEYS.editor });
        await client.invalidateQueries({ queryKey: COMMUNITY_KEYS.publishers });
      }
      await onChoose(publisher);
      onClose();
    } catch (err) {
      showToast.error(errorMessage(err, 'The publisher couldn’t be changed. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!ready} isLoading={busy} onClick={() => void use()}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="space-y-2" role="group" aria-label="Publishers">
          <Choice
            publisher={standard}
            about="The default publisher"
            chosen={!typing && chosen === null}
            onChoose={() => {
              setTyping(false);
              setChosen(null);
            }}
          />
          {saved.length > 6 && (
            <Input
              type="search"
              aria-label="Search saved publishers"
              placeholder="Search saved publishers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          <div className="max-h-64 space-y-2 overflow-y-auto overscroll-contain">
            {matching.map((publisher) => (
              <Choice
                key={publisher.id}
                publisher={publisher}
                about={publisher.kind === 'COMPANY' ? 'Company' : 'Person'}
                chosen={!typing && chosen !== null && sameName(chosen.name, publisher.name)}
                onChoose={() => {
                  setTyping(false);
                  setChosen({
                    name: publisher.name,
                    line: publisher.line ?? '',
                    kind: publisher.kind,
                  });
                }}
              />
            ))}
          </div>
          {search && matching.length === 0 && (
            <p className="text-sm text-[var(--text-secondary)]">
              No saved publisher matches “{search}”.
            </p>
          )}
        </div>

        {typing ? (
          <fieldset className="border-primary space-y-4 rounded-lg border bg-blue-50/50 p-3">
            <legend className="px-1 text-sm font-semibold text-[var(--text)]">Another name</legend>
            <Input
              label="Name"
              value={own.name}
              maxLength={limits.publisher}
              helperText="Names that look like Hire Adda’s can’t be used."
              onChange={(e) => setOwn({ ...own, name: e.target.value })}
            />
            <Input
              label="Short line (optional)"
              placeholder="Recruiter, ABC Consultants"
              value={own.line}
              maxLength={limits.publisherLine}
              onChange={(e) => setOwn({ ...own, line: e.target.value })}
            />
            <RadioGroup
              name="publisher-kind"
              options={KINDS}
              value={own.kind}
              onChange={(kind) => setOwn({ ...own, kind: kind as PublisherContent['kind'] })}
            />
            {can(PERM.COMMUNITY_PUBLISHERS) && (
              <Checkbox
                label="Save it to use again"
                checked={keep}
                onChange={(e) => setKeep(e.target.checked)}
              />
            )}
          </fieldset>
        ) : (
          <Button
            variant="outline"
            leftIcon={<Pencil className="h-4 w-4" />}
            onClick={() => {
              setTyping(true);
              if (search && !own.name) setOwn({ ...own, name: search });
            }}
          >
            Use another name
          </Button>
        )}
      </div>
    </Modal>
  );
}

export default function PublisherField({
  shown,
}: {
  /** The post's publisher as the preview has them; null until it has loaded */
  shown: Publisher | null;
}) {
  const { content, change, setup, publishers, readOnly } = useEditorContext();
  const [open, setOpen] = useState(false);
  const { publisher } = content;
  const saved = publisher && publishers.find((p) => sameName(p.name, publisher.name));
  // A name that has just been typed gets its picture with the next preview
  const current: Publisher = !publisher
    ? setup.publisher
    : shown && sameName(shown.name, publisher.name)
      ? shown
      : {
          name: publisher.name,
          line: publisher.line || null,
          logo: null,
          letter: saved?.letter ?? (publisher.name.trim().charAt(0).toUpperCase() || '#'),
          gradient: saved?.gradient ?? 0,
          official: false,
          kind: publisher.kind,
        };

  return (
    <Field path="publisher.name">
      <div className="flex min-w-0 items-center gap-3">
        <PublisherAvatar publisher={current} />
        <div className="min-w-0 flex-1">
          <p className="text-xs text-[var(--text-secondary)]">Publisher</p>
          <p
            dir="auto"
            className="text-sm leading-snug font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
          >
            {current.name}
          </p>
          {current.line && (
            <p dir="auto" className="text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]">
              {current.line}
            </p>
          )}
        </div>
        {!readOnly && (
          <Button size="sm" variant="outline" className="shrink-0" onClick={() => setOpen(true)}>
            Change
          </Button>
        )}
      </div>
      {open && (
        <PublisherDialog
          value={publisher}
          standard={setup.publisher}
          saved={publishers}
          limits={setup.limits}
          onChoose={(next) => change({ publisher: next })}
          onClose={() => setOpen(false)}
        />
      )}
    </Field>
  );
}
