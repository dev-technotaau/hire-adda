import type { WaScheduledMessage } from '@/types/whatsapp';

/**
 * The one-line preview of what a scheduled row will send.
 *
 * Shared by the conversation's own panel and the global queue so the two
 * cannot describe the same row differently. A template row names its
 * template: "Template message" told the operator nothing about which of a
 * dozen follow-ups was about to go out.
 */
export function scheduledPreview(row: WaScheduledMessage): string {
  if (row.kind === 'template') {
    // The template was deleted after the row was sent or cancelled (a pending
    // row keeps its template from being deleted)
    if (!row.templateId) return 'Template (deleted)';
    const name = row.template?.name ?? 'Template message';
    const files =
      (row.mediaFilename ? 1 : 0) +
      (row.templateParams?.carouselCards?.filter((c) => c.file).length ?? 0);
    return files > 0 ? `${name} · ${files} file${files === 1 ? '' : 's'}` : name;
  }
  // A file row carries no `text` — without this it read as an empty "Text
  // message" and the operator could not tell what was about to go out.
  if (row.kind === 'media') return row.caption?.trim() || row.mediaFilename || 'File';
  return row.text?.trim() || 'Text message';
}
