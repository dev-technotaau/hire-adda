'use client';

import { useId, useMemo, useState } from 'react';
import { Check, ClipboardPaste, Plus, Undo2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import DatePicker from '@/components/ui/DatePicker';
import Input from '@/components/ui/Input';
import RichTextEditor from '@/components/ui/RichTextEditor';
import ServerSuggestionInput from '@/components/ui/ServerSuggestionInput';
import Switch from '@/components/ui/Switch';
import Textarea from '@/components/ui/Textarea';
import TimePicker from '@/components/ui/TimePicker';
import { showToast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/api';
import { addDays, indiaDay, pickerDate } from '@/lib/community/india-time';
import { blankRole } from '@/lib/community/post-content';
import { applySmartFill, usefulDetails, type SmartFilled } from '@/lib/community/smart-fill';
import { communityAdmin } from '@/services/community-admin.service';
import type { PostChecks, PostContent, WalkInContent } from '@/types/community-admin';
import ContactsField from './ContactsField';
import { Field, goToField, Section, useEditorContext, useIssue, useRequirement } from './context';
import { ExtrasSection } from './ExtrasFields';
import FilesField from './FilesField';
import MediaField from './MediaField';
import RoleCard from './RoleFields';
import { FindingSection, HeadlineField, TextField } from './TextFields';

/**
 * The requirement form (docs/community-feed/PLAN.md 6.3): fixed fields, like
 * a template. It only needs a company (or "hidden"), a role with a place,
 * and a way to apply. The meter shows what else would help.
 */

/** The longest message smart fill reads (backend smart-fill.ts) */
const MESSAGE_MAX = 20_000;

// ── Smart fill ────────────────────────────────────────────────────────

function SmartFillSection({ onFilled }: { onFilled: (fill: SmartFilled | null) => void }) {
  const { content, change, setup } = useEditorContext();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  /** The post as it was before, to go back to */
  const [before, setBefore] = useState<PostContent | null>(null);
  const [done, setDone] = useState('');

  const fill = async () => {
    if (!text.trim()) {
      showToast.info('Paste a message first.');
      return;
    }
    setBusy(true);
    try {
      const { content: found } = await communityAdmin.smartFill(text);
      let result: SmartFilled | null = null;
      // From the post as it is now: it can change while this is loading
      change((now) => {
        result = applySmartFill(now, found, setup.limits);
        if (result.paths.length === 0) return now;
        setBefore(now);
        return result.of;
      });
      const count = (result as SmartFilled | null)?.paths.length ?? 0;
      if (count === 0) {
        setDone('');
        showToast.info(
          'Nothing new was found.',
          'Smart fill doesn’t replace anything that’s already filled in.',
        );
        return;
      }
      onFilled(result);
      setText('');
      setDone(
        `${count} ${count === 1 ? 'field was' : 'fields were'} filled in, and marked below. Check each one before you post.`,
      );
    } catch (err) {
      showToast.error(errorMessage(err, 'The message couldn’t be read. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const undo = () => {
    if (!before) return;
    change(() => before);
    onFilled(null);
    setBefore(null);
    setDone('');
  };

  return (
    <Section
      title="Smart fill"
      about="Paste a WhatsApp message or any text. What it finds is filled in for you to check, and the rest goes in the introduction. It can’t read text inside a picture."
    >
      <Textarea
        aria-label="Message to read"
        rows={content.requirement?.roles.some((r) => r.title) ? 3 : 6}
        value={text}
        maxLength={MESSAGE_MAX}
        placeholder="Paste the message here…"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          isLoading={busy}
          disabled={!text.trim()}
          leftIcon={<ClipboardPaste className="h-4 w-4" />}
          onClick={() => void fill()}
        >
          Fill in the form
        </Button>
        {before && (
          <Button variant="outline" leftIcon={<Undo2 className="h-4 w-4" />} onClick={undo}>
            Undo smart fill
          </Button>
        )}
        <p role="status" className="min-w-0 flex-1 basis-56 text-sm text-[var(--text)]">
          {done}
        </p>
      </div>
    </Section>
  );
}

// ── What else would help ──────────────────────────────────────────────

function UsefulDetails() {
  const { content, readOnly } = useEditorContext();
  const details = useMemo(() => usefulDetails(content), [content]);
  const id = useId();
  const missing = details.filter((d) => !d.done);
  const done = details.length - missing.length;
  return (
    <div className="rounded-xl border border-[var(--border)] bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p id={id} className="font-semibold text-[var(--text)]">
          Useful details
        </p>
        <p className="text-[var(--text-secondary)]">
          {done} of {details.length} added
        </p>
      </div>
      <div
        role="meter"
        aria-labelledby={id}
        aria-valuemin={0}
        aria-valuemax={details.length}
        aria-valuenow={done}
        className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200"
      >
        <div
          className="h-full rounded-full bg-emerald-700 transition-[width] duration-300 motion-reduce:transition-none"
          style={{ width: `${(done / details.length) * 100}%` }}
        />
      </div>
      {missing.length === 0 ? (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-emerald-800">
          <Check className="h-4 w-4 shrink-0" aria-hidden="true" /> Everything people look for is
          here.
        </p>
      ) : (
        !readOnly && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-[var(--text-secondary)]">You could add:</span>
            {missing.map((detail) => (
              <button
                key={detail.label}
                type="button"
                onClick={() => goToField(detail.path)}
                className="hover:border-primary hover:text-primary focus-visible:ring-primary/50 min-h-7 rounded-full border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 focus-visible:ring-2 focus-visible:outline-none"
              >
                {detail.label}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

// ── The form's parts ──────────────────────────────────────────────────

function CompanySection() {
  const { setup, readOnly } = useEditorContext();
  const { requirement: r, changeRequirement } = useRequirement();
  const nameIssue = useIssue('requirement.companyName');
  const siteIssue = useIssue('requirement.website');
  const { roleTitle, about } = setup.limits;
  return (
    <Section title="Company">
      <Field path="requirement.companyName" quiet>
        <ServerSuggestionInput
          category="company"
          label="Company name"
          required={!r.companyHidden}
          value={r.companyName}
          error={nameIssue}
          helperText={
            r.companyHidden ? 'Staff can see and search for it, but visitors can’t.' : undefined
          }
          disabled={readOnly}
          onChange={(companyName) =>
            changeRequirement({ companyName: companyName.slice(0, roleTitle) })
          }
        />
      </Field>
      <Field path="requirement.companyHidden">
        <Checkbox
          label="Hide company name"
          description="Visitors see “Company name hidden”. The About and Website below are hidden too, as they could name it."
          checked={r.companyHidden}
          disabled={readOnly}
          onChange={(e) => changeRequirement({ companyHidden: e.target.checked })}
        />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field path="requirement.industry">
          <ServerSuggestionInput
            category="industry"
            label="Industry"
            value={r.industry}
            disabled={readOnly}
            onChange={(industry) => changeRequirement({ industry: industry.slice(0, 80) })}
          />
        </Field>
        <Field path="requirement.agencyName">
          <Input
            label="Agency hiring for it, if any"
            value={r.agencyName}
            maxLength={roleTitle}
            disabled={readOnly}
            onChange={(e) => changeRequirement({ agencyName: e.target.value })}
          />
        </Field>
      </div>
      <Field path="requirement.website" quiet>
        <Input
          label="Website"
          type="url"
          inputMode="url"
          placeholder="https://"
          value={r.website}
          error={siteIssue}
          disabled={readOnly}
          onChange={(e) => changeRequirement({ website: e.target.value.trim() })}
        />
      </Field>
      <Field path="requirement.about">
        <Textarea
          label="About the company"
          rows={3}
          value={r.about}
          maxLength={about}
          showCount
          disabled={readOnly}
          onChange={(e) => changeRequirement({ about: e.target.value })}
        />
      </Field>
    </Section>
  );
}

function RolesSection() {
  const { setup, readOnly } = useEditorContext();
  const { requirement, changeRequirement, changeRole } = useRequirement();
  const { roles } = requirement;
  // One at a time: each open role has three text editors
  const [open, setOpen] = useState<number | null>(roles.length === 1 ? 0 : null);
  const max = setup.limits.roles;
  const full = roles.length >= max;

  const move = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= roles.length) return;
    changeRequirement((r) => {
      const next = [...r.roles];
      [next[index], next[to]] = [next[to], next[index]];
      return { ...r, roles: next };
    });
    setOpen((now) => (now === index ? to : now === to ? index : now));
  };
  const add = (after: number, role = blankRole()) => {
    changeRequirement((r) => ({
      ...r,
      roles: [...r.roles.slice(0, after + 1), role, ...r.roles.slice(after + 1)],
    }));
    setOpen(after + 1);
  };
  const remove = (index: number) => {
    changeRequirement((r) => ({ ...r, roles: r.roles.filter((_, i) => i !== index) }));
    setOpen((now) => (now === null || now === index ? null : now > index ? now - 1 : now));
  };

  return (
    <Section
      title="Roles"
      about={`Up to ${max}. Visitors open each one to see its details, openings, pay and places.`}
    >
      <Field path="requirement.roles" className="space-y-3">
        {roles.map((role, i) => (
          <RoleCard
            key={i}
            role={role}
            index={i}
            count={roles.length}
            open={open === i}
            onOpen={(next) => setOpen(next ? i : null)}
            onChange={(patch) => changeRole(i, patch)}
            onMove={(by) => move(i, by)}
            onCopy={full ? undefined : () => add(i, { ...role, title: '' })}
            onRemove={() => remove(i)}
          />
        ))}
        {!readOnly && !full && (
          <Button
            variant="outline"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => add(roles.length - 1)}
          >
            {roles.length === 0 ? 'Add a role' : 'Add another role'}
          </Button>
        )}
      </Field>
    </Section>
  );
}

function WalkInSection() {
  const { readOnly } = useEditorContext();
  const { requirement, changeRequirement } = useRequirement();
  const { walkIn, interviewMode, interviewRounds } = requirement;
  const fromIssue = useIssue('requirement.walkIn.from');
  const toIssue = useIssue('requirement.walkIn.to');
  const timeIssue = useIssue('requirement.walkIn.timeTo');
  const venueIssue = useIssue('requirement.walkIn.venue');
  const mapIssue = useIssue('requirement.walkIn.mapUrl');
  const set = (patch: Partial<WalkInContent>) =>
    changeRequirement((r) => ({ ...r, walkIn: { ...r.walkIn, ...patch } }));
  const today = indiaDay();
  const days = { minDate: pickerDate(today), maxDate: pickerDate(addDays(today, 366)) };

  return (
    <Section title="Walk-in or interview">
      <Field path="requirement.walkIn.on">
        <Switch
          label="People can walk in"
          description="Adds a box with the dates, times, venue and directions."
          checked={walkIn.on}
          disabled={readOnly}
          onChange={(e) => set({ on: e.target.checked })}
        />
      </Field>
      {walkIn.on && (
        <div className="space-y-4 rounded-xl border border-blue-200 bg-blue-50/60 p-3 sm:p-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field path="requirement.walkIn.from" quiet>
              <DatePicker
                label="First day"
                required
                clearable
                value={walkIn.from ?? ''}
                error={fromIssue}
                disabled={readOnly}
                {...days}
                onChange={(from) => set({ from: from || null })}
              />
            </Field>
            <Field path="requirement.walkIn.to" quiet>
              <DatePicker
                label="Last day (if it’s more than one)"
                clearable
                value={walkIn.to ?? ''}
                error={toIssue}
                disabled={readOnly}
                {...days}
                onChange={(to) => set({ to: to || null })}
              />
            </Field>
            <Field path="requirement.walkIn.timeFrom">
              <TimePicker
                label="From"
                clearable
                value={walkIn.timeFrom}
                disabled={readOnly}
                onChange={(timeFrom) => set({ timeFrom })}
              />
            </Field>
            <Field path="requirement.walkIn.timeTo" quiet>
              <TimePicker
                label="To"
                clearable
                value={walkIn.timeTo}
                error={timeIssue}
                disabled={readOnly}
                onChange={(timeTo) => set({ timeTo })}
              />
            </Field>
          </div>
          <Field path="requirement.walkIn.venue" quiet>
            <Textarea
              label="Venue"
              required
              rows={3}
              value={walkIn.venue}
              maxLength={400}
              error={venueIssue}
              disabled={readOnly}
              onChange={(e) => set({ venue: e.target.value })}
            />
          </Field>
          <Field path="requirement.walkIn.mapUrl" quiet>
            <Input
              label="Map link"
              type="url"
              inputMode="url"
              placeholder="https://maps.app.goo.gl/…"
              helperText="Without one, Directions searches for the venue."
              value={walkIn.mapUrl}
              error={mapIssue}
              disabled={readOnly}
              onChange={(e) => set({ mapUrl: e.target.value.trim() })}
            />
          </Field>
          <Field path="requirement.walkIn.documents">
            <Textarea
              label="Documents to bring"
              rows={2}
              value={walkIn.documents}
              maxLength={600}
              disabled={readOnly}
              onChange={(e) => set({ documents: e.target.value })}
            />
          </Field>
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field path="requirement.interviewMode">
          <Input
            label="How interviews are held"
            placeholder="In person, by phone or by video"
            value={interviewMode}
            maxLength={200}
            disabled={readOnly}
            onChange={(e) => changeRequirement({ interviewMode: e.target.value })}
          />
        </Field>
        <Field path="requirement.interviewRounds">
          <Input
            label="Interview rounds"
            placeholder="HR, then the manager"
            value={interviewRounds}
            maxLength={200}
            disabled={readOnly}
            onChange={(e) => changeRequirement({ interviewRounds: e.target.value })}
          />
        </Field>
      </div>
    </Section>
  );
}

function ApplySection() {
  const { setup, readOnly } = useEditorContext();
  const { requirement: r, changeRequirement } = useRequirement();
  const urlIssue = useIssue('requirement.applyUrl');
  const dateIssue = useIssue('requirement.applyBy');
  const today = indiaDay();
  return (
    <Section
      title="How to apply"
      about="Add at least one way to apply: a contact above, a link here, or a walk-in."
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field path="requirement.applyUrl" quiet>
          <Input
            label="Apply link"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={r.applyUrl}
            error={urlIssue}
            disabled={readOnly}
            onChange={(e) => changeRequirement({ applyUrl: e.target.value.trim() })}
          />
        </Field>
        <Field path="requirement.applyText">
          <Input
            label="Words on its button"
            placeholder="Apply"
            value={r.applyText}
            maxLength={setup.limits.buttonText}
            disabled={readOnly}
            onChange={(e) => changeRequirement({ applyText: e.target.value })}
          />
        </Field>
        <Field path="requirement.applyBy" quiet>
          <DatePicker
            label="Last date to apply"
            clearable
            value={r.applyBy ?? ''}
            minDate={pickerDate(today)}
            maxDate={pickerDate(addDays(today, 366))}
            error={dateIssue}
            helperText="The post closes at the end of this day, or of its last day if that’s first."
            disabled={readOnly}
            onChange={(applyBy) => changeRequirement({ applyBy: applyBy || null })}
          />
        </Field>
        <Field path="requirement.reference">
          <Input
            label="Reference number"
            value={r.reference}
            maxLength={80}
            disabled={readOnly}
            onChange={(e) => changeRequirement({ reference: e.target.value })}
          />
        </Field>
      </div>
      <Field path="requirement.applyNote">
        <RichTextEditor
          kind="post"
          label="Instructions"
          placeholder="Send your resume with your current salary…"
          value={r.applyNote}
          disabled={readOnly}
          contentClassName="min-h-24"
          onChange={(applyNote) => changeRequirement({ applyNote })}
        />
      </Field>
    </Section>
  );
}

export default function RequirementForm({
  written,
  offered,
  onFilled,
}: {
  /** The headline written from the fields, as the preview has it */
  written: string;
  /** Numbers and emails in the text that no contact has yet */
  offered: PostChecks['offered'];
  onFilled: (fill: SmartFilled | null) => void;
}) {
  const { content, readOnly } = useEditorContext();
  return (
    <>
      {!readOnly && <SmartFillSection onFilled={onFilled} />}
      <UsefulDetails />
      <CompanySection />
      <RolesSection />
      <WalkInSection />
      <ContactsField offered={offered} />
      <ApplySection />
      <Section title="Post">
        <HeadlineField written={content.headline ? undefined : written} />
        <TextField />
      </Section>
      <MediaField />
      <FilesField />
      <ExtrasSection />
      <FindingSection />
    </>
  );
}
