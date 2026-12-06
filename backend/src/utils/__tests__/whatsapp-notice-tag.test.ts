import { isNoticeTag, noticeTag, readNoticeTag } from '../whatsapp-notice-tag';

/**
 * The tag on the WhatsApp codes and notices the app sends itself (6 Dec 2026):
 * Meta echoes it on each delivery callback, which is how a callback for a send
 * with no message row names its template and its account.
 */

const USER = '0b8f6a0e-6c1f-4b6e-9d55-0d6f2f1f7a10';

describe('a notice tag', () => {
  it('names the template, and the account when there is one', () => {
    expect(noticeTag('auth_otp', USER)).toBe(`notice:v1:auth_otp:${USER}`);
    expect(noticeTag('welcome_message')).toBe('notice:v1:welcome_message');
    expect(readNoticeTag(`notice:v1:auth_otp:${USER}`)).toEqual({
      template: 'auth_otp',
      userId: USER,
    });
    expect(readNoticeTag('notice:v1:welcome_message')).toEqual({
      template: 'welcome_message',
      userId: null,
    });
  });

  it('leaves out an account id that isn’t one, and skips a template Meta wouldn’t accept', () => {
    expect(noticeTag('auth_otp', 'not-a-uuid')).toBe('notice:v1:auth_otp');
    expect(noticeTag('Auth OTP', USER)).toBeNull();
    expect(noticeTag('', USER)).toBeNull();
  });

  it('is never read from anything else', () => {
    // The inbox's own sends carry their WaMessage id: a bare UUID
    expect(readNoticeTag(USER)).toBeNull();
    expect(readNoticeTag('notice:v2:auth_otp')).toBeNull();
    expect(readNoticeTag('notice:v1:')).toBeNull();
    expect(readNoticeTag('notice:v1:auth otp')).toBeNull();
    expect(readNoticeTag(`notice:v1:auth_otp:${USER}:extra`)).toBeNull();
    expect(readNoticeTag('notice:v1:auth_otp:zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz')).toBeNull();
    expect(readNoticeTag(null)).toBeNull();
    expect(readNoticeTag(42)).toBeNull();
    expect(isNoticeTag(`notice:v1:auth_otp:${USER}`)).toBe(true);
    expect(isNoticeTag('anything')).toBe(false);
  });

  it('fits Meta’s limit on biz_opaque_callback_data (512 characters)', () => {
    expect((noticeTag('a'.repeat(200), USER) ?? '').length).toBeLessThanOrEqual(512);
  });
});
