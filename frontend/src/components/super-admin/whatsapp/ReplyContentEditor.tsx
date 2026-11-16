'use client';

import ContactFieldTokens from './ContactFieldTokens';
import { useRef, useState, type ReactNode } from 'react';
import {
  Contact,
  FileText,
  Image as ImageIcon,
  LayoutList,
  MapPin,
  Paperclip,
  Plus,
  Trash2,
  Type,
  X,
  type LucideIcon,
} from 'lucide-react';
import Input from '@/components/ui/Input';
import Select from '@/components/ui/Select';
import { showToast } from '@/components/ui/Toast';
import FormattedTextarea from '@/components/super-admin/whatsapp/FormattedTextarea';
import InteractiveEditor, {
  draftFromInteractive,
  interactiveFromDraft,
  newInteractiveDraft,
  type InteractiveDraft,
  type InteractiveKind,
} from '@/components/super-admin/whatsapp/InteractiveEditor';
import ReplyContentPreview from '@/components/super-admin/whatsapp/ReplyContentPreview';
import TemplatePicker from '@/components/super-admin/whatsapp/TemplatePicker';
import FormattedInput from '@/components/super-admin/whatsapp/FormattedInput';
import TemplatePreviewBubble from '@/components/super-admin/whatsapp/TemplatePreviewBubble';
import { errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  MEDIA_KIND_ACCEPT,
  MEDIA_KIND_LABEL,
  REPLY_TYPES,
  autoMediaSrc,
  replyContentProblem,
  replyContentText,
  type ReplyType,
} from '@/lib/wa-reply-content';
import {
  SAMPLE_CONTACT_NOTE,
  analyzeTemplate,
  resolveSampleToken,
  templateParamsBeyondBody,
  usesSampleContact,
} from '@/lib/whatsapp-template-vars';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import type {
  WaAutoMediaArea,
  WaReplyContent,
  WaReplyMediaKind,
  WaStoredFile,
  WaTemplate,
} from '@/types/whatsapp';
import Tooltip from '@/components/ui/Tooltip';

const TYPE_ICON: Record<ReplyType, LucideIcon> = {
  text: Type,
  media: ImageIcon,
  interactive: LayoutList,
  location: MapPin,
  contacts: Contact,
  template: FileText,
};

const MEDIA_KINDS: WaReplyMediaKind[] = ['image', 'video', 'audio', 'document', 'sticker'];

interface ContactDraft {
  name: string;
  phone: string;
  email: string;
  company: string;
  url: string;
}

const newContactDraft = (): ContactDraft => ({
  name: '',
  phone: '',
  email: '',
  company: '',
  url: '',
});

/** Everything the editor holds, for every kind (only the chosen one is the reply). */
interface EditorState {
  type: ReplyType;
  text: string;
  mediaKind: WaReplyMediaKind;
  mediaFile?: WaStoredFile;
  mediaLink: string;
  caption: string;
  filename: string;
  interactive: InteractiveDraft;
  latitude: string;
  longitude: string;
  placeName: string;
  address: string;
  contacts: ContactDraft[];
  templateId: string;
  template: WaTemplate | null;
  variables: string[];
}

