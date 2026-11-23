/**
 * The trade name split the way the logo colours it (24 Nov 2026): "Hire"
 * orange, "Adda" blue, on the invoice, credit note, proforma and receipt
 * headers. The name comes from HA_TRADE_NAME, so other spellings still work.
 */
import { brandWordmark } from '../brand-wordmark';

describe('brandWordmark', () => {
  it('splits at the first space, keeping it with the rest', () => {
    expect(brandWordmark('Hire Adda')).toEqual({ lead: 'Hire', rest: ' Adda' });
    expect(brandWordmark('  Hire Adda  ')).toEqual({ lead: 'Hire', rest: ' Adda' });
  });
  it('splits a name written together at its capital', () => {
    expect(brandWordmark('HireAdda')).toEqual({ lead: 'Hire', rest: 'Adda' });
  });
  it('a single word is all the second colour', () => {
    expect(brandWordmark('hireadda')).toEqual({ lead: '', rest: 'hireadda' });
  });
});
