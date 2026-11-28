'use client';

/**
 * Write or edit a project brief or an interview question (the super admin's
 * Career stage page). An approved one stays approved after an edit.
 */

import { useState } from 'react';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Textarea from '@/components/ui/Textarea';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import {
  careerStageAdmin,
  type CareerContent,
  type CareerContentKind,
} from '@/services/career-stage-admin.service';

export default function ContentEditModal({
  kind,
  row,
  families,
  onClose,
  onSaved,
}: {
  kind: CareerContentKind;
  row: CareerContent | null;
  families: Record<string, string>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const brief = kind === 'PROJECT_BRIEF';
  const [topic, setTopic] = useState(row?.topic ?? (brief ? '' : 'hr-round'));
  const [title, setTitle] = useState(row?.title ?? '');
  const [body, setBody] = useState(row?.body ?? '');
  const [extra, setExtra] = useState(row?.extra ?? '');
  const [note, setNote] = useState(row?.note ?? '');
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!topic.trim() || title.trim().length < 3 || body.trim().length < 10) {
      showToast.error(
        brief
          ? 'Add the skill, a name and the brief'
          : 'Add the role family, the question and how to answer',
      );
      return;
    }
    setBusy(true);
    try {
      const input = {
        kind,
        topic: topic.trim(),
        title: title.trim(),
        body: body.trim(),
        extra: extra.trim() || null,
        note: brief ? note.trim() || null : null,
      };
      if (row) await careerStageAdmin.update(row.id, input);
      else await careerStageAdmin.create(input);
      showToast.success(row ? 'Saved' : 'Saved as a draft');
      onSaved();
    } catch {
      showToast.error('Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title={
        row
          ? brief
            ? 'Edit the project brief'
            : 'Edit the question'
          : brief
            ? 'New project brief'
            : 'New question'
      }
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button isLoading={busy} onClick={save}>
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        {brief ? (
          <Input
            label="Skill it proves"
            placeholder="e.g. Excel"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            helperText="As jobs list it: candidates missing this skill see the brief."
          />
        ) : (
          <Select
            label="Role family"
            value={topic}
            onChange={setTopic}
            options={Object.entries(families).map(([value, label]) => ({ value, label }))}
          />
        )}
        <Input
          label={brief ? 'Project name' : 'Question'}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Textarea
          label={brief ? 'The brief and its steps' : 'How to answer'}
          rows={brief ? 8 : 5}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          helperText={brief ? 'A short brief, then numbered steps on their own lines.' : undefined}
        />
        <Textarea
          label={brief ? 'Resume line once done' : 'Why it’s asked'}
          rows={2}
          value={extra}
          onChange={(e) => setExtra(e.target.value)}
          helperText={brief ? 'Put [brackets] where their own numbers go.' : undefined}
        />
        {brief && (
          <Input
            label="Time needed"
            placeholder="e.g. 2 weekends"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </div>
    </Modal>
  );
}
