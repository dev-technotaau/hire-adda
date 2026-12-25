/**
 * The payment and cancellation messages say a day (23 Dec 2026): they carried
 * the raw timestamp, "2027-03-23T20:00:00.000Z".
 */
import { paymentSuccessWhatsapp, subscriptionCancelledWhatsapp } from '..';

const dateIn = (message: ReturnType<typeof paymentSuccessWhatsapp>) =>
  (message.components?.[0] as { parameters: Array<{ text: string }> }).parameters.at(-1)?.text;

describe('billing WhatsApp messages', () => {
  // 1:30 am on 24 March in India
  const until = '2027-03-23T20:00:00.000Z';

  it('say when a plan runs to as a day in India', () => {
    const paid = paymentSuccessWhatsapp('Candidate Premium, 3 months', 49_900, until);
    expect(dateIn(paid)).toBe('24 Mar 2027');
    expect(paid.text).toContain('Candidate Premium, 3 months');
    expect(paid.text).toContain('active until 24 Mar 2027.');
    expect(dateIn(subscriptionCancelledWhatsapp('Vendor Connect', until))).toBe('24 Mar 2027');
  });
});
