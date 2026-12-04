'use client';

import { useRef, useState } from 'react';
import {
  AlignJustify,
  Camera,
  CalendarRange,
  Eye,
  Image as ImageIcon,
  Paperclip,
  Tags,
  AlignLeft,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  ChevronDown,
  ChevronsUpDown,
  CircleDot,
  FileText,
  Heading1,
  Heading2,
  Plus,
  SquareCheck,
  TextCursorInput,
  ToggleRight,
  Trash2,
  Type,
  type LucideIcon,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Checkbox from '@/components/ui/Checkbox';
import DatePicker from '@/components/ui/DatePicker';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import Textarea from '@/components/ui/Textarea';
import { confirmDialog } from '@/components/ui/dialog-service';
import FlowFormatToolbar from '@/components/super-admin/whatsapp/FlowFormatToolbar';
import FlowMarkdown from '@/components/super-admin/whatsapp/FlowMarkdown';
import {
  flowFormatForKey,
  hasFlowMarkdown,
  toggleEmphasis,
  type FlowEdit,
} from '@/lib/flow-markdown';
import { cn } from '@/lib/utils';
import {
  CHOICE_KINDS,
  FIELD_KINDS,
  FOOTER_LABEL_MAX,
  HELPER_MAX,
  INPUT_TYPES,
  LABEL_MAX,
  OPTIONS_RANGE,
  OPTION_DESCRIPTION_MAX,
  OPTION_TITLE_MAX,
  TEXTAREA_MAX_LENGTH,
  TEXT_KINDS,
  TEXT_MAX,
  CALENDAR_TITLE_MAX,
  CONDITIONAL_KINDS,
  DESCRIPTION_MAX,
  DOCUMENT_TYPES,
  FILE_KB_MAX,
  IMAGE_MAX_BYTES,
  MENU_DESCRIPTION_MAX,
  MENU_ITEMS_MAX,
  MENU_METADATA_MAX,
  MENU_TITLE_MAX,
  UPLOADS_MAX,
  WEEK_DAYS,
  conditionSources,
  newMenu,
  addScreen,
  moveScreen,
  nameFromLabel,
  namesTaken,
  newField,
  optionIdFromTitle,
  newKey,
  removeScreen,
  renameScreen,
  type BuilderProblem,
  type FlowField,
  type FlowFieldKind,
  type FlowMenu,
  type FlowMenuItem,
  type FlowInputType,
  type FlowModel,
  type FlowOption,
  type FlowScreen,
} from '@/lib/wa-flow-json';
import Tooltip from '@/components/ui/Tooltip';

/** What each kind is called here, and its icon */
export const FIELD_KIND_INFO: Record<FlowFieldKind, { label: string; icon: LucideIcon }> = {
  heading: { label: 'Heading', icon: Heading1 },
  subheading: { label: 'Subheading', icon: Heading2 },
  body: { label: 'Text', icon: AlignLeft },
  caption: { label: 'Small print', icon: Type },
  rich: { label: 'Rich text', icon: FileText },
  text: { label: 'Short answer', icon: TextCursorInput },
  textarea: { label: 'Paragraph', icon: AlignJustify },
  dropdown: { label: 'Dropdown', icon: ChevronsUpDown },
  radio: { label: 'Single choice', icon: CircleDot },
  checkbox: { label: 'Checkboxes', icon: SquareCheck },
  date: { label: 'Date', icon: CalendarDays },
  optin: { label: 'Opt-in', icon: ToggleRight },
  image: { label: 'Image', icon: ImageIcon },
  chips: { label: 'Chips', icon: Tags },
  calendar: { label: 'Calendar', icon: CalendarRange },
  photo: { label: 'Photos', icon: Camera },
  document: { label: 'Documents', icon: Paperclip },
};

const PHOTO_SOURCES = [
  { value: 'camera_gallery', label: 'Camera or gallery' },
  { value: 'camera', label: 'Camera only' },
  { value: 'gallery', label: 'Gallery only' },
];

/** A picture for an Image: JPEG or PNG, read as base64, within Meta's 300 KB */
function ImageFieldEditor({
  field,
  readOnly,
  onPatch,
}: {
  field: FlowField;
  readOnly: boolean;
  onPatch: (patch: Partial<FlowField>) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const pick = (file: File | undefined) => {
    if (!file) return;
    if (file.type !== 'image/jpeg' && file.type !== 'image/png') {
      setError('A JPEG or PNG picture');
      return;
    }
    if (file.size > IMAGE_MAX_BYTES) {
      setError(`${Math.round(file.size / 1024)} KB: WhatsApp takes 300 KB at most`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? '');
      setError(null);
      onPatch({ src: url.slice(url.indexOf(',') + 1) });
    };
    reader.readAsDataURL(file);
  };
  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {field.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={`data:image/*;base64,${field.src}`}
            alt={field.altText || 'The picture'}
            className="h-16 w-16 rounded border border-[var(--border)] object-cover"
          />
        ) : null}
        {!readOnly && (
          <>
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png"
              className="hidden"
              onChange={(e) => pick(e.target.files?.[0])}
            />
            <Button size="sm" variant="secondary" onClick={() => input.current?.click()}>
              {field.src ? 'Change the picture' : 'Choose a picture'}
            </Button>
          </>
        )}
        {error && <span className="text-xs text-red-700">{error}</span>}
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          label="What it shows (for screen readers)"
          inputSize="sm"
          value={field.altText ?? ''}
          maxLength={100}
          onChange={(e) => onPatch({ altText: e.target.value })}
        />
        <Select
          label="Fit"
          size="sm"
          clearable={false}
          value={field.scaleType ?? 'contain'}
          onChange={(v) => onPatch({ scaleType: v === 'cover' ? 'cover' : 'contain' })}
          options={[
            { value: 'contain', label: 'Whole picture' },
            { value: 'cover', label: 'Fill the space (cropped)' },
          ]}
        />
        <Input
          label="Width ÷ height"
          inputSize="sm"
          type="number"
          step="0.01"
          min={0.1}
          value={field.aspectRatio ?? ''}
          placeholder="1"
          onChange={(e) => onPatch({ aspectRatio: numberOrUnset(e.target.value) })}
        />
      </div>
    </div>
  );
}

