/**
 * notifications_dispatched_total counts a channel only when something goes out
 * on it (6 Dec 2026). A notification with no email or WhatsApp message of its
 * own was counted there all the same, and so was a WhatsApp one the inbox's
 * opt-out list stopped. A WhatsApp notification now also names its account
 * (the send's notice tag: utils/whatsapp-notice-tag).
 */

const mockPrisma = {
  notification: { create: jest.fn() },
  user: { findUnique: jest.fn() },
  candidateProfile: { findUnique: jest.fn() },
  waContact: { findUnique: jest.fn() },
};
const mockEmailAdd = jest.fn();
const mockWhatsappAdd = jest.fn();
const mockCounted = { inc: jest.fn() };

jest.mock('../../config/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../../config/logger', () => ({
  __esModule: true,
  default: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../jobs/email.queue', () => ({
  emailQueue: { add: (...args: unknown[]) => mockEmailAdd(...args) },
}));
jest.mock('../../jobs/whatsapp.queue', () => ({
  whatsappQueue: { add: (...args: unknown[]) => mockWhatsappAdd(...args) },
}));
jest.mock('../../jobs/fcm.queue', () => ({ fcmQueue: { add: jest.fn() } }));
jest.mock('../../jobs/web-push.queue', () => ({ webPushQueue: { add: jest.fn() } }));
jest.mock('../whatsapp-contact.service', () => ({ normalizeWaPhone: (phone: string) => phone }));
jest.mock('../digest-policy.service', () => ({ DIGEST_CATEGORIES: {} }));
jest.mock('../staff-work-items', () => ({ workItem: jest.fn() }));
jest.mock('../../utils/notification-metrics', () => ({
  ...jest.requireActual('../../utils/notification-metrics'),
  notificationsDispatchedTotal: mockCounted,
}));

import { notificationService } from '../notification.service';

const USER = '0b8f6a0e-6c1f-4b6e-9d55-0d6f2f1f7a10';
const base = {
  userId: USER,
  title: 'Payment received',
  message: 'Thank you',
  category: 'billing',
  skipKafkaEvent: true,
};
const emailOptions = {
  to: 'asha@example.com',
  subject: 'Payment received',
  html: '<p>Thank you</p>',
};
const whatsappOptions = {
  to: '+919800000001',
  templateName: 'billing_payment_success',
  components: [],
};
/** The channels counted, in order */
const counted = () =>
  mockCounted.inc.mock.calls.map(([labels]: [{ channel: string }]) => labels.channel).sort();

beforeEach(() => {
  jest.clearAllMocks();
  mockPrisma.notification.create.mockResolvedValue({ id: 'n1' });
  // No saved preferences: every channel allowed
  mockPrisma.user.findUnique.mockResolvedValue(null);
  mockPrisma.waContact.findUnique.mockResolvedValue(null);
  mockEmailAdd.mockResolvedValue(undefined);
  mockWhatsappAdd.mockResolvedValue(undefined);
});

describe('notifications handed to a channel', () => {
  it('counts no channel the notification has nothing for', async () => {
    await notificationService.send({ ...base, channels: ['email', 'whatsapp'] });
    expect(counted()).toEqual([]);
    expect(mockEmailAdd).not.toHaveBeenCalled();
    expect(mockWhatsappAdd).not.toHaveBeenCalled();
  });

  it('counts each channel something goes out on, once, and names the account to WhatsApp', async () => {
    await notificationService.send({
      ...base,
      channels: ['email', 'whatsapp'],
      emailOptions,
      whatsappOptions,
    });
    expect(counted()).toEqual(['email', 'whatsapp']);
    expect(mockCounted.inc).toHaveBeenCalledWith({ channel: 'whatsapp', category: 'billing' });
    expect(mockWhatsappAdd).toHaveBeenCalledWith(
      'send-whatsapp',
      expect.objectContaining({ templateName: 'billing_payment_success', userId: USER }),
      {}
    );
  });

  it('does not count a WhatsApp notification the opt-out list stops', async () => {
    mockPrisma.waContact.findUnique.mockResolvedValue({
      isBlocked: false,
      optInStatus: 'OPTED_OUT',
    });
    await notificationService.send({
      ...base,
      channels: ['email', 'whatsapp'],
      emailOptions,
      whatsappOptions,
    });
    expect(counted()).toEqual(['email']);
    expect(mockWhatsappAdd).not.toHaveBeenCalled();
  });

  it('does not count a WhatsApp notification that could not be queued', async () => {
    mockWhatsappAdd.mockRejectedValue(new Error('Redis down'));
    await notificationService.send({ ...base, channels: ['whatsapp'], whatsappOptions });
    expect(counted()).toEqual([]);
  });
});
