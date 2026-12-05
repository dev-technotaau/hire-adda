'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import { promptDialog } from '@/components/ui/dialog-service';
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Strikethrough,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  List,
  ListOrdered,
  Quote,
  Minus,
  AlignLeft,
  AlignCenter,
  AlignRight,
  Link as LinkIcon,
  Unlink,
  Highlighter,
  Baseline,
  Undo,
  Redo,
  RemoveFormatting,
  Smile,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { isRichTextEmpty } from '@/lib/rich-text';
import {
  HEADING_LEVELS,
  richTextExtensions,
  toggleListByLines,
  type RichTextKind,
} from '@/lib/rich-text-extensions';
import {
  chatTextHtml,
  cleanPastedHtml,
  normalisePageHeadings,
  plainTextListsHtml,
} from '@/lib/rich-text-paste';
import type { PostPanel } from './RichTextPostTools';
import Tooltip from './Tooltip';

// Only for posts, and only once opened: it brings the whole emoji list
const PostToolStrip = dynamic(() => import('./RichTextPostTools').then((m) => m.PostToolStrip), {
  ssr: false,
});

export type { RichTextKind };

const HEADING_ICONS = { 1: Heading1, 2: Heading2, 3: Heading3, 4: Heading4 } as const;
/** Page fields' headings by what they are; an email's by level */
const PAGE_HEADING_TITLES: Record<number, string> = {
  2: 'Heading',
  3: 'Subheading',
  4: 'Small heading',
};
const headingTitle = (kind: RichTextKind, level: number): string => {
  if (kind === 'post') return level === 3 ? 'Heading' : 'Subheading';
  return kind === 'page' ? PAGE_HEADING_TITLES[level] : `Heading ${level}`;
};

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  /** Default `page`. Email editors pass `email`, community posts `post`. */
  kind?: RichTextKind;
  label?: string;
  placeholder?: string;
  error?: string;
  required?: boolean;
  className?: string;
  /**
   * Render read-only.
   *
   * Needed because TipTap is contentEditable, not a form control, so a
   * wrapping `<fieldset disabled>` does NOT reach it. Without this, the
   * admin soft-lock's read-only mode left every rich-text field fully
   * editable while all the plain inputs around them were inert.
   */
  disabled?: boolean;
  /**
   * The TipTap instance once it exists, for callers that insert at the
   * cursor (canned replies) rather than replace the whole value.
   */
  onEditorReady?: (editor: Editor | null) => void;
  /** Extra classes for the editable area (e.g. a taller composer). */
  contentClassName?: string;
}

