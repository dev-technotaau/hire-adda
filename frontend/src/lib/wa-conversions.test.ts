/**
 * Tests for how conversion values and their Conversions API state read
 * (wa-conversions): the same on the conversation panel, the campaign page and
 * analytics.
 *
 * Every screen printed ₹ beside conversion values whatever currency Meta was
 * being told, so a business recording in another currency saw one and
 * reported the other.
 */
import { canResendToMeta, CAPI_STATUS_LABEL, formatConversionValue } from './wa-conversions';

describe('formatConversionValue', () => {
  it('shows rupees from paise, with the paise', () => {
    expect(formatConversionValue(123450, 'INR')).toBe('₹1,234.50');
    expect(formatConversionValue(12345678, 'INR')).toBe('₹1,23,456.78');
  });

  it('shows the configured currency, not ₹', () => {
    expect(formatConversionValue(123450, 'USD')).toBe('$1,234.50');
    expect(formatConversionValue(5000, 'EUR')).toBe('€50.00');
  });

  it('still names a currency the browser does not know', () => {
    expect(formatConversionValue(5000, 'ZZZZ')).toBe('ZZZZ 50');
  });
});

describe('canResendToMeta', () => {
  it('offers a resend only for a conversion Meta does not have', () => {
    expect(canResendToMeta('FAILED')).toBe(true);
    expect(canResendToMeta('SKIPPED')).toBe(true);
    expect(canResendToMeta('SENT')).toBe(false);
    expect(canResendToMeta('PENDING')).toBe(false);
    expect(canResendToMeta(null)).toBe(false);
  });

  it('labels every state', () => {
    expect(Object.keys(CAPI_STATUS_LABEL).sort()).toEqual(
      ['FAILED', 'PENDING', 'SENDING', 'SENT', 'SKIPPED'].sort(),
    );
  });
});
