'use client';

import {
  Contact,
  ExternalLink,
  FileText,
  Film,
  List,
  MapPin,
  MessageSquareReply,
  Music,
  Package,
  Paperclip,
  ShoppingBag,
  Sticker,
} from 'lucide-react';
import MessageText from '@/components/super-admin/whatsapp/MessageText';
import { cn } from '@/lib/utils';
import { MEDIA_KIND_LABEL, autoMediaSrc } from '@/lib/wa-reply-content';
import type { WaReplyContent, WaStoredFile, WaStoredInteractive } from '@/types/whatsapp';

/** A file's preview: our own photos are shown; a linked one is named (the page can't load other hosts). */
function MediaBox({
  kind,
  file,
  link,
  name,
}: {
  kind: string;
  file?: WaStoredFile;
  link?: string;
  name?: string;
}) {
  if (file && (kind === 'image' || kind === 'sticker')) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={autoMediaSrc(file)}
        alt=""
        className={cn(
          'w-full rounded-md object-cover',
          kind === 'sticker' ? 'h-24 w-24 bg-transparent object-contain' : 'max-h-48',
        )}
      />
    );
  }
  if (file && kind === 'video') {
    return (
      <video
        src={autoMediaSrc(file)}
        className="max-h-48 w-full rounded-md bg-black"
        controls
        preload="metadata"
      />
    );
  }
  if (file && kind === 'audio') {
    return <audio src={autoMediaSrc(file)} controls preload="none" className="w-full" />;
  }
  const Icon =
    kind === 'video' ? Film : kind === 'audio' ? Music : kind === 'sticker' ? Sticker : FileText;
  return (
    <div className="flex items-center gap-2 rounded-md bg-black/5 px-2.5 py-2 text-xs text-[var(--text-secondary)]">
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {name || file?.filename || link || MEDIA_KIND_LABEL[kind as keyof typeof MEDIA_KIND_LABEL]}
      </span>
    </div>
  );
}

/** The tappable line under an interactive message, as WhatsApp draws it. */
function ActionRow({ icon: Icon, label }: { icon: typeof List; label: string }) {
  return (
    <div className="flex items-center justify-center gap-1.5 border-t border-black/10 py-1.5 text-xs font-medium text-sky-700">
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="truncate">{label}</span>
    </div>
  );
}

function InteractivePreview({ i }: { i: WaStoredInteractive }) {
  const header = i.header;
  return (
    <>
      <div className="space-y-1.5 px-2.5 pt-2 pb-1.5">
        {header?.type === 'text' && header.text && (
          <p className="text-sm font-semibold text-[var(--text)]">{header.text}</p>
        )}
        {header && header.type !== 'text' && (
          <MediaBox
            kind={header.type}
            file={header.file}
            link={header.link}
            name={header.filename || (header.id ? 'Uploaded file' : undefined)}
          />
        )}
        {i.kind === 'product_list' && i.headerText && (
          <p className="text-sm font-semibold text-[var(--text)]">{i.headerText}</p>
        )}
        <MessageText text={i.bodyText} className="text-sm text-[var(--text)]" />
        {i.footerText && (
          <MessageText text={i.footerText} className="text-[11px] text-[var(--text-muted)]" />
        )}
      </div>
      {i.kind === 'button' &&
        (i.buttons ?? []).map((b) => (
          <ActionRow key={b.id} icon={MessageSquareReply} label={b.title} />
        ))}
      {i.kind === 'list' && <ActionRow icon={List} label={i.listButton || 'Menu'} />}
      {i.kind === 'cta_url' && <ActionRow icon={ExternalLink} label={i.ctaText || 'Open'} />}
      {i.kind === 'flow' && <ActionRow icon={FileText} label={i.flowCta || 'Open'} />}
      {i.kind === 'location_request_message' && <ActionRow icon={MapPin} label="Send location" />}
      {i.kind === 'address_message' && <ActionRow icon={MapPin} label="Provide address" />}
      {i.kind === 'catalog_message' && <ActionRow icon={ShoppingBag} label="View catalog" />}
      {i.kind === 'product' && <ActionRow icon={Package} label="View" />}
      {i.kind === 'product_list' && <ActionRow icon={ShoppingBag} label="View items" />}
      {i.kind === 'product_carousel' && (
        <p className="px-2.5 pb-2 text-[11px] text-[var(--text-muted)]">
          {(i.carouselProductIds ?? []).length} product cards
        </p>
      )}
      {i.kind === 'carousel' && (
        <div className="flex gap-2 overflow-x-auto px-2.5 pb-2">
          {(i.cards ?? []).map((card, n) => (
            <div
              key={n}
              className="w-36 shrink-0 overflow-hidden rounded-md border border-black/10 bg-white"
            >
              <MediaBox kind={card.header.type} file={card.header.file} link={card.header.link} />
              {card.body && (
                <MessageText
                  text={card.body}
                  className="px-1.5 pt-1 text-[11px] text-[var(--text)]"
                />
              )}
              {card.cta && <ActionRow icon={ExternalLink} label={card.cta.text} />}
              {(card.buttons ?? []).map((b) => (
                <ActionRow key={b.id} icon={MessageSquareReply} label={b.title} />
              ))}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * Roughly how a reply looks in the customer's WhatsApp: its text with WhatsApp's
 * formatting, its photo or file, its buttons or list, its location or card.
 * A guide while editing, not WhatsApp's own rendering.
 */
export default function ReplyContentPreview({
  content,
  templateName,
  className,
}: {
  content: WaReplyContent;
  /** A template reply's name, when the caller knows it */
  templateName?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'max-w-xs overflow-hidden rounded-lg rounded-tr-none bg-[#d9fdd3] shadow-sm',
        className,
      )}
    >
      {content.type === 'text' && (
        <MessageText text={content.text} className="px-2.5 py-2 text-sm text-[var(--text)]" />
      )}
      {content.type === 'media' && (
        <div className="space-y-1.5 p-1.5">
          <MediaBox
            kind={content.kind}
            file={content.file}
            link={content.link}
            name={content.filename}
          />
          {content.caption && content.kind !== 'audio' && content.kind !== 'sticker' && (
            <MessageText
              text={content.caption}
              className="px-1 pb-0.5 text-sm text-[var(--text)]"
            />
          )}
        </div>
      )}
      {content.type === 'interactive' && <InteractivePreview i={content.interactive} />}
      {content.type === 'location' && (
        <div className="flex items-start gap-2 px-2.5 py-2">
          <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
          <div className="min-w-0 text-sm text-[var(--text)]">
            <p className="font-medium">{content.name || 'Location'}</p>
            {content.address && (
              <p className="text-xs text-[var(--text-secondary)]">{content.address}</p>
            )}
            <p className="text-[11px] text-[var(--text-muted)]">
              {content.latitude}, {content.longitude}
            </p>
          </div>
        </div>
      )}
      {content.type === 'contacts' &&
        content.contacts.map((c, n) => {
          const name = (c as { name?: { formatted_name?: string } }).name?.formatted_name;
          return (
            <div key={n} className="flex items-center gap-2 px-2.5 py-2 text-sm text-[var(--text)]">
              <Contact className="h-5 w-5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
              <span className="truncate">{name || 'Contact'}</span>
            </div>
          );
        })}
      {content.type === 'template' && (
        <div className="flex items-center gap-2 px-2.5 py-2 text-sm text-[var(--text)]">
          <Paperclip className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
          <span className="truncate">Template{templateName ? `: ${templateName}` : ''}</span>
        </div>
      )}
    </div>
  );
}
