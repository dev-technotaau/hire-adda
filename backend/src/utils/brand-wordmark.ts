/**
 * The trade name as the logo colours it (24 Nov 2026): "Hire" in the brand's
 * orange, "Adda" in its blue. Invoice, credit note, proforma and receipt
 * headers print the name beside the logo; both words were one colour. The
 * templates' CSS also sets it in capitals, as the logo is ("HIRE ADDA").
 *
 * The name is configurable (HA_TRADE_NAME), so it's split rather than
 * hard-coded: at the first space ("Hire Adda"), else at a capital
 * ("HireAdda"); a single word is all blue.
 */
export interface BrandWordmark {
  /** The orange part ("Hire") */
  lead: string;
  /** The blue rest, with its leading space when the name has one (" Adda") */
  rest: string;
}

export function brandWordmark(name: string): BrandWordmark {
  const trimmed = name.trim();
  const spaced = /^(\S+)(\s+\S.*)$/.exec(trimmed);
  if (spaced) return { lead: spaced[1], rest: spaced[2] };
  const camel = /^([A-Z][a-z]+)([A-Z].*)$/.exec(trimmed);
  if (camel) return { lead: camel[1], rest: camel[2] };
  return { lead: '', rest: trimmed };
}
