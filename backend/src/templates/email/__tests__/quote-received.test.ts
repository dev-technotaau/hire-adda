/**
 * The quote form's "we have your request" email (27 Nov 2026). The form is
 * public, so an address the sender didn't prove gets a plain notice: nothing
 * typed on the form is read back to whoever owns that address.
 */
import { quoteReceivedCustomerEmail } from '../quotes';

const typed = {
  kind: 'ASSISTED_HIRING' as const,
  name: 'Visit evil.example now',
  companyName: 'Your account is locked',
  url: 'https://hireadda.com/signup',
  signedIn: false,
  email: 'someone@example.com',
  roles: [
    { title: 'Call +91 99999 99999 to claim', vacancies: 2, profiles: 6 },
    { title: 'Accountant', vacancies: 1, profiles: 5 },
  ],
  respondBy: new Date('2026-11-28T06:30:00Z'),
};

describe('the quote received email', () => {
  it('reads back what was typed to the address its sender proved', () => {
    const mail = quoteReceivedCustomerEmail({ ...typed, plain: false });
    expect(mail.html).toContain('Your account is locked');
    expect(mail.html).toContain('Accountant');
    expect(mail.text).toContain('Your account is locked');
  });

  it('reads back nothing typed to any other address, only counts', () => {
    const mail = quoteReceivedCustomerEmail({ ...typed, plain: true });
    for (const body of [mail.html, mail.text, mail.subject]) {
      expect(body).not.toContain('evil.example');
      expect(body).not.toContain('Your account is locked');
      expect(body).not.toContain('99999');
      expect(body).not.toContain('Accountant');
    }
    expect(mail.html).toContain('2 roles, 3 vacancies');
    expect(mail.text).toContain("Didn't ask us for a quote?");
  });
});