/** "Show only when": another answer above it is one of its values */
function ShowWhenEditor({
  field,
  sources,
  onPatch,
}: {
  field: FlowField;
  sources: FlowField[];
  onPatch: (patch: Partial<FlowField>) => void;
}) {
  const when = field.visibleWhen ?? null;
  const source = sources.find((s) => s.name === when?.name);
  const values = source
    ? source.kind === 'optin'
      ? [
          { value: 'true', label: 'ticked' },
          { value: 'false', label: 'not ticked' },
        ]
      : (source.options ?? []).map((o) => ({ value: o.id, label: o.title || o.id }))
    : [];
  if (sources.length === 0 && !when) return null;
  return (
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      <Select
        label="Show only when"
        size="sm"
        value={when?.name ?? ''}
        onChange={(name) => {
          if (!name) return onPatch({ visibleWhen: null });
          const s = sources.find((x) => x.name === name);
          const first = s?.kind === 'optin' ? 'true' : (s?.options?.[0]?.id ?? '');
          onPatch({ visibleWhen: { name, equals: first } });
        }}
        options={[
          { value: '', label: 'Always shown' },
          ...sources.map((s) => ({ value: s.name ?? '', label: s.label || s.name || '' })),
        ]}
        clearable={false}
      />
      {when && (
        <Select
          label="is"
          size="sm"
          value={when.equals}
          onChange={(equals) => onPatch({ visibleWhen: { ...when, equals } })}
          options={values}
          clearable={false}
        />
      )}
    </div>
  );
}

/** A menu screen's settings and items (WhatsApp's NavigationList) */
function MenuEditor({
  menu,
  later,
  problems,
  onChange,
}: {
  menu: FlowMenu;
  later: FlowScreen[];
  problems: BuilderProblem[];
  onChange: (menu: FlowMenu) => void;
}) {
  const setItem = (key: string, patch: Partial<FlowMenuItem>) =>
    onChange({ ...menu, items: menu.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });
  return (
    <div className="space-y-3 rounded-lg border border-[var(--border)] p-3">
      <p className="text-sm font-semibold text-[var(--text)]">The menu</p>
      <p className="text-xs text-[var(--text-muted)]">
        Each item opens a screen further down. The submission records the item picked under the
        answer name. A menu screen holds nothing else and has no button.
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Input
          label="Title above it (optional)"
          inputSize="sm"
          value={menu.label ?? ''}
          maxLength={80}
          onChange={(e) => onChange({ ...menu, label: e.target.value })}
        />
        <Input
          label="Line under the title (optional)"
          inputSize="sm"
          value={menu.description ?? ''}
          maxLength={DESCRIPTION_MAX}
          onChange={(e) => onChange({ ...menu, description: e.target.value })}
        />
        <Input
          label="Answer name"
          inputSize="sm"
          className="font-mono"
          value={menu.name}
          onChange={(e) => onChange({ ...menu, name: cleanName(e.target.value) })}
        />
      </div>
      <ol className="space-y-2">
        {menu.items.map((item, i) => (
          <li key={item.key} className="rounded-md border border-[var(--border)] p-2">
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
              <Input
                label={`Item ${i + 1}`}
                inputSize="sm"
                value={item.title}
                maxLength={MENU_TITLE_MAX}
                onChange={(e) =>
                  setItem(item.key, {
                    title: e.target.value,
                    id: optionIdFromTitle(
                      e.target.value,
                      new Set(menu.items.filter((x) => x.key !== item.key).map((x) => x.id)),
                    ),
                  })
                }
              />
              <Select
                label="Opens"
                size="sm"
                value={item.next}
                onChange={(next) => setItem(item.key, { next })}
                options={later.map((s) => ({ value: s.id, label: `${s.title || s.id} (${s.id})` }))}
                placeholder="A screen further down"
                clearable={false}
              />
              <div className="flex items-end">
                <IconButton
                  label={`Remove item ${i + 1}`}
                  icon={Trash2}
                  destructive
                  disabled={menu.items.length <= 1}
                  onClick={() =>
                    onChange({ ...menu, items: menu.items.filter((x) => x.key !== item.key) })
                  }
                />
              </div>
            </div>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Input
                label="Line under it (optional)"
                inputSize="sm"
                value={item.description ?? ''}
                maxLength={MENU_DESCRIPTION_MAX}
                onChange={(e) => setItem(item.key, { description: e.target.value })}
              />
              <Input
                label="Small print (optional)"
                inputSize="sm"
                value={item.metadata ?? ''}
                maxLength={MENU_METADATA_MAX}
                onChange={(e) => setItem(item.key, { metadata: e.target.value })}
              />
            </div>
          </li>
        ))}
      </ol>
      {menu.items.length < MENU_ITEMS_MAX && (
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<Plus className="h-4 w-4" />}
          onClick={() =>
            onChange({
              ...menu,
              items: [
                ...menu.items,
                {
                  key: newKey('m'),
                  id: optionIdFromTitle(
                    `Item ${menu.items.length + 1}`,
                    new Set(menu.items.map((x) => x.id)),
                  ),
                  title: `Item ${menu.items.length + 1}`,
                  next: '',
                },
              ],
            })
          }
        >
          Add an item
        </Button>
      )}
      <ProblemList problems={problems} />
    </div>
  );
}

const INPUT_TYPE_LABEL: Record<FlowInputType, string> = {
  text: 'Text',
  number: 'Number',
  email: 'Email address',
  phone: 'Phone number',
  password: 'Password (hidden as typed)',
  passcode: 'Passcode (digits, hidden)',
};

/** A number box's value: empty is "not set" */
const numberOrUnset = (v: string): number | undefined => (v.trim() === '' ? undefined : Number(v));

/** An answer name as typed: letters, digits and _ (a space becomes _) */
const cleanName = (v: string) => v.replace(/\s+/g, '_').replace(/[^A-Za-z0-9_]/g, '');
/** A screen id as typed: capitals and _ (Meta refuses digits there) */
const cleanScreenId = (v: string) =>
  v
    .toUpperCase()
    .replace(/[\s-]+/g, '_')
    .replace(/[^A-Z_]/g, '');

function ProblemList({ problems }: { problems: BuilderProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <ul className="mt-2 space-y-0.5">
      {problems.map((p, i) => (
        <li key={i} className="flex items-start gap-1.5 text-xs text-red-700">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {p.message}
        </li>
      ))}
    </ul>
  );
}

