/**
 * Outgoing mail may attach only a file staged for it (found 21 Dec 2026):
 * a reply, a campaign or the staff mailbox used to load any stored key named
 * in the request, so anyone who could send mail could attach a résumé, an
 * invoice or an identity document by typing its key.
 */
const downloadFileFromR2 = jest.fn();

jest.mock('../storage.service', () => ({
  downloadFileFromR2: (...args: unknown[]) => downloadFileFromR2(...args),
  putBufferToR2: jest.fn(),
}));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { isOutboundAttachmentKey } from '../../storage/kinds';
import { resolveOutboundAttachments } from '../email-attachment.service';
import { emailMailboxSendSchema, emailReplySchema } from '../../schemas/email.schema';

const STAGED = 'email-outbound/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70/offer letter (1).pdf';

beforeEach(() => {
  jest.clearAllMocks();
  downloadFileFromR2.mockResolvedValue(Buffer.from('%PDF'));
});

describe('which keys a send may name', () => {
  it('a file staged by an upload route', () => {
    expect(isOutboundAttachmentKey(STAGED)).toBe(true);
  });

  it('never another stored file, or a path that leaves the staged one', () => {
    for (const key of [
      'resumes/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70.pdf',
      'verification-docs/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70.pdf',
      'invoices/pdf/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70.pdf',
      'email-outbound/not-a-uuid/a.pdf',
      'email-outbound/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70/../../resumes/a.pdf',
      'email-outbound/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70/',
      '/email-outbound/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70/a.pdf',
    ]) {
      expect(isOutboundAttachmentKey(key)).toBe(false);
    }
  });
});

describe('resolveOutboundAttachments (replies and campaigns)', () => {
  it('loads a staged file', async () => {
    await expect(
      resolveOutboundAttachments([{ key: STAGED, filename: 'offer.pdf', mime: 'application/pdf' }])
    ).resolves.toEqual([
      { filename: 'offer.pdf', content: Buffer.from('%PDF'), contentType: 'application/pdf' },
    ]);
  });

  it('refuses any other stored file without reading it (a stored campaign may predate the check)', async () => {
    await expect(
      resolveOutboundAttachments([
        { key: 'verification-docs/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70.pdf', filename: 'id.pdf' },
      ])
    ).rejects.toMatchObject({ statusCode: 400, code: 'EMAIL_ATTACHMENT_NOT_STAGED' });
    expect(downloadFileFromR2).not.toHaveBeenCalled();
  });
});

describe('the requests', () => {
  it('a reply naming another stored file is refused at the door', () => {
    const bad = emailReplySchema.body.safeParse({
      body: 'Hello',
      attachments: [
        { key: 'resumes/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70.pdf', filename: 'cv.pdf' },
      ],
    });
    expect(bad.success).toBe(false);
    const good = emailReplySchema.body.safeParse({
      body: 'Hello',
      attachments: [{ key: STAGED, filename: 'offer.pdf' }],
    });
    expect(good.success).toBe(true);
  });

  it('so is a staff mailbox send', () => {
    const bad = emailMailboxSendSchema.body.safeParse({
      to: ['someone@example.com'],
      attachments: [
        { key: 'invoices/pdf/0b9f6f1e-7c1d-4a52-9d36-5f2c8e1a4b70.pdf', filename: 'x.pdf' },
      ],
    });
    expect(bad.success).toBe(false);
  });
});
