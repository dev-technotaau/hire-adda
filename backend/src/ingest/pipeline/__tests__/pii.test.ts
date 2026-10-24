/**
 * PII scrubbing (ingest/pipeline/pii.ts, rule L14): contact details in a
 * posting never reach storage, the index or an excerpt. Candidates apply
 * through the source, so the text points them to the apply link instead.
 */
import { PII_REPLACEMENT, scrubPii } from '../pii';

describe('scrubPii', () => {
  it('removes Indian mobile numbers', () => {
    const r = scrubPii('Call 9876543210 for details');
    expect(r.text).toBe(`Call ${PII_REPLACEMENT} for details`);
    expect(r.scrubbed).toBe(true);
    expect(r.kinds).toContain('PHONE');
  });

  it('removes numbers with a country code and separators', () => {
    expect(scrubPii('Ph: +91-987-654-3210').text).not.toMatch(/\d{3}/);
    expect(scrubPii('WhatsApp 91 987 654 3210 today').text).not.toMatch(/987/);
  });

  it('removes landlines with an STD code', () => {
    expect(scrubPii('Office 0172-2345678').text).toBe(`Office ${PII_REPLACEMENT}`);
  });

  it('removes email addresses', () => {
    const r = scrubPii('Mail your CV at hr@acme.example');
    expect(r.text).not.toContain('hr@acme.example');
    expect(r.kinds).toContain('EMAIL');
  });

  it('removes WhatsApp and Telegram links whole, number included', () => {
    const r = scrubPii('Apply via https://wa.me/919876543210 or t.me/acmejobs');
    expect(r.text).not.toMatch(/wa\.me|t\.me|9876543210/);
    expect(r.kinds).toContain('MESSAGING_LINK');
  });

  it('removes "Contact: {name}" lines', () => {
    const r = scrubPii('Contact: Ravi Kumar\nWe are hiring');
    expect(r.text).toBe(`${PII_REPLACEMENT}\nWe are hiring`);
    expect(r.kinds).toContain('CONTACT_LINE');
  });

  it('keeps department lines that name no one', () => {
    const r = scrubPii('HR - Recruitment operations');
    expect(r.text).toBe('HR - Recruitment operations');
    expect(r.scrubbed).toBe(false);
  });

  it('removes PAN- and Aadhaar-like numbers', () => {
    expect(scrubPii('PAN ABCDE1234F').kinds).toContain('PAN');
    expect(scrubPii('Aadhaar 2345 6789 0123').kinds).toContain('AADHAAR');
  });

  it('leaves salaries, years and counts alone', () => {
    const text = 'Salary ₹25,000 per month, 3-5 years, 12 openings, since 2015';
    expect(scrubPii(text)).toEqual({ text, scrubbed: false, kinds: [] });
  });

  it('collapses a run of replacements into one', () => {
    const r = scrubPii('Call 9876543210, 9123456780');
    expect(r.text).toBe(`Call ${PII_REPLACEMENT}`);
  });

  it('passes empty input through', () => {
    expect(scrubPii('')).toEqual({ text: '', scrubbed: false, kinds: [] });
  });
});