function ToolbarButton({
  onClick,
  active,
  disabled,
  children,
  title,
}: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
  title: string;
}) {
  return (
    <Tooltip content={title}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        // Its tooltip only describes it, so it needs a name of its own
        aria-label={title}
        aria-pressed={active}
        className={cn(
          'rounded p-1.5 transition-colors',
          active
            ? 'bg-primary/10 text-primary'
            : 'text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]',
          disabled && 'cursor-not-allowed opacity-40',
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}

const Divider = () => <div className="mx-1 h-5 w-px bg-[var(--border)]" />;

function Toolbar({
  editor,
  kind,
  panel,
  onPanel,
}: {
  editor: Editor;
  kind: RichTextKind;
  /** A post's colours, highlights or emoji, when one is open */
  panel: PostPanel | null;
  onPanel: (panel: PostPanel | null) => void;
}) {
  const headingLevels = HEADING_LEVELS[kind].slice(0, 3) as Array<1 | 2 | 3 | 4>;
  const setLink = async () => {
    const previousUrl = editor.getAttributes('link').href as string | undefined;
    const url = await promptDialog({
      title: 'Insert link',
      label: 'URL',
      defaultValue: previousUrl || 'https://',
    });
    if (url === null) return;
    if (url === '') {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      return;
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
  };

  const iconSize = 'h-4 w-4';
  const currentColor = (editor.getAttributes('textStyle').color as string | undefined) ?? '#111827';

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b border-[var(--border)] px-2 py-1.5">
      {/* Inline marks */}
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBold().run()}
        active={editor.isActive('bold')}
        title="Bold"
      >
        <Bold className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleItalic().run()}
        active={editor.isActive('italic')}
        title="Italic"
      >
        <Italic className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleUnderline().run()}
        active={editor.isActive('underline')}
        title="Underline"
      >
        <UnderlineIcon className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleStrike().run()}
        active={editor.isActive('strike')}
        title="Strikethrough"
      >
        <Strikethrough className={iconSize} />
      </ToolbarButton>

      {/* Text color + highlight. A post's come from the feed's own colours. */}
      {kind === 'post' ? (
        <>
          <ToolbarButton
            onClick={() => onPanel(panel === 'colour' ? null : 'colour')}
            active={panel === 'colour'}
            title="Text colour"
          >
            <Baseline className={iconSize} style={{ color: currentColor }} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => onPanel(panel === 'highlight' ? null : 'highlight')}
            active={panel === 'highlight' || editor.isActive('highlight')}
            title="Highlight"
          >
            <Highlighter className={iconSize} />
          </ToolbarButton>
          <ToolbarButton
            onClick={() => onPanel(panel === 'emoji' ? null : 'emoji')}
            active={panel === 'emoji'}
            title="Emoji"
          >
            <Smile className={iconSize} />
          </ToolbarButton>
        </>
      ) : (
        <>
          <Tooltip content="Text color">
            <label className="relative flex cursor-pointer items-center rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text)]">
              <Baseline className={iconSize} style={{ color: currentColor }} />
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(currentColor) ? currentColor : '#111827'}
                onChange={(e) => editor.chain().focus().setColor(e.target.value).run()}
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                aria-label="Text color"
              />
            </label>
          </Tooltip>
          <ToolbarButton
            onClick={() => editor.chain().focus().toggleHighlight().run()}
            active={editor.isActive('highlight')}
            title="Highlight"
          >
            <Highlighter className={iconSize} />
          </ToolbarButton>
        </>
      )}

      <Divider />

      {/* Headings: the levels this kind keeps, so what's written is what's saved */}
      {headingLevels.map((level) => {
        const Icon = HEADING_ICONS[level];
        return (
          <ToolbarButton
            key={level}
            onClick={() => editor.chain().focus().toggleHeading({ level }).run()}
            active={editor.isActive('heading', { level })}
            title={headingTitle(kind, level)}
          >
            <Icon className={iconSize} />
          </ToolbarButton>
        );
      })}

      <Divider />

      {/* Lists + blocks. A list has an item for every line, also the lines a
          pasted message keeps together (toggleListByLines) */}
      <ToolbarButton
        onClick={() => toggleListByLines(editor, 'bulletList')}
        active={editor.isActive('bulletList')}
        title="Bullet list"
      >
        <List className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => toggleListByLines(editor, 'orderedList')}
        active={editor.isActive('orderedList')}
        title="Numbered list"
      >
        <ListOrdered className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
        active={editor.isActive('blockquote')}
        title="Quote"
      >
        <Quote className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().setHorizontalRule().run()}
        title="Divider"
      >
        <Minus className={iconSize} />
      </ToolbarButton>

      <Divider />

      {/* Alignment */}
      <ToolbarButton
        onClick={() => editor.chain().focus().setTextAlign('left').run()}
        active={editor.isActive({ textAlign: 'left' })}
        title="Align left"
      >
        <AlignLeft className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().setTextAlign('center').run()}
        active={editor.isActive({ textAlign: 'center' })}
        title="Align center"
      >
        <AlignCenter className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().setTextAlign('right').run()}
        active={editor.isActive({ textAlign: 'right' })}
        title="Align right"
      >
        <AlignRight className={iconSize} />
      </ToolbarButton>

      <Divider />

      {/* Links */}
      <ToolbarButton onClick={setLink} active={editor.isActive('link')} title="Add link">
        <LinkIcon className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().extendMarkRange('link').unsetLink().run()}
        disabled={!editor.isActive('link')}
        title="Remove link"
      >
        <Unlink className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}
        title="Clear formatting"
      >
        <RemoveFormatting className={iconSize} />
      </ToolbarButton>

      <Divider />

      {/* History */}
      <ToolbarButton
        onClick={() => editor.chain().focus().undo().run()}
        disabled={!editor.can().undo()}
        title="Undo"
      >
        <Undo className={iconSize} />
      </ToolbarButton>
      <ToolbarButton
        onClick={() => editor.chain().focus().redo().run()}
        disabled={!editor.can().redo()}
        title="Redo"
      >
        <Redo className={iconSize} />
      </ToolbarButton>
    </div>
  );
}