/** A small icon button: moves and removals in the builder's rows */
function IconButton({
  label,
  icon: Icon,
  onClick,
  disabled,
  destructive,
}: {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <Tooltip content={label} inline>
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        disabled={disabled}
        className={cn(
          'rounded-md p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)] disabled:pointer-events-none disabled:opacity-40',
          destructive && 'hover:text-red-700',
        )}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </button>
    </Tooltip>
  );
}

/** A choice question's choices: their text, an optional description, their order. */
function ChoicesEditor({
  field,
  onChange,
}: {
  field: FlowField;
  onChange: (options: FlowOption[]) => void;
}) {
  const options = field.options ?? [];
  const [, max] = OPTIONS_RANGE[field.kind] ?? [1, 20];
  const othersIds = (i: number) => new Set(options.filter((_, j) => j !== i).map((o) => o.id));
  const setOption = (i: number, patch: Partial<FlowOption>) =>
    onChange(options.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const move = (i: number, delta: -1 | 1) => {
    const next = [...options];
    [next[i], next[i + delta]] = [next[i + delta], next[i]];
    onChange(next);
  };
  return (
    <fieldset className="mt-3">
      <legend className="text-xs font-semibold text-[var(--text-muted)]">
        Choices ({options.length} of up to {max})
      </legend>
      <ol className="mt-1.5 space-y-2">
        {options.map((o, i) => (
          <li key={`${field.key}-${i}`} className="flex items-start gap-2">
            <span className="mt-2 w-5 shrink-0 text-right text-xs text-[var(--text-muted)]">
              {i + 1}.
            </span>
            <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
              <Input
                id={`${field.key}-choice-${i}`}
                aria-label={`Choice ${i + 1}`}
                inputSize="sm"
                value={o.title}
                maxLength={OPTION_TITLE_MAX}
                placeholder="What the customer sees"
                onChange={(e) => {
                  const title = e.target.value;
                  setOption(i, {
                    title,
                    ...(o.autoId ? { id: optionIdFromTitle(title, othersIds(i)) } : {}),
                  });
                }}
              />
              <Input
                id={`${field.key}-choice-${i}-description`}
                aria-label={`Choice ${i + 1} description (optional)`}
                inputSize="sm"
                value={o.description ?? ''}
                maxLength={OPTION_DESCRIPTION_MAX}
                placeholder="Description (optional)"
                onChange={(e) => setOption(i, { description: e.target.value || undefined })}
              />
            </div>
            <div className="flex shrink-0 items-center">
              <IconButton
                label={`Move choice ${i + 1} up`}
                icon={ArrowUp}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              />
              <IconButton
                label={`Move choice ${i + 1} down`}
                icon={ArrowDown}
                disabled={i === options.length - 1}
                onClick={() => move(i, 1)}
              />
              <IconButton
                label={`Remove choice ${i + 1}`}
                icon={Trash2}
                destructive
                disabled={options.length <= 1}
                onClick={() => onChange(options.filter((_, j) => j !== i))}
              />
            </div>
          </li>
        ))}
      </ol>
      <Button
        size="sm"
        variant="ghost"
        className="mt-1.5"
        leftIcon={<Plus className="h-4 w-4" />}
        disabled={options.length >= max}
        onClick={() => {
          const title = `Choice ${options.length + 1}`;
          onChange([
            ...options,
            {
              id: optionIdFromTitle(title, new Set(options.map((o) => o.id))),
              title,
              autoId: true,
            },
          ]);
        }}
      >
        Add a choice
      </Button>
    </fieldset>
  );
}

/**
 * A text, small print or rich text block, with Meta's formatting for Flows: the
 * bar, and Ctrl+B and Ctrl+I in the box. Formatting a text switches its
 * formatting on (`markdown: true`); a rich text block always has it.
 */
function FlowTextEditor({
  field,
  id,
  label,
  max,
  readOnly,
  onPatch,
}: {
  field: FlowField;
  id: string;
  label: string;
  max: number;
  readOnly: boolean;
  onPatch: (patch: Partial<FlowField>) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const rich = field.kind === 'rich';
  const text = field.text ?? '';
  const edit = (r: FlowEdit) => {
    onPatch({ text: r.value, ...(rich ? {} : { markdown: true }) });
    // Restore focus and the selection after React re-renders the value
    requestAnimationFrame(() => {
      const el = ref.current;
      el?.focus();
      el?.setSelectionRange(r.selectionStart, r.selectionEnd);
    });
  };
  // A text read from a design with its formatting off shows its marks as typed
  const off = !rich && !field.markdown && hasFlowMarkdown(text);
  return (
    <div className="mt-2 space-y-1">
      {!readOnly && (
        <FlowFormatToolbar
          value={text}
          target={ref}
          rich={rich}
          onEdit={edit}
          className="rounded-md border border-[var(--border)] bg-[var(--bg-secondary)] px-0.5"
        />
      )}
      <Textarea
        ref={ref}
        id={id}
        aria-label={label}
        rows={rich ? 8 : field.kind === 'body' ? 3 : 2}
        value={text}
        maxLength={max}
        showCount
        onKeyDown={(e) => {
          const kind = flowFormatForKey(e);
          if (!kind || readOnly) return;
          e.preventDefault();
          const el = e.currentTarget;
          edit(toggleEmphasis(text, el.selectionStart, el.selectionEnd, kind));
        }}
        onChange={(e) => onPatch({ text: e.target.value })}
      />
      {off && (
        <p className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-amber-700">
          Formatting is off for this text (the design came that way), so these marks show as typed.
          {!readOnly && (
            <button
              type="button"
              className="font-medium underline"
              onClick={() => onPatch({ markdown: true })}
            >
              Turn it on
            </button>
          )}
        </p>
      )}
      {rich && (
        <p className="text-[11px] text-[var(--text-muted)]">
          Headings (# and ##), bold, italic, strikethrough, lists, links, tables and images. A rich
          text block must be the only thing on its screen, the button aside.
        </p>
      )}
    </div>
  );
}

/** One thing on a screen: its own settings, by kind. */
function FieldEditor({
  field,
  model,
  position,
  count,
  problems,
  readOnly,
  onPatch,
  onMove,
  onRemove,
  sources = [],
  choiceLists = [],
}: {
  field: FlowField;
  model: FlowModel;
  position: number;
  count: number;
  problems: BuilderProblem[];
  readOnly: boolean;
  /** The answers above it that it may be shown on */
  sources?: FlowField[];
  /** Choice lists the endpoint can hand over (none: choices are written here) */
  choiceLists?: Array<{ key: string; name: string; count: number }>;
  onPatch: (patch: Partial<FlowField>) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
}) {
  const info = FIELD_KIND_INFO[field.kind];
  const Icon = info.icon;
  const id = (part: string) => `${field.key}-${part}`;
  const isText = TEXT_KINDS.has(field.kind);
  const labelMax = LABEL_MAX[field.kind] ?? 20;
  const textMax = TEXT_MAX[field.kind] ?? 80;

  return (
    <li
      className={cn(
        'rounded-lg border bg-[var(--bg)] p-3',
        problems.length > 0 ? 'border-red-300' : 'border-[var(--border)]',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)]">
          <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {info.label}
          {!isText && field.name && (
            <span className="truncate font-mono font-normal text-[var(--text-muted)]">
              · {field.name}
            </span>
          )}
        </p>
        {!readOnly && (
          <div className="flex shrink-0 items-center">
            <IconButton
              label={`Move ${info.label.toLowerCase()} up`}
              icon={ArrowUp}
              disabled={position === 0}
              onClick={() => onMove(-1)}
            />
            <IconButton
              label={`Move ${info.label.toLowerCase()} down`}
              icon={ArrowDown}
              disabled={position === count - 1}
              onClick={() => onMove(1)}
            />
            <IconButton
              label={`Remove ${info.label.toLowerCase()}`}
              icon={Trash2}
              destructive
              onClick={onRemove}
            />
          </div>
        )}
      </div>

      {field.kind === 'image' ? (
        <ImageFieldEditor field={field} readOnly={readOnly} onPatch={onPatch} />
      ) : isText ? (
        field.kind === 'body' || field.kind === 'caption' || field.kind === 'rich' ? (
          <FlowTextEditor
            field={field}
            id={id('text')}
            label={info.label}
            max={textMax}
            readOnly={readOnly}
            onPatch={onPatch}
          />
        ) : (
          <Input
            id={id('text')}
            aria-label={info.label}
            className="mt-2"
            inputSize="sm"
            value={field.text ?? ''}
            maxLength={textMax}
            helperText={`Up to ${textMax} characters`}
            onChange={(e) => onPatch({ text: e.target.value })}
          />
        )
      ) : (
        <>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {field.kind === 'optin' ? (
              <Textarea
                id={id('label')}
                label="What the customer agrees to"
                rows={2}
                value={field.label ?? ''}
                maxLength={labelMax}
                showCount
                onChange={(e) =>
                  onPatch({
                    label: e.target.value,
                    ...(field.autoName
                      ? { name: nameFromLabel(e.target.value, namesTaken(model, field.key)) }
                      : {}),
                  })
                }
              />
            ) : field.kind === 'calendar' && field.calendarMode === 'range' ? (
              <div className="grid grid-cols-2 gap-2">
                <Input
                  id={id('start-label')}
                  label="First date's label"
                  inputSize="sm"
                  value={field.startLabel ?? ''}
                  maxLength={40}
                  onChange={(e) => onPatch({ startLabel: e.target.value })}
                />
                <Input
                  id={id('end-label')}
                  label="Last date's label"
                  inputSize="sm"
                  value={field.endLabel ?? ''}
                  maxLength={40}
                  onChange={(e) => onPatch({ endLabel: e.target.value })}
                />
              </div>
            ) : (
              <Input
                id={id('label')}
                label="Question"
                inputSize="sm"
                value={field.label ?? ''}
                maxLength={labelMax}
                helperText={`Up to ${labelMax} characters`}
                onChange={(e) =>
                  onPatch({
                    label: e.target.value,
                    ...(field.autoName
                      ? { name: nameFromLabel(e.target.value, namesTaken(model, field.key)) }
                      : {}),
                  })
                }
              />
            )}
            <Input
              id={id('name')}
              label="Answer name"
              inputSize="sm"
              className="font-mono"
              value={field.name ?? ''}
              helperText="Its name in the submission and the export"
              onChange={(e) => onPatch({ name: cleanName(e.target.value), autoName: false })}
            />
          </div>

          {(field.kind === 'text' || field.kind === 'textarea' || field.kind === 'date') && (
            <div className="mt-2">
              <Input
                id={id('helper')}
                label="Hint under the box (optional)"
                inputSize="sm"
                value={field.helper ?? ''}
                maxLength={HELPER_MAX}
                onChange={(e) => onPatch({ helper: e.target.value || undefined })}
              />
            </div>
          )}

          {field.kind === 'text' && (
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <Select
                id={id('input-type')}
                label="Answer type"
                size="sm"
                clearable={false}
                value={field.inputType ?? 'text'}
                onChange={(v) => onPatch({ inputType: v as FlowInputType })}
                options={INPUT_TYPES.map((t) => ({ value: t, label: INPUT_TYPE_LABEL[t] }))}
              />
              <Input
                id={id('min-chars')}
                label="Fewest characters"
                inputSize="sm"
                type="number"
                min={0}
                value={field.minChars ?? ''}
                onChange={(e) => onPatch({ minChars: numberOrUnset(e.target.value) })}
              />
              <Input
                id={id('max-chars')}
                label="Most characters"
                inputSize="sm"
                type="number"
                min={1}
                value={field.maxChars ?? ''}
                onChange={(e) => onPatch({ maxChars: numberOrUnset(e.target.value) })}
              />
            </div>
          )}

          {field.kind === 'textarea' && (
            <div className="mt-2">
              <Input
                id={id('max-length')}
                label={`Most characters (up to ${TEXTAREA_MAX_LENGTH})`}
                inputSize="sm"
                type="number"
                min={1}
                max={TEXTAREA_MAX_LENGTH}
                value={field.maxLength ?? ''}
                onChange={(e) => onPatch({ maxLength: numberOrUnset(e.target.value) })}
              />
            </div>
          )}

          {field.kind === 'date' && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <DatePicker
                id={id('min-date')}
                label="Earliest date (optional)"
                inputSize="sm"
                clearable
                disabled={readOnly}
                value={field.minDate ?? ''}
                onChange={(v) => onPatch({ minDate: v || undefined })}
              />
              <DatePicker
                id={id('max-date')}
                label="Latest date (optional)"
                inputSize="sm"
                clearable
                disabled={readOnly}
                value={field.maxDate ?? ''}
                onChange={(v) => onPatch({ maxDate: v || undefined })}
              />
            </div>
          )}

          {(field.kind === 'chips' ||
            field.kind === 'photo' ||
            field.kind === 'document' ||
            (field.kind === 'calendar' && field.calendarMode === 'range')) && (
            <div className="mt-2">
              <Input
                id={id('description')}
                label="Line under it (optional)"
                inputSize="sm"
                value={field.description ?? ''}
                maxLength={DESCRIPTION_MAX}
                onChange={(e) => onPatch({ description: e.target.value || undefined })}
              />
            </div>
          )}

          {(field.kind === 'photo' || field.kind === 'document') && (
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {field.kind === 'photo' && (
                <Select
                  id={id('photo-source')}
                  label="From"
                  size="sm"
                  clearable={false}
                  value={field.photoSource ?? 'camera_gallery'}
                  onChange={(v) => onPatch({ photoSource: v as FlowField['photoSource'] })}
                  options={PHOTO_SOURCES}
                />
              )}
              <Input
                id={id('max-uploads')}
                label={`Most files (up to ${UPLOADS_MAX})`}
                inputSize="sm"
                type="number"
                min={1}
                max={UPLOADS_MAX}
                value={field.maxUploads ?? ''}
                onChange={(e) => onPatch({ maxUploads: numberOrUnset(e.target.value) })}
              />
              <Input
                id={id('max-kb')}
                label="Largest file, KB (optional)"
                inputSize="sm"
                type="number"
                min={1}
                max={FILE_KB_MAX}
                value={field.maxFileKb ?? ''}
                placeholder={String(FILE_KB_MAX)}
                onChange={(e) => onPatch({ maxFileKb: numberOrUnset(e.target.value) })}
              />
              {field.kind === 'document' && (
                <div className="sm:col-span-3">
                  <Select
                    id={id('mime')}
                    label="File kinds taken"
                    size="sm"
                    multiple
                    value={field.mimeTypes ?? []}
                    onChange={(v) => onPatch({ mimeTypes: v })}
                    options={[...DOCUMENT_TYPES]}
                    placeholder="Any kind WhatsApp takes"
                  />
                </div>
              )}
              <p className="text-[11px] text-[var(--text-muted)] sm:col-span-3">
                The files come with the submission, kept with it.
              </p>
            </div>
          )}

          {field.kind === 'calendar' && (
            <div className="mt-2 space-y-2">
              <div className="grid gap-2 sm:grid-cols-3">
                <Select
                  id={id('calendar-mode')}
                  label="Pick"
                  size="sm"
                  clearable={false}
                  value={field.calendarMode ?? 'single'}
                  onChange={(v) =>
                    onPatch({
                      calendarMode: v === 'range' ? 'range' : 'single',
                      ...(v === 'range' && !field.startLabel
                        ? { startLabel: 'From', endLabel: 'To' }
                        : {}),
                    })
                  }
                  options={[
                    { value: 'single', label: 'One date' },
                    { value: 'range', label: 'A range (from, to)' },
                  ]}
                />
                <DatePicker
                  id={id('cal-min')}
                  label="Earliest date (optional)"
                  inputSize="sm"
                  clearable
                  disabled={readOnly}
                  value={field.minDate ?? ''}
                  onChange={(v) => onPatch({ minDate: v || undefined })}
                />
                <DatePicker
                  id={id('cal-max')}
                  label="Latest date (optional)"
                  inputSize="sm"
                  clearable
                  disabled={readOnly}
                  value={field.maxDate ?? ''}
                  onChange={(v) => onPatch({ maxDate: v || undefined })}
                />
              </div>
              {field.calendarMode === 'range' && (
                <div className="grid gap-2 sm:grid-cols-3">
                  <Input
                    id={id('cal-title')}
                    label="Title above it (optional)"
                    inputSize="sm"
                    value={field.calendarTitle ?? ''}
                    maxLength={CALENDAR_TITLE_MAX}
                    onChange={(e) => onPatch({ calendarTitle: e.target.value || undefined })}
                  />
                  <Input
                    id={id('min-days')}
                    label="Shortest range, days"
                    inputSize="sm"
                    type="number"
                    min={1}
                    value={field.minDays ?? ''}
                    onChange={(e) => onPatch({ minDays: numberOrUnset(e.target.value) })}
                  />
                  <Input
                    id={id('max-days')}
                    label="Longest range, days"
                    inputSize="sm"
                    type="number"
                    min={1}
                    value={field.maxDays ?? ''}
                    onChange={(e) => onPatch({ maxDays: numberOrUnset(e.target.value) })}
                  />
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-2">
                <Select
                  id={id('days')}
                  label="Weekdays that can be picked"
                  size="sm"
                  multiple
                  value={field.includeDays ?? [...WEEK_DAYS]}
                  onChange={(v) => onPatch({ includeDays: v.length === 7 ? undefined : v })}
                  options={WEEK_DAYS.map((d) => ({ value: d, label: d }))}
                />
                <Input
                  id={id('unavailable')}
                  label="Dates that can't be picked (optional)"
                  inputSize="sm"
                  value={(field.unavailableDates ?? []).join(', ')}
                  placeholder="2026-12-25, 2026-12-31"
                  onChange={(e) =>
                    onPatch({
                      unavailableDates: e.target.value
                        .split(',')
                        .map((d) => d.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </div>
            </div>
          )}

          {CHOICE_KINDS.has(field.kind) && (choiceLists.length > 0 || field.listKey) && (
            <div className="mt-2">
              <Select
                id={id('choices-from')}
                label="Choices"
                size="sm"
                clearable={false}
                value={field.listKey ?? ''}
                onChange={(v) =>
                  onPatch(
                    v
                      ? { listKey: v, options: [] }
                      : { listKey: undefined, options: field.options?.length ? field.options : [] },
                  )
                }
                options={[
                  { value: '', label: 'Written here' },
                  ...choiceLists.map((l) => ({
                    value: l.key,
                    label: `From the list "${l.name}" (${l.count}, kept up to date)`,
                  })),
                  ...(field.listKey && !choiceLists.some((l) => l.key === field.listKey)
                    ? [{ value: field.listKey, label: `${field.listKey} (no such list now)` }]
                    : []),
                ]}
              />
              {field.listKey && (
                <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                  Our endpoint hands the list over when the screen opens, so the form reads it as it
                  is that day.
                </p>
              )}
            </div>
          )}
          {CHOICE_KINDS.has(field.kind) && !field.listKey && (
            <ChoicesEditor field={field} onChange={(options) => onPatch({ options })} />
          )}

          {(field.kind === 'checkbox' || field.kind === 'chips') && (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <Input
                id={id('min-selected')}
                label="Fewest ticks (optional)"
                inputSize="sm"
                type="number"
                min={1}
                value={field.minSelected ?? ''}
                onChange={(e) => onPatch({ minSelected: numberOrUnset(e.target.value) })}
              />
              <Input
                id={id('max-selected')}
                label="Most ticks (optional)"
                inputSize="sm"
                type="number"
                min={1}
                value={field.maxSelected ?? ''}
                onChange={(e) => onPatch({ maxSelected: numberOrUnset(e.target.value) })}
              />
            </div>
          )}

          <Checkbox
            id={id('required')}
            className="mt-3"
            label={
              field.kind === 'optin'
                ? 'The customer must tick it'
                : field.kind === 'photo' || field.kind === 'document'
                  ? 'At least one file is required'
                  : 'An answer is required'
            }
            checked={field.required === true}
            onChange={(e) =>
              onPatch(
                field.kind === 'photo' || field.kind === 'document'
                  ? {
                      required: e.target.checked,
                      minUploads: e.target.checked ? Math.max(1, field.minUploads ?? 1) : 0,
                    }
                  : { required: e.target.checked },
              )
            }
          />
        </>
      )}
      {CONDITIONAL_KINDS.has(field.kind) && !readOnly && (
        <ShowWhenEditor field={field} sources={sources} onPatch={onPatch} />
      )}
      {field.visibleWhen && readOnly && (
        <p className="mt-2 flex items-center gap-1 text-xs text-[var(--text-muted)]">
          <Eye className="h-3.5 w-3.5" aria-hidden="true" /> Shown only when{' '}
          {field.visibleWhen.name}
          {' is '}
          {field.visibleWhen.equals}
        </p>
      )}
      <ProblemList problems={problems} />
    </li>
  );
}

/** One thing in the preview, roughly as WhatsApp draws it */
function PreviewField({ field }: { field: FlowField }) {
  const optional = !field.required && field.kind !== 'optin' ? ' (optional)' : '';
  switch (field.kind) {
    case 'heading':
      return <p className="text-lg leading-snug font-bold break-words">{field.text}</p>;
    case 'subheading':
      return <p className="font-semibold break-words">{field.text}</p>;
    case 'body':
      return field.markdown ? (
        <FlowMarkdown text={field.text ?? ''} />
      ) : (
        <p className="break-words whitespace-pre-wrap">{field.text}</p>
      );
    case 'caption':
      return field.markdown ? (
        <FlowMarkdown text={field.text ?? ''} className="text-xs text-[var(--text-muted)]" />
      ) : (
        <p className="text-xs break-words text-[var(--text-muted)]">{field.text}</p>
      );
    case 'rich':
      return <FlowMarkdown text={field.text ?? ''} rich />;
    case 'radio':
    case 'checkbox':
      return (
        <div>
          <p className="mb-1 font-medium break-words">
            {field.label}
            {optional}
          </p>
          <ul className="space-y-1.5">
            {(field.options ?? []).map((o, i) => (
              <li key={i} className="flex items-start gap-2">
                <span
                  className={cn(
                    'mt-0.5 h-4 w-4 shrink-0 border-2 border-[var(--text-muted)]',
                    field.kind === 'radio' ? 'rounded-full' : 'rounded',
                  )}
                />
                <span className="min-w-0 break-words">
                  {o.title}
                  {o.description && (
                    <span className="block text-xs text-[var(--text-muted)]">{o.description}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      );
    case 'optin':
      return (
        <p className="flex items-start gap-2">
          <span className="mt-0.5 h-4 w-4 shrink-0 rounded border-2 border-[var(--text-muted)]" />
          <span className="min-w-0 break-words">{field.label}</span>
        </p>
      );
    case 'image':
      return field.src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`data:image/*;base64,${field.src}`}
          alt={field.altText || ''}
          className={cn(
            'w-full rounded-md',
            field.scaleType === 'cover' ? 'object-cover' : 'object-contain',
          )}
          style={{ aspectRatio: String(field.aspectRatio ?? 1) }}
        />
      ) : (
        <div className="flex aspect-square w-full items-center justify-center rounded-md bg-[var(--bg-secondary)] text-xs text-[var(--text-muted)]">
          No picture yet
        </div>
      );
    case 'chips':
      return (
        <div>
          <p className="mb-1 font-medium break-words">
            {field.label}
            {optional}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {(field.options ?? []).map((o, i) => (
              <span
                key={i}
                className="rounded-full border border-[var(--border)] px-2.5 py-0.5 text-xs"
              >
                {o.title}
              </span>
            ))}
          </div>
        </div>
      );
    case 'photo':
    case 'document': {
      const Icon = field.kind === 'photo' ? Camera : Paperclip;
      return (
        <div>
          <p className="font-medium break-words">
            {field.label}
            {optional}
          </p>
          {field.description && (
            <p className="text-xs text-[var(--text-muted)]">{field.description}</p>
          )}
          <p className="mt-1 flex items-center gap-1.5 rounded-md border border-dashed border-[var(--border)] px-2.5 py-2 text-xs text-emerald-700">
            <Icon className="h-4 w-4" aria-hidden="true" />
            {field.kind === 'photo' ? 'Take or choose photos' : 'Choose files'}
          </p>
        </div>
      );
    }
    case 'calendar':
      if (field.calendarMode === 'range') {
        return (
          <div>
            {field.calendarTitle && <p className="font-medium">{field.calendarTitle}</p>}
            <div className="grid grid-cols-2 gap-2">
              {[field.startLabel || 'From', field.endLabel || 'To'].map((l, i) => (
                <div
                  key={i}
                  className="flex h-9 items-center justify-between rounded-md border border-[var(--border)] px-2.5 text-[var(--text-muted)]"
                >
                  <span className="truncate">{l}</span>
                  <CalendarRange className="h-4 w-4 shrink-0" />
                </div>
              ))}
            </div>
          </div>
        );
      }
      return (
        <div className="flex h-9 items-center justify-between gap-2 rounded-md border border-[var(--border)] px-2.5 text-[var(--text-muted)]">
          <span className="truncate">
            {field.label}
            {optional}
          </span>
          <CalendarDays className="h-4 w-4 shrink-0" />
        </div>
      );
    default: {
      const Icon =
        field.kind === 'date' ? CalendarDays : field.kind === 'dropdown' ? ChevronDown : null;
      return (
        <div>
          <div
            className={cn(
              'flex items-center justify-between gap-2 rounded-md border border-[var(--border)] px-2.5 text-[var(--text-muted)]',
              field.kind === 'textarea' ? 'h-16 items-start pt-2' : 'h-9',
            )}
          >
            <span className="truncate">
              {field.label}
              {optional}
            </span>
            {Icon && <Icon className="h-4 w-4 shrink-0" />}
          </div>
          {field.helper && (
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">{field.helper}</p>
          )}
        </div>
      );
    }
  }
}

/** A screen as the customer sees it, roughly: a guide while building, not Meta's preview */
function ScreenPreview({ screen }: { screen: FlowScreen }) {
  return (
    <div aria-hidden="true" className="sticky top-0">
      <p className="mb-1.5 text-xs font-semibold text-[var(--text-muted)]">Roughly how it looks</p>
      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg)] shadow-sm">
        <p className="truncate border-b border-[var(--border)] px-3 py-2 text-sm font-semibold">
          {screen.title || 'Untitled screen'}
        </p>
        <div className="max-h-[50dvh] space-y-3 overflow-y-auto px-3 py-3 text-sm text-[var(--text)]">
          {screen.menu ? (
            <div>
              {screen.menu.label && <p className="font-medium">{screen.menu.label}</p>}
              {screen.menu.description && (
                <p className="text-xs text-[var(--text-muted)]">{screen.menu.description}</p>
              )}
              <ul className="mt-1 divide-y divide-[var(--border)]">
                {screen.menu.items.map((item) => (
                  <li key={item.key} className="flex items-center justify-between gap-2 py-2">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{item.title}</span>
                      {item.description && (
                        <span className="block truncate text-xs text-[var(--text-muted)]">
                          {item.description}
                        </span>
                      )}
                    </span>
                    <ChevronDown className="h-4 w-4 shrink-0 -rotate-90 text-[var(--text-muted)]" />
                  </li>
                ))}
              </ul>
            </div>
          ) : screen.fields.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">Nothing on this screen yet.</p>
          ) : (
            screen.fields.map((f) => <PreviewField key={f.key} field={f} />)
          )}
        </div>
        {!screen.menu && (
          <div className="border-t border-[var(--border)] px-3 py-2.5">
            <p className="rounded-full bg-emerald-600 py-2 text-center text-sm font-semibold text-white">
              {screen.footerLabel || 'Button'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The visual builder: screens in the order customers meet them, what is on
 * each (text and questions, with their choices, limits and dates), and where
 * each screen's button goes. The design it makes is written by
 * buildFlowJson; nothing here is Flow JSON.
 */
export default function FlowBuilder({
  model,
  onChange,
  problems,
  selectedKey,
  onSelect,
  readOnly = false,
  choiceLists = [],
}: {
  model: FlowModel;
  onChange: (model: FlowModel) => void;
  problems: BuilderProblem[];
  /** The screen being edited (the editor holds it, so its problem list can open one) */
  selectedKey: string;
  onSelect: (key: string) => void;
  /** A published flow or a ready-made form: shown, not changed */
  readOnly?: boolean;
  /** Choice lists a choice question may read (Hire Adda's endpoint hands them over) */
  choiceLists?: Array<{ key: string; name: string; count: number }>;
}) {
  const index = Math.max(
    0,
    model.screens.findIndex((s) => s.key === selectedKey),
  );
  const screen = model.screens[index];
  if (!screen) return null;

  const setScreen = (patch: Partial<FlowScreen>) =>
    onChange({
      screens: model.screens.map((s) => (s.key === screen.key ? { ...s, ...patch } : s)),
    });
  const setFields = (fields: FlowField[]) => setScreen({ fields });
  const later = model.screens.slice(index + 1);
  const nextKnown = screen.next === null || later.some((s) => s.id === screen.next);
  const screenProblems = problems.filter((p) => p.screenKey === screen.key && !p.fieldKey);

  const addField = (kind: FlowFieldKind) =>
    setFields([...screen.fields, newField(kind, namesTaken(model))]);

  const deleteScreen = async () => {
    if (model.screens.length <= 1) return;
    if (screen.fields.length > 0) {
      const ok = await confirmDialog({
        title: 'Remove this screen?',
        message: `Remove "${screen.title || screen.id}" and the ${screen.fields.length} thing(s) on it? The screen before it goes on to the one after.`,
        confirmLabel: 'Remove',
        variant: 'danger',
      });
      if (!ok) return;
    }
    const next = removeScreen(model, screen.key);
    onChange(next);
    onSelect(next.screens[Math.min(index, next.screens.length - 1)].key);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[13rem_minmax(0,1fr)_17rem]">
      {/* Screens, in order: a row on a phone, a column from lg */}
      <nav aria-label="Screens" className="min-w-0">
        <ol className="relative flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
          {model.screens.map((s, i) => {
            const count = problems.filter((p) => p.screenKey === s.key).length;
            const active = s.key === screen.key;
            return (
              <li key={s.key} className="shrink-0 lg:shrink">
                <button
                  type="button"
                  onClick={() => onSelect(s.key)}
                  aria-current={active ? 'step' : undefined}
                  className={cn(
                    'flex w-full min-w-40 items-start gap-2 rounded-lg border px-2.5 py-2 text-left transition-colors',
                    active
                      ? 'border-emerald-500 bg-emerald-50'
                      : 'border-[var(--border)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <span className="mt-px text-xs font-semibold text-[var(--text-muted)]">
                    {i + 1}.
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-[var(--text)]">
                      {s.title || 'Untitled screen'}
                    </span>
                    <span className="block truncate font-mono text-[10px] text-[var(--text-muted)]">
                      {s.id}
                      {s.menu ? ' · menu' : s.next ? ` → ${s.next}` : ' · finishes'}
                    </span>
                  </span>
                  {count > 0 && (
                    <span className="flex shrink-0 items-center gap-0.5 rounded-full bg-red-100 px-1.5 text-[10px] font-semibold text-red-800">
                      <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                      {count}
                      <span className="sr-only"> problem(s)</span>
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
        {!readOnly && (
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => {
              const added = addScreen(model);
              onChange(added.model);
              onSelect(added.key);
            }}
          >
            Add a screen
          </Button>
        )}
      </nav>

      {/* The screen being edited: disabled as a whole when the design can't change */}
      <fieldset disabled={readOnly} className="min-w-0 space-y-4">
        <legend className="sr-only">
          Screen {index + 1}: {screen.title || screen.id}
        </legend>
        <div className="rounded-lg border border-[var(--border)] p-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-sm font-semibold text-[var(--text)]">Screen {index + 1}</p>
            {!readOnly && (
              <div className="flex items-center">
                <IconButton
                  label="Move this screen up"
                  icon={ArrowUp}
                  disabled={index === 0}
                  onClick={() => onChange(moveScreen(model, screen.key, -1))}
                />
                <IconButton
                  label="Move this screen down"
                  icon={ArrowDown}
                  disabled={index === model.screens.length - 1}
                  onClick={() => onChange(moveScreen(model, screen.key, 1))}
                />
                <IconButton
                  label="Remove this screen"
                  icon={Trash2}
                  destructive
                  disabled={model.screens.length <= 1}
                  onClick={() => void deleteScreen()}
                />
              </div>
            )}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <Input
              id={`${screen.key}-title`}
              label="Title (at the top of the screen)"
              inputSize="sm"
              value={screen.title}
              maxLength={60}
              onChange={(e) => setScreen({ title: e.target.value })}
            />
            <Input
              id={`${screen.key}-id`}
              label="Screen id"
              inputSize="sm"
              className="font-mono"
              value={screen.id}
              helperText="Customers don't see it. Capitals and _ only."
              onChange={(e) =>
                onChange(renameScreen(model, screen.key, cleanScreenId(e.target.value)))
              }
            />
          </div>
          {!readOnly && (index > 0 || screen.menu) && (
            <div className="mt-2">
              <Checkbox
                id={`${screen.key}-menu`}
                label="A menu screen: items that each open a screen (nothing else on it)"
                checked={!!screen.menu}
                onChange={(e) =>
                  setScreen(
                    e.target.checked
                      ? { menu: newMenu(namesTaken(model)), fields: [], next: null }
                      : { menu: null, footerLabel: screen.footerLabel || 'Continue' },
                  )
                }
              />
            </div>
          )}
          <ProblemList problems={screen.menu ? [] : screenProblems} />
        </div>

        {screen.menu ? (
          <MenuEditor
            menu={screen.menu}
            later={later}
            problems={screenProblems}
            onChange={(menu) => setScreen({ menu })}
          />
        ) : (
          <>
            <div>
              <p className="mb-2 text-xs font-semibold text-[var(--text-muted)]">On this screen</p>
              {screen.fields.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[var(--border)] p-3 text-xs text-[var(--text-muted)]">
                  Nothing yet. Add text or a question below.
                </p>
              ) : (
                <ol className="space-y-2">
                  {screen.fields.map((f, i) => (
                    <FieldEditor
                      key={f.key}
                      field={f}
                      model={model}
                      position={i}
                      count={screen.fields.length}
                      readOnly={readOnly}
                      problems={problems.filter((p) => p.fieldKey === f.key)}
                      sources={conditionSources(model, screen.key, f.key)}
                      choiceLists={choiceLists}
                      onPatch={(patch) =>
                        setFields(
                          screen.fields.map((x) => (x.key === f.key ? { ...x, ...patch } : x)),
                        )
                      }
                      onMove={(delta) => {
                        const fields = [...screen.fields];
                        [fields[i], fields[i + delta]] = [fields[i + delta], fields[i]];
                        setFields(fields);
                      }}
                      onRemove={() => setFields(screen.fields.filter((x) => x.key !== f.key))}
                    />
                  ))}
                </ol>
              )}
              {!readOnly && (
                <div className="mt-3">
                  <p className="mb-1.5 text-xs font-semibold text-[var(--text-muted)]">Add</p>
                  <div className="flex flex-wrap gap-1.5">
                    {FIELD_KINDS.map((kind) => {
                      const { label, icon: Icon } = FIELD_KIND_INFO[kind];
                      return (
                        <button
                          key={kind}
                          type="button"
                          onClick={() => addField(kind)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]"
                        >
                          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-lg border border-[var(--border)] p-3">
              <p className="text-sm font-semibold text-[var(--text)]">The button at the bottom</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                <Input
                  id={`${screen.key}-footer`}
                  label="Label"
                  inputSize="sm"
                  value={screen.footerLabel}
                  maxLength={FOOTER_LABEL_MAX}
                  helperText={`Up to ${FOOTER_LABEL_MAX} characters`}
                  onChange={(e) => setScreen({ footerLabel: e.target.value })}
                />
                <Select
                  id={`${screen.key}-next`}
                  label="Then"
                  size="sm"
                  clearable={false}
                  value={screen.next ?? ''}
                  onChange={(v) => setScreen({ next: v || null })}
                  options={[
                    ...later.map((s) => ({
                      value: s.id,
                      label: `Go on to ${s.title || s.id} (${s.id})`,
                    })),
                    ...(nextKnown || screen.next === null
                      ? []
                      : [{ value: screen.next, label: `${screen.next} (not a later screen)` }]),
                    { value: '', label: 'Finish the form (sends the answers)' },
                  ]}
                />
              </div>
            </div>
          </>
        )}
      </fieldset>

      <div className="min-w-0 lg:col-start-2 xl:col-start-auto">
        <ScreenPreview screen={screen} />
      </div>
    </div>
  );
}
