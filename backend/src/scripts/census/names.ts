import type { AtsKind } from '../../ingest/discovery/ats-fingerprints';

/**
 * Board-name guesses from a company name (§4.7 step 2: "company-name variants
 * against each API"). Boards are usually the brand in lower case, joined or
 * hyphenated: "Razorpay Software Private Limited" → `razorpay`,
 * `razorpay-software`; "Tata Consultancy Services" → `tataconsultancyservices`,
 * `tata-consultancy-services`, `tataconsultancy`.
 */

export { slugVariants } from '../../ingest/discovery/names';

/** How many of the variants each ATS gets tried with (the API hosts are paced). */
export const NAME_PROBES: Array<{ ats: AtsKind; variants: number }> = [
  { ats: 'LEVER', variants: 2 },
  { ats: 'GREENHOUSE', variants: 2 },
  { ats: 'ASHBY', variants: 2 },
  { ats: 'PERSONIO', variants: 1 },
  { ats: 'BREEZY', variants: 1 },
];