function stateFrom(
  value: WaReplyContent | null | undefined,
  firstType: ReplyType = 'text',
  firstKind?: InteractiveKind,
): EditorState {
  const s: EditorState = {
    // Empty, it starts on the first kind offered (a form step offers a form alone)
    type: value?.type ?? firstType,
    text: value ? replyContentText(value) : '',
    mediaKind: 'image',
    mediaLink: '',
    caption: '',
    filename: '',
    interactive: newInteractiveDraft(firstKind),
    latitude: '',
    longitude: '',
    placeName: '',
    address: '',
    contacts: [newContactDraft()],
    templateId: '',
    template: null,
    variables: [],
  };
  if (!value) return s;
  switch (value.type) {
    case 'text':
      s.text = value.text;
      break;
    case 'media':
      s.mediaKind = value.kind;
      s.mediaFile = value.file;
      s.mediaLink = value.link ?? '';
      s.caption = value.caption ?? '';
      s.filename = value.filename ?? '';
      break;
    case 'interactive':
      s.interactive = draftFromInteractive(value.interactive);
      break;
    case 'location':
      s.latitude = String(value.latitude);
      s.longitude = String(value.longitude);
      s.placeName = value.name ?? '';
      s.address = value.address ?? '';
      break;
    case 'contacts':
      s.contacts = value.contacts.map((c) => {
        const card = c as {
          name?: { formatted_name?: string };
          phones?: Array<{ phone?: string }>;
          emails?: Array<{ email?: string }>;
          org?: { company?: string };
          urls?: Array<{ url?: string }>;
        };
        return {
          name: card.name?.formatted_name ?? '',
          phone: card.phones?.[0]?.phone ?? '',
          email: card.emails?.[0]?.email ?? '',
          company: card.org?.company ?? '',
          url: card.urls?.[0]?.url ?? '',
        };
      });
      if (s.contacts.length === 0) s.contacts = [newContactDraft()];
      break;
    case 'template':
      s.templateId = value.templateId;
      s.variables = value.variables ?? [];
      break;
    default:
      break;
  }
  return s;
}

/** The reply the editor describes, or what is missing from it. */
function build(s: EditorState): { content: WaReplyContent | null; error: string | null } {
  let content: WaReplyContent;
  switch (s.type) {
    case 'text':
      content = { type: 'text', text: s.text };
      break;
    case 'media':
      content = {
        type: 'media',
        kind: s.mediaKind,
        ...(s.mediaFile ? { file: s.mediaFile } : { link: s.mediaLink.trim() }),
        ...(s.caption.trim() && s.mediaKind !== 'audio' && s.mediaKind !== 'sticker'
          ? { caption: s.caption }
          : {}),
        ...(s.mediaKind === 'document' && s.filename.trim() ? { filename: s.filename.trim() } : {}),
      };
      break;
    case 'interactive': {
      const built = interactiveFromDraft(s.interactive);
      if (built.error !== undefined) return { content: null, error: built.error };
      content = { type: 'interactive', interactive: built.value };
      break;
    }
    case 'location':
      content = {
        type: 'location',
        latitude: s.latitude.trim() === '' ? NaN : Number(s.latitude),
        longitude: s.longitude.trim() === '' ? NaN : Number(s.longitude),
        ...(s.placeName.trim() ? { name: s.placeName.trim() } : {}),
        ...(s.address.trim() ? { address: s.address.trim() } : {}),
      };
      break;
    case 'contacts': {
      const cards = s.contacts.filter((c) => c.name.trim() || c.phone.trim());
      if (cards.some((c) => !c.name.trim())) {
        return { content: null, error: 'Every contact card needs a name' };
      }
      content = {
        type: 'contacts',
        contacts: cards.map((c) => ({
          name: { formatted_name: c.name.trim(), first_name: c.name.trim().split(/\s+/)[0] },
          ...(c.phone.trim() ? { phones: [{ phone: c.phone.trim(), type: 'CELL' }] } : {}),
          ...(c.email.trim() ? { emails: [{ email: c.email.trim(), type: 'WORK' }] } : {}),
          ...(c.company.trim() ? { org: { company: c.company.trim() } } : {}),
          ...(c.url.trim() ? { urls: [{ url: c.url.trim(), type: 'WORK' }] } : {}),
        })),
      };
      break;
    }
    case 'template': {
      if (s.template && s.template.id === s.templateId) {
        const spec = analyzeTemplate(s.template);
        if (spec.carouselCards.length > 0) {
          return {
            content: null,
            error:
              'A carousel template needs media for each card, which a saved reply cannot supply. Pick a template without cards.',
          };
        }
        const beyond = templateParamsBeyondBody(spec);
        if (beyond.length > 0) {
          return {
            content: null,
            error: `This template needs ${beyond.join(', ')}, which a saved reply cannot supply. Pick a template that needs body values alone.`,
          };
        }
      }
      content = {
        type: 'template',
        templateId: s.templateId,
        ...(s.variables.some((v) => v.trim()) ? { variables: s.variables } : {}),
      };
      break;
    }
    default:
      return { content: null, error: 'Choose what kind of message this is' };
  }
  return { content, error: replyContentProblem(content) };
}