export default function RichTextEditor({
  value,
  onChange,
  kind = 'page',
  label,
  placeholder,
  error,
  required,
  className,
  disabled = false,
  onEditorReady,
  contentClassName,
}: RichTextEditorProps) {
  const [panel, setPanel] = useState<PostPanel | null>(null);
  // A page's headings at the levels it keeps, so loading never turns one into text
  const shown = (html: string) => (kind === 'page' ? normalisePageHeadings(html) : html);
  const editor = useEditor({
    immediatelyRender: false,
    // Initial value only — TipTap reads this once at construction, so a
    // later `disabled` flip needs `setEditable` (below). Passing it here as
    // well means an editor that mounts already-disabled starts correct.
    editable: !disabled,
    extensions: richTextExtensions(kind, placeholder),
    content: shown(value),
    editorProps: {
      // What a paste brings in: no other source's colours, Word's text
      // bullets as lists, headings at this kind's levels (lib/rich-text-paste)
      transformPastedHTML: (html) =>
        cleanPastedHtml(html, {
          pageHeadings: kind === 'page',
          ...(kind === 'post' ? { postHeadings: true } : {}),
        }),
      // A list pasted as plain text (WhatsApp, Notepad) becomes a list. In a
      // post, WhatsApp's *bold*, _italic_ and ~strikethrough~ do as well.
      handlePaste: (view, event) => {
        const data = event.clipboardData;
        if (!data || data.getData('text/html')) return false;
        if (view.state.selection.$from.parent.type.spec.code) return false;
        const text = data.getData('text/plain');
        const html = kind === 'post' ? chatTextHtml(text) : plainTextListsHtml(text);
        return html ? view.pasteHTML(html, event) : false;
      },
    },
    onUpdate: ({ editor: e }) => {
      onChange(e.getHTML());
    },
  });

  /**
   * Apply `disabled` changes AFTER mount.
   *
   * `useEditor`'s config is read once at construction, so the initial
   * `editable` above never updates. Without this the admin soft-lock's
   * read-only mode had no effect on any rich-text field in practice: the
   * lock is acquired asynchronously, so `disabled` is virtually always
   * false on the render that constructs the editor and true only later.
   */
  useEffect(() => {
    if (editor && editor.isEditable === disabled) {
      editor.setEditable(!disabled);
    }
  }, [editor, disabled]);

  /**
   * Follow `value` when the caller changes it.
   *
   * `content` above is read once, so before this a parent clearing the
   * field after a send (`setValue('')`) left the old text on screen, and a
   * value loaded after mount never appeared. Typing round-trips through
   * `onChange` and comes back equal, so this only acts on outside changes.
   * Empty and "<p></p>" count as the same, so an empty editor isn't reset
   * under the cursor.
   */
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const next = kind === 'page' ? normalisePageHeadings(value || '') : value || '';
    if (next === editor.getHTML()) return;
    if (isRichTextEmpty(value) && editor.isEmpty) return;
    editor.commands.setContent(next, { emitUpdate: false });
  }, [editor, value, kind]);

  useEffect(() => {
    onEditorReady?.(editor ?? null);
  }, [editor, onEditorReady]);

  return (
    <div className={cn('w-full', className)}>
      {label && (
        <label className="mb-1.5 block text-sm font-medium text-[var(--text)]">
          {label}
          {required && <span className="text-error ml-0.5">*</span>}
        </label>
      )}
      <div
        className={cn(
          'overflow-hidden rounded-lg border border-[var(--border)] bg-white transition-colors',
          'focus-within:border-primary focus-within:ring-primary/20 focus-within:ring-2',
          error && 'border-error focus-within:border-error focus-within:ring-error/20',
          disabled && 'cursor-not-allowed bg-[var(--bg-secondary)] opacity-60',
        )}
      >
        {editor && !disabled && (
          <Toolbar editor={editor} kind={kind} panel={panel} onPanel={setPanel} />
        )}
        {editor && !disabled && kind === 'post' && panel && (
          <PostToolStrip editor={editor} panel={panel} />
        )}
        <EditorContent
          editor={editor}
          className={cn(
            'prose prose-sm min-h-[120px] max-w-none px-3 py-2 text-sm text-[var(--text)] [&_.is-editor-empty:first-child::before]:pointer-events-none [&_.is-editor-empty:first-child::before]:float-left [&_.is-editor-empty:first-child::before]:h-0 [&_.is-editor-empty:first-child::before]:text-[var(--text-muted)] [&_.is-editor-empty:first-child::before]:content-[attr(data-placeholder)] [&_.tiptap]:min-h-[100px] [&_.tiptap]:outline-none',
            contentClassName,
          )}
        />
      </div>
      {error && <p className="text-error mt-1 text-sm">{error}</p>}
    </div>
  );
}
