/**
 * Tests for the pure helpers of rich automatic replies (utils/wa-reply-content):
 * reading a stored column back, the plain-text form kept beside the content,
 * the text/content split a save writes, and the files a reply names.
 */
import {
  contentListFiles,
  fileAsContent,
  readReplyContent,
  replyContentFiles,
  replyContentText,
  splitReplyContent,
  type WaReplyContent,
} from '../wa-reply-content';

const file = (n: number) => ({
  key: `whatsapp-auto-media/00000000-0000-4000-8000-00000000000${n}.jpg`,
  mime: 'image/jpeg',
  filename: `photo${n}.jpg`,
  size: 1000 + n,
});

describe('readReplyContent', () => {
  it('reads a stored reply back, and nothing else', () => {
    expect(readReplyContent({ type: 'text', text: 'Hi' })).toEqual({ type: 'text', text: 'Hi' });
    expect(readReplyContent(null)).toBeNull();
    expect(readReplyContent('text')).toBeNull();
    expect(readReplyContent([{ type: 'text' }])).toBeNull();
    expect(readReplyContent({ type: 'sms', text: 'Hi' })).toBeNull();
  });
});

describe('replyContentText', () => {
  it('is the text, caption or body, else what the message is', () => {
    expect(
      replyContentText({ type: 'media', kind: 'image', file: file(1), caption: ' Look ' })
    ).toBe('Look');
    expect(replyContentText({ type: 'media', kind: 'image', file: file(1) })).toBe('Photo');
    expect(replyContentText({ type: 'media', kind: 'document', file: file(1) })).toBe('photo1.jpg');
    expect(
      replyContentText({
        type: 'interactive',
        interactive: { kind: 'button', bodyText: 'Pick one', buttons: [] },
      })
    ).toBe('Pick one');
    expect(replyContentText({ type: 'location', latitude: 1, longitude: 2 })).toBe('Location');
    expect(
      replyContentText({ type: 'contacts', contacts: [{ name: { formatted_name: 'Asha' } }] })
    ).toBe('Contact: Asha');
    expect(replyContentText({ type: 'template', templateId: 't1' })).toBe('Template');
  });
});

describe('splitReplyContent', () => {
  it('keeps text alone in the text column, and anything else in both', () => {
    expect(splitReplyContent({ type: 'text', text: 'Hello' })).toEqual({
      text: 'Hello',
      content: null,
    });
    const photo: WaReplyContent = { type: 'media', kind: 'image', file: file(1), caption: 'Hi' };
    expect(splitReplyContent(photo)).toEqual({ text: 'Hi', content: photo });
    expect(splitReplyContent(null)).toEqual({ text: null, content: null });
  });
});

describe('replyContentFiles', () => {
  it("finds a file's every place: the media, an interactive header, each card", () => {
    expect(replyContentFiles({ type: 'media', kind: 'image', file: file(1) })).toEqual([file(1)]);
    expect(
      replyContentFiles({
        type: 'interactive',
        interactive: {
          kind: 'carousel',
          bodyText: 'Pick',
          header: { type: 'image', file: file(2) },
          cards: [
            { header: { type: 'image', file: file(3) } },
            { header: { type: 'video', link: 'https://x/v.mp4' } },
          ],
        },
      })
    ).toEqual([file(2), file(3)]);
    expect(replyContentFiles({ type: 'media', kind: 'image', link: 'https://x/y.jpg' })).toEqual(
      []
    );
  });

  it('reads a list of parts, a menu header among them', () => {
    expect(
      contentListFiles([
        { type: 'media', kind: 'video', file: file(1) },
        fileAsContent(file(2)),
        null,
        undefined,
      ])
    ).toEqual([file(1), file(2)]);
  });
});
