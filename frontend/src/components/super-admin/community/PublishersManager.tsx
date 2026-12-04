'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react';
import PublisherAvatar from '@/components/community/PublisherAvatar';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import RadioGroup from '@/components/ui/Radio';
import Skeleton from '@/components/ui/Skeleton';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import { shortDate } from '@/lib/community/india-time';
import { communityAdmin } from '@/services/community-admin.service';
import type { PublisherContent, SavedPublisher } from '@/types/community-admin';
import { COMMUNITY_KEYS } from './keys';

/**
 * The publishers staff can choose for a post (docs/community-feed/PLAN.md
 * 6.8). Each post keeps its own copy of who it's from, so changing or
 * removing one here never changes a post.
 */

/** As the API limits them (backend content.ts, CONTENT_LIMITS) */
const MAX = { name: 60, line: 80 };

function PublisherForm({
  publisher,
  onDone,
  onClose,
}: {
  publisher: SavedPublisher | null;
  onDone: () => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<PublisherContent>({
    name: publisher?.name ?? '',
    line: publisher?.line ?? '',
    kind: publisher?.kind ?? 'PERSON',
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (form.name.trim().length < 2) {
      setProblem('Write the publisher’s name.');
      return;
    }
    setBusy(true);
    setProblem(null);
    try {
      await communityAdmin.savePublisher(form, publisher?.id);
      showToast.success(publisher ? 'Publisher saved' : 'Publisher added');
      onDone();
      onClose();
    } catch (err) {
      setProblem(errorMessage(err, 'It couldn’t be saved. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={publisher ? 'Edit publisher' : 'Add a publisher'}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Input
          label="Name"
          value={form.name}
          maxLength={MAX.name}
          error={problem ?? undefined}
          helperText="Names that look like Hire Adda’s can’t be used."
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <Input
          label="Short line (optional)"
          placeholder="Recruiter, ABC Consultants"
          value={form.line}
          maxLength={MAX.line}
          onChange={(e) => setForm({ ...form, line: e.target.value })}
        />
        <RadioGroup
          name="saved-publisher-kind"
          options={[
            { value: 'PERSON', label: 'A person', description: 'A recruiter, for example' },
            { value: 'COMPANY', label: 'A company' },
          ]}
          value={form.kind}
          onChange={(kind) => setForm({ ...form, kind: kind as PublisherContent['kind'] })}
        />
        {publisher && (
          <p className="text-sm text-[var(--text-secondary)]">
            Posts that already use this publisher won’t change.
          </p>
        )}
        {/* Lets the Enter key save */}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Modal>
  );
}

export default function PublishersManager() {
  const client = useQueryClient();
  const { can } = usePermissions();
  const canManage = can(PERM.COMMUNITY_PUBLISHERS);
  const [editing, setEditing] = useState<SavedPublisher | 'new' | null>(null);
  const [search, setSearch] = useState('');
  const [removing, setRemoving] = useState<string | null>(null);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: COMMUNITY_KEYS.publishers,
    queryFn: communityAdmin.publishers,
  });

  const refresh = () => {
    void client.invalidateQueries({ queryKey: COMMUNITY_KEYS.publishers });
    // The post form offers them too
    void client.invalidateQueries({ queryKey: COMMUNITY_KEYS.editor });
  };

  const remove = async (publisher: SavedPublisher) => {
    const sure = await confirmDialog({
      title: `Remove ${publisher.name}?`,
      message:
        'It won’t be offered for new posts any more. Posts that already use it won’t change.',
      confirmLabel: 'Remove',
      variant: 'danger',
    });
    if (!sure) return;
    setRemoving(publisher.id);
    try {
      await communityAdmin.deletePublisher(publisher.id);
      showToast.success('Publisher removed');
      refresh();
    } catch (err) {
      showToast.error(errorMessage(err, 'It couldn’t be removed. Please try again.'));
    } finally {
      setRemoving(null);
    }
  };

  const publishers = data?.publishers ?? [];
  const shown = publishers.filter((p) =>
    `${p.name} ${p.line ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        {publishers.length > 8 && (
          <div className="min-w-0 flex-1 basis-56">
            <Input
              type="search"
              aria-label="Search publishers"
              placeholder="Search publishers"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
        {canManage && (
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing('new')}>
            Add a publisher
          </Button>
        )}
      </div>

      {isLoading && (
        <div className="space-y-2" role="status" aria-label="Loading publishers">
          <Skeleton variant="rect" height={56} />
          <Skeleton variant="rect" height={56} />
        </div>
      )}
      {error && !data && (
        <div className="space-y-2 text-sm text-[var(--text-secondary)]" role="alert">
          <p>{errorMessage(error, 'The publishers couldn’t be loaded.')}</p>
          <Button
            size="sm"
            variant="outline"
            leftIcon={<RotateCcw className="h-4 w-4" />}
            onClick={() => void refetch()}
          >
            Try again
          </Button>
        </div>
      )}
      {data && publishers.length === 0 && (
        <p className="text-sm text-[var(--text-secondary)]">
          There are no saved publishers yet. Save the ones you use often, such as a recruiter or a
          company, to choose them quickly on a post.
        </p>
      )}
      {search && publishers.length > 0 && shown.length === 0 && (
        <p className="text-sm text-[var(--text-secondary)]">No publisher matches “{search}”.</p>
      )}

      {shown.length > 0 && (
        <ul className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)]">
          {shown.map((publisher) => (
            <li key={publisher.id} className="flex flex-wrap items-center gap-3 p-3">
              <PublisherAvatar publisher={publisher} size="sm" />
              <div className="min-w-0 flex-1 basis-40">
                <p
                  dir="auto"
                  className="text-sm font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
                >
                  {publisher.name}
                </p>
                <p
                  dir="auto"
                  className="text-xs [overflow-wrap:anywhere] text-[var(--text-secondary)]"
                >
                  {[
                    publisher.line,
                    publisher.kind === 'COMPANY' ? 'Company' : 'Person',
                    publisher.useCount === 0
                      ? 'Not used yet'
                      : `Used on ${publisher.useCount.toLocaleString('en-IN')} ${
                          publisher.useCount === 1 ? 'post' : 'posts'
                        }${publisher.lastUsedAt ? `, last on ${shortDate(publisher.lastUsedAt)}` : ''}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              {canManage && (
                <div className="ml-auto flex gap-1">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Edit ${publisher.name}`}
                    tooltip="Edit"
                    onClick={() => setEditing(publisher)}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove ${publisher.name}`}
                    tooltip="Remove"
                    className="text-error"
                    isLoading={removing === publisher.id}
                    onClick={() => void remove(publisher)}
                  >
                    {removing !== publisher.id && <Trash2 className="h-4 w-4" />}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <PublisherForm
          publisher={editing === 'new' ? null : editing}
          onDone={refresh}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