/**
 * Any WhatsApp message, for an automatic reply: text with WhatsApp's formatting,
 * a photo, video, audio, voice note, document or sticker with its caption,
 * buttons, a list, a link button, a form, a location request, products, a
 * carousel, a location, contact cards or an approved template. With a preview
 * of what the customer will see.
 *
 * `onChange` hands back the reply, or (with a null reply) what is missing from
 * it, so the editor's owner can refuse to save until it is complete.
 */
export default function ReplyContentEditor({
  value,
  onChange,
  area,
  types,
  interactiveKinds,
  label,
  placeholder,
  maxLength = 4096,
  hint,
  id,
}: {
  value: WaReplyContent | null | undefined;
  onChange: (next: { content: WaReplyContent | null; error: string | null }) => void;
  /** Where its files are uploaded: under the path of the editor using it */
  area: WaAutoMediaArea;
  /** The kinds of message offered (all by default) */
  types?: ReplyType[];
  /** The interactive kinds offered (all by default) */
  interactiveKinds?: InteractiveKind[];
  label?: string;
  placeholder?: string;
  /** The longest a text reply may be */
  maxLength?: number;
  /** A note under the editor: the {{name}} tokens it fills in, say */
  hint?: ReactNode;
  id?: string;
}) {
  const [s, setS] = useState<EditorState>(() =>
    stateFrom(value, types?.[0], interactiveKinds?.[0]),
  );
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const update = (patch: Partial<EditorState>) => {
    const next = { ...s, ...patch };
    setS(next);
    onChange(build(next));
  };

  const offered = types ? REPLY_TYPES.filter((t) => types.includes(t.type)) : REPLY_TYPES;
  const switchType = (type: ReplyType) => {
    if (type === s.type) return;
    // The words follow: a text becomes a caption, a body, and back
    const words =
      s.type === 'text'
        ? s.text
        : s.type === 'media'
          ? s.caption
          : s.type === 'interactive'
            ? s.interactive.bodyText
            : '';
    update({
      type,
      ...(type === 'text' && !s.text.trim() ? { text: words } : {}),
      ...(type === 'media' && !s.caption.trim() ? { caption: words } : {}),
      ...(type === 'interactive' && !s.interactive.bodyText.trim()
        ? { interactive: { ...s.interactive, bodyText: words } }
        : {}),
    });
  };

  const upload = async (file: File) => {
    setUploadPct(0);
    try {
      const stored = await svc.uploadAutoMedia(area, file, setUploadPct);
      update({
        mediaFile: {
          key: stored.key,
          mime: stored.mime,
          filename: stored.filename,
          size: stored.size,
        },
        mediaKind: stored.kind,
        mediaLink: '',
        filename: s.filename || stored.filename,
      });
    } catch (err) {
      showToast.error(errorMessage(err, 'The file could not be uploaded'));
    } finally {
      setUploadPct(null);
    }
  };

  const built = build(s);
  const showPreview = s.type !== 'text' && s.type !== 'template' && built.content;

  return (
    <div id={id} className="space-y-3">
      {label && <p className="text-sm font-medium text-[var(--text)]">{label}</p>}
      {offered.length > 1 && (
        <div role="radiogroup" aria-label="Kind of message" className="flex flex-wrap gap-1.5">
          {offered.map((t) => {
            const Icon = TYPE_ICON[t.type];
            const active = s.type === t.type;
            return (
              <Tooltip key={t.type} content={t.hint} inline>
                <button
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => switchType(t.type)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                      : 'border-[var(--border)] text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {t.label}
                </button>
              </Tooltip>
            );
          })}
        </div>
      )}

      <div className={cn(showPreview && 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]')}>
        <div className="min-w-0 space-y-3">
          {s.type === 'text' && (
            <FormattedTextarea
              value={s.text}
              onChange={(text) => update({ text })}
              rows={4}
              maxLength={maxLength}
              placeholder={placeholder}
            />
          )}

          {s.type === 'media' && (
            <>
              <Select
                label="Kind"
                options={MEDIA_KINDS.map((k) => ({ value: k, label: MEDIA_KIND_LABEL[k] }))}
                value={s.mediaKind}
                onChange={(v) => update({ mediaKind: v as WaReplyMediaKind })}
                clearable={false}
              />
              <input
                ref={fileRef}
                type="file"
                accept={MEDIA_KIND_ACCEPT[s.mediaKind]}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void upload(file);
                }}
              />
              {s.mediaFile ? (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--border)] p-2">
                  {s.mediaFile.mime.startsWith('image/') ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={autoMediaSrc(s.mediaFile)}
                      alt=""
                      className="h-12 w-12 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <Paperclip className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-sm text-[var(--text)]">
                    {s.mediaFile.filename}
                  </span>
                  <button
                    type="button"
                    onClick={() => update({ mediaFile: undefined })}
                    aria-label={`Remove ${s.mediaFile.filename}`}
                    className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--error)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    disabled={uploadPct !== null}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[var(--border)] px-3 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)] disabled:opacity-60"
                  >
                    <Paperclip className="h-4 w-4" aria-hidden="true" />
                    {uploadPct !== null ? `Uploading ${uploadPct}%` : 'Upload a file'}
                  </button>
                  <div className="min-w-[12rem] flex-1">
                    <Input
                      type="url"
                      value={s.mediaLink}
                      onChange={(e) => update({ mediaLink: e.target.value })}
                      placeholder="…or its public https address"
                      aria-label="File address"
                    />
                  </div>
                </div>
              )}
              {s.mediaKind === 'document' && (
                <Input
                  label="File name the customer sees (optional)"
                  value={s.filename}
                  onChange={(e) => update({ filename: e.target.value })}
                  maxLength={240}
                />
              )}
              {s.mediaKind !== 'audio' && s.mediaKind !== 'sticker' ? (
                <FormattedTextarea
                  label="Caption (optional)"
                  value={s.caption}
                  onChange={(caption) => update({ caption })}
                  rows={3}
                  maxLength={1024}
                  placeholder={placeholder}
                />
              ) : (
                <p className="text-[11px] text-[var(--text-muted)]">
                  WhatsApp shows no caption on {s.mediaKind === 'audio' ? 'audio' : 'a sticker'}.
                </p>
              )}
            </>
          )}

          {s.type === 'interactive' && (
            <InteractiveEditor
              value={s.interactive}
              onChange={(interactive) => update({ interactive })}
              mediaTarget={{ area }}
              kinds={interactiveKinds}
            />
          )}

          {s.type === 'location' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Latitude"
                type="number"
                step="any"
                value={s.latitude}
                onChange={(e) => update({ latitude: e.target.value })}
                placeholder="12.9716"
              />
              <Input
                label="Longitude"
                type="number"
                step="any"
                value={s.longitude}
                onChange={(e) => update({ longitude: e.target.value })}
                placeholder="77.5946"
              />
              <Input
                label="Place name (optional)"
                value={s.placeName}
                onChange={(e) => update({ placeName: e.target.value })}
                maxLength={1000}
              />
              <Input
                label="Address (optional)"
                value={s.address}
                onChange={(e) => update({ address: e.target.value })}
                maxLength={1000}
              />
              <p className="text-[11px] text-[var(--text-muted)] sm:col-span-2">
                Copy the coordinates from a map: in Google Maps, right-click the place and pick the
                numbers at the top.
              </p>
            </div>
          )}

          {s.type === 'contacts' && (
            <div className="space-y-2">
              {s.contacts.map((c, i) => (
                <div key={i} className="space-y-2 rounded-lg border border-[var(--border)] p-2">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-[var(--text-muted)]">Card {i + 1}</p>
                    {s.contacts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => update({ contacts: s.contacts.filter((_, j) => j !== i) })}
                        aria-label={`Remove card ${i + 1}`}
                        className="text-[var(--text-muted)] hover:text-[var(--error)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {(
                      [
                        ['name', 'Name'],
                        ['phone', 'Phone (with country code)'],
                        ['email', 'Email (optional)'],
                        ['company', 'Company (optional)'],
                        ['url', 'Website (optional)'],
                      ] as const
                    ).map(([field, fieldLabel]) => (
                      <Input
                        key={field}
                        value={c[field]}
                        onChange={(e) =>
                          update({
                            contacts: s.contacts.map((x, j) =>
                              j === i ? { ...x, [field]: e.target.value } : x,
                            ),
                          })
                        }
                        placeholder={fieldLabel}
                        aria-label={`Card ${i + 1}: ${fieldLabel}`}
                      />
                    ))}
                  </div>
                </div>
              ))}
              {s.contacts.length < 5 && (
                <button
                  type="button"
                  onClick={() => update({ contacts: [...s.contacts, newContactDraft()] })}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a card
                </button>
              )}
            </div>
          )}

          {s.type === 'template' && (
            <div className="space-y-3">
              <TemplatePicker
                label="Approved template"
                value={s.templateId}
                onChange={(t) =>
                  // A different template has different placeholders: the old
                  // values would land in the wrong slots
                  update({ templateId: t?.id ?? '', template: t, variables: [] })
                }
                // Once per template (the picker guards it): its needs are checked then
                onResolve={(t) => update({ template: t })}
              />
              {(() => {
                const spec =
                  s.template && s.template.id === s.templateId ? analyzeTemplate(s.template) : null;
                const n = spec?.bodyPositional ?? 0;
                if (n === 0) return null;
                return (
                  <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
                    <p className="text-xs font-semibold text-[var(--text-muted)]">
                      Its values: text, or {'{{name}}'} / {'{{phone}}'} / a contact attribute
                    </p>
                    {Array.from({ length: n }, (_, vi) => (
                      <FormattedInput
                        key={vi}
                        label={`{{${vi + 1}}}`}
                        value={s.variables[vi] ?? ''}
                        placeholder="{{name}}"
                        onChange={(value) => {
                          const variables = [...s.variables];
                          variables[vi] = value;
                          update({ variables });
                        }}
                      />
                    ))}
                    <ContactFieldTokens />
                  </div>
                );
              })()}
              {/* The template as it will land, with these values */}
              {s.template &&
                s.template.id === s.templateId &&
                (() => {
                  const spec = analyzeTemplate(s.template);
                  const mapping = Array.from(
                    { length: spec.bodyPositional },
                    (_, vi) => s.variables[vi] ?? '',
                  );
                  return (
                    <TemplatePreviewBubble
                      template={s.template}
                      values={{ bodyParams: mapping.map(resolveSampleToken) }}
                      note={usesSampleContact(mapping) ? SAMPLE_CONTACT_NOTE : undefined}
                    />
                  );
                })()}
            </div>
          )}

          {built.error && s.type !== 'text' && (
            <p className="text-[11px] text-[var(--text-muted)]">To finish: {built.error}</p>
          )}
          {hint && <div className="text-[11px] text-[var(--text-muted)]">{hint}</div>}
        </div>

        {showPreview && built.content && (
          <div className="min-w-0">
            <p className="mb-1 text-[10px] font-semibold tracking-wide text-[var(--text-muted)] uppercase">
              Preview
            </p>
            <ReplyContentPreview
              content={built.content}
              templateName={s.template?.name}
              className="max-w-full"
            />
          </div>
        )}
      </div>
    </div>
  );
}
