/**
 * What an Indian company's own numbers say about it
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Offline checks, no registry call, that catch a typo, a borrowed number or
 * a story that doesn't add up before a reviewer spends time on it:
 *
 *   GSTIN   state code + the holder's PAN + entity number + Z + check character
 *   PAN     4th character: who holds it (C company, F firm or LLP, P person…);
 *           5th: the first letter of the holder's name (a person's surname)
 *   CIN     L/U + industry code + state + year of incorporation + ownership + number
 *   LLPIN   AAA-9999
 *
 * Only shape and check digit are hard failures (the forms refuse those).
 * Everything else is a signal: a group can register GST in another state,
 * and a brand can differ from the legal name.
 */

import { checkGstin, normalizeGstin } from './gstin';

export { normalizeGstin };

/** Upper-case, without spaces, dashes or dots: PAN and CIN. Null for blank. */
export function normalizeLegalCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.replace(/[\s.-]/g, '').toUpperCase();
  return v || null;
}

/** An LLPIN as MCA writes it ("AAB-1234"). Null for blank. */
export function normalizeLlpin(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.replace(/[\s.]/g, '').toUpperCase();
  if (!v) return null;
  const m = v.match(/^([A-Z]{3})-?(\d{4})$/);
  return m ? `${m[1]}-${m[2]}` : v;
}

// ── States ──────────────────────────────────────────────────────────────

/** GST state codes, named as the claim form names states. */
export const GST_STATE_CODES: Record<string, string> = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  // Daman & Diu before the 2020 merger
  '25': 'Dadra & Nagar Haveli and Daman & Diu',
  '26': 'Dadra & Nagar Haveli and Daman & Diu',
  '27': 'Maharashtra',
  // Undivided Andhra Pradesh (before 37 was issued)
  '28': 'Andhra Pradesh',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

/** MCA state codes inside a CIN, with the older and alternative spellings seen in the wild. */
const CIN_STATE_CODES: Record<string, string> = {
  AP: 'Andhra Pradesh',
  AR: 'Arunachal Pradesh',
  AS: 'Assam',
  BR: 'Bihar',
  CT: 'Chhattisgarh',
  CG: 'Chhattisgarh',
  GA: 'Goa',
  GJ: 'Gujarat',
  HR: 'Haryana',
  HP: 'Himachal Pradesh',
  JK: 'Jammu & Kashmir',
  JH: 'Jharkhand',
  KA: 'Karnataka',
  KL: 'Kerala',
  LA: 'Ladakh',
  MP: 'Madhya Pradesh',
  MH: 'Maharashtra',
  MN: 'Manipur',
  ML: 'Meghalaya',
  MZ: 'Mizoram',
  NL: 'Nagaland',
  OR: 'Odisha',
  OD: 'Odisha',
  PB: 'Punjab',
  RJ: 'Rajasthan',
  SK: 'Sikkim',
  TN: 'Tamil Nadu',
  TG: 'Telangana',
  TS: 'Telangana',
  TR: 'Tripura',
  UP: 'Uttar Pradesh',
  UR: 'Uttarakhand',
  UT: 'Uttarakhand',
  UA: 'Uttarakhand',
  WB: 'West Bengal',
  AN: 'Andaman & Nicobar Islands',
  CH: 'Chandigarh',
  DN: 'Dadra & Nagar Haveli and Daman & Diu',
  DD: 'Dadra & Nagar Haveli and Daman & Diu',
  DL: 'Delhi',
  LD: 'Lakshadweep',
  PY: 'Puducherry',
};

/** The ownership part of a CIN. */
const CIN_OWNERSHIP: Record<string, string> = {
  PLC: 'public limited company',
  PTC: 'private limited company',
  OPC: 'one person company',
  GOI: 'Government of India company',
  SGC: 'state government company',
  FLC: 'financial lease company',
  FTC: 'subsidiary of a foreign company',
  GAP: 'public company limited by guarantee',
  GAT: 'private company limited by guarantee',
  NPL: 'not-for-profit (section 8) company',
  ULL: 'unlimited public company',
  ULT: 'unlimited private company',
};

const STATE_ALIASES: Record<string, string> = {
  orissa: 'odisha',
  pondicherry: 'puducherry',
  'new delhi': 'delhi',
  'nct of delhi': 'delhi',
  'delhi ncr': 'delhi',
  'j and k': 'jammu and kashmir',
  uttaranchal: 'uttarakhand',
  'andaman and nicobar': 'andaman and nicobar islands',
  'dadra and nagar haveli': 'dadra and nagar haveli and daman and diu',
  'daman and diu': 'dadra and nagar haveli and daman and diu',
};

/** A state name in comparable form ("Tamil Nadu ", "TAMIL NADU" → "tamil nadu"). */
export function stateKey(name: string | null | undefined): string | null {
  if (!name) return null;
  const k = name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!k) return null;
  return STATE_ALIASES[k] ?? k;
}

export function sameState(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = stateKey(a);
  const kb = stateKey(b);
  return Boolean(ka && kb && ka === kb);
}

// ── PAN ─────────────────────────────────────────────────────────────────

export const PAN_ENTITY_TYPES: Record<string, string> = {
  A: 'association of persons',
  B: 'body of individuals',
  C: 'company',
  E: 'limited liability partnership',
  F: 'firm or LLP',
  G: 'government body',
  H: 'Hindu undivided family',
  J: 'artificial juridical person',
  K: 'Krish (trust)',
  L: 'local authority',
  P: 'individual',
  T: 'trust',
};

export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

/** Who holds a PAN, from its 4th character; null when the PAN is malformed. */
export function panHolderType(
  pan: string | null | undefined
): { code: string; label: string } | null {
  const p = normalizeLegalCode(pan);
  if (!p || !PAN_PATTERN.test(p)) return null;
  const code = p[3];
  return { code, label: PAN_ENTITY_TYPES[code] ?? 'unknown holder type' };
}

/**
 * The legal-form ending of a name that only a registered company or LLP may
 * use (Companies Act 2013, LLP Act 2008): "Private Limited", "Pvt. Ltd.",
 * "(P) Ltd", "Limited", "LLP"; and "Inc."/"PLC" for a foreign one. Null when
 * the name has none. Only the end counts, so a trade name like "Limited
 * Edition Designs" or "Sharma & Co." doesn't.
 */
export function registeredEntitySuffix(name: string | null | undefined): string | null {
  const match = (name ?? '')
    .trim()
    .match(
      /(?:^|[\s(,])(private\s+limited|pvt\.?\s*ltd\.?|\(?p\)?\s*ltd\.?|limited|ltd\.?|l\.?\s?l\.?\s?p\.?|inc\.?|incorporated|plc)[\s.)\]]*$/i
    );
  return match ? match[1].trim() : null;
}

/** "a company", "an individual": a holder label with its article. */
function withArticle(label: string): string {
  return `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`;
}

/**
 * Whether a PAN's holder (its 4th character) fits the account: an individual
 * or proprietor has a personal PAN (P); a company with a CIN, a company PAN
 * (C); an LLP (an LLPIN), a firm's (F or E). Null when it fits, or there is
 * nothing to compare. `message` says what is wrong; `fix` what to change on
 * the profile (callers elsewhere say it their own way). Company profile saves
 * and identity verification enforce it; reviewers see the same rule as the
 * PAN_TYPE check above.
 */
export function panTypeProblem(f: {
  pan: string | null | undefined;
  accountType: string | null | undefined;
  cin?: string | null;
  llpin?: string | null;
}): { message: string; fix: string } | null {
  const holder = panHolderType(f.pan);
  if (!holder) return null;
  const held = `this one belongs to ${withArticle(holder.label)} (its 4th character is ${holder.code})`;
  if (f.accountType === 'INDIVIDUAL') {
    return holder.code === 'P'
      ? null
      : {
          message: `An individual or proprietor account uses a personal PAN, whose 4th character is P, but ${held}.`,
          fix: 'Enter your personal PAN, or make this a Company / Business account.',
        };
  }
  if (normalizeLegalCode(f.cin)) {
    return holder.code === 'C'
      ? null
      : {
          message: `A company with a CIN has a company PAN, whose 4th character is C, but ${held}.`,
          fix: "Enter the company's PAN, or correct the CIN.",
        };
  }
  if (normalizeLlpin(f.llpin)) {
    return holder.code === 'F' || holder.code === 'E'
      ? null
      : {
          message: `An LLP has a firm PAN, whose 4th character is F or E, but ${held}.`,
          fix: "Enter the LLP's PAN, or correct the LLPIN.",
        };
  }
  return null;
}

/** Name words that come before the name itself and don't count for the PAN's 5th character. */
const NAME_PREFIXES = /^(m\s*\/\s*s\.?|messrs\.?|m\/s|the)\s+/i;

/** The letters a name can start with for PAN purposes ("M/s The Acme Co" → A or T). */
function nameInitials(name: string): string[] {
  const clean = name.trim().replace(/^["'“‘(]+/, '');
  const out = new Set<string>();
  let rest = clean;
  for (let i = 0; i < 3; i++) {
    const first = rest.match(/[A-Za-z0-9]/)?.[0];
    if (first) out.add(first.toUpperCase());
    const stripped = rest.replace(NAME_PREFIXES, '');
    if (stripped === rest) break;
    rest = stripped;
  }
  const first = rest.match(/[A-Za-z0-9]/)?.[0];
  if (first) out.add(first.toUpperCase());
  return [...out];
}

// ── CIN ─────────────────────────────────────────────────────────────────

export const CIN_PATTERN = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;

export interface CinParts {
  listed: boolean;
  industryCode: string;
  stateCode: string;
  stateName: string | null;
  year: number;
  ownership: string;
  ownershipLabel: string | null;
}

export function parseCin(cin: string | null | undefined): CinParts | null {
  const c = normalizeLegalCode(cin);
  if (!c || !CIN_PATTERN.test(c)) return null;
  const stateCode = c.slice(6, 8);
  const ownership = c.slice(12, 15);
  return {
    listed: c[0] === 'L',
    industryCode: c.slice(1, 6),
    stateCode,
    stateName: CIN_STATE_CODES[stateCode] ?? null,
    year: Number(c.slice(8, 12)),
    ownership,
    ownershipLabel: CIN_OWNERSHIP[ownership] ?? null,
  };
}

// ── The checks ──────────────────────────────────────────────────────────

export type CheckLevel = 'pass' | 'info' | 'warn' | 'fail';

export interface IdentityCheck {
  /** Stable id, e.g. GSTIN_STATE */
  id: string;
  level: CheckLevel;
  /** One line for the reviewer */
  title: string;
  detail?: string;
}

export interface IdentityFacts {
  /** The registered (legal) name, or the name on the profile when that's all there is */
  legalName?: string | null;
  gstin?: string | null;
  pan?: string | null;
  cin?: string | null;
  llpin?: string | null;
  /** The state of the company's address */
  state?: string | null;
  /** COMPANY or INDIVIDUAL (a proprietor) */
  accountType?: string | null;
  foundedYear?: number | null;
  /** A person's surname, when the PAN may be theirs (a proprietor) */
  personSurname?: string | null;
}

/**
 * What the numbers say, for reviewers. A check that can't run (nothing to
 * compare) is left out rather than shown as passed.
 */
export function legalIdentityChecks(f: IdentityFacts): IdentityCheck[] {
  const out: IdentityCheck[] = [];
  const gstin = normalizeGstin(f.gstin);
  const pan = normalizeLegalCode(f.pan);
  const cin = normalizeLegalCode(f.cin);
  const llpin = normalizeLlpin(f.llpin);
  const year = new Date().getFullYear();

  // GSTIN on its own
  let gstinPan: string | null = null;
  if (gstin) {
    const g = checkGstin(gstin);
    if (!g.formatValid) {
      out.push({
        id: 'GSTIN_FORMAT',
        level: 'fail',
        title: 'GSTIN is not in the published format',
      });
    } else {
      gstinPan = g.pan;
      out.push(
        g.checksumValid
          ? { id: 'GSTIN_CHECKSUM', level: 'pass', title: 'GSTIN check character matches' }
          : {
              id: 'GSTIN_CHECKSUM',
              level: 'fail',
              title: "GSTIN check character doesn't match",
              detail: 'A typo, or a number that was never issued.',
            }
      );
      const gstState = g.stateCode ? (GST_STATE_CODES[g.stateCode] ?? null) : null;
      if (!g.stateValid) {
        out.push({
          id: 'GSTIN_STATE',
          level: 'fail',
          title: `GSTIN state code ${g.stateCode} is not one the GSTN issues`,
        });
      } else if (gstState && f.state) {
        out.push(
          sameState(gstState, f.state)
            ? {
                id: 'GSTIN_STATE',
                level: 'pass',
                title: `GSTIN is registered in ${gstState}, the address state`,
              }
            : {
                id: 'GSTIN_STATE',
                level: 'warn',
                title: `GSTIN is registered in ${gstState}, the address says ${f.state}`,
                detail:
                  'A business can register GST in several states, but the number given is usually the one for its own address.',
              }
        );
      } else if (gstState) {
        out.push({ id: 'GSTIN_STATE', level: 'info', title: `GSTIN is registered in ${gstState}` });
      } else if (g.stateCode === '97' || g.stateCode === '99') {
        out.push({
          id: 'GSTIN_STATE',
          level: 'info',
          title:
            g.stateCode === '97'
              ? 'GSTIN state code 97: "other territory"'
              : 'GSTIN state code 99: centre jurisdiction',
        });
      }
    }
  }

  // GSTIN and PAN together
  if (gstinPan && pan) {
    out.push(
      gstinPan === pan
        ? { id: 'GSTIN_PAN', level: 'pass', title: 'The PAN is the one inside the GSTIN' }
        : {
            id: 'GSTIN_PAN',
            level: 'fail',
            title: "The PAN isn't the one inside the GSTIN (characters 3–12)",
          }
    );
  }

  // Who holds the PAN
  const holderPan = pan ?? gstinPan;
  const holder = panHolderType(holderPan);
  if (holderPan && !holder) {
    out.push({ id: 'PAN_FORMAT', level: 'fail', title: 'PAN is not in the published format' });
  }
  if (holder) {
    const expected: { codes: string[]; why: string } | null = cin
      ? { codes: ['C'], why: 'it has a CIN, so it is a company' }
      : llpin
        ? { codes: ['F', 'E'], why: 'it has an LLPIN, so it is an LLP' }
        : f.accountType === 'INDIVIDUAL'
          ? { codes: ['P'], why: 'the account is a proprietor (an individual)' }
          : null;
    if (expected) {
      out.push(
        expected.codes.includes(holder.code)
          ? {
              id: 'PAN_TYPE',
              level: 'pass',
              title: `PAN belongs to a ${holder.label}, as expected (${expected.why})`,
            }
          : {
              id: 'PAN_TYPE',
              level: 'warn',
              title: `PAN belongs to a ${holder.label}, but ${expected.why}`,
              detail: `The 4th character of a PAN says who holds it; here it is "${holder.code}".`,
            }
      );
    } else {
      out.push({ id: 'PAN_TYPE', level: 'info', title: `PAN belongs to a ${holder.label}` });
    }

    // The 5th character: the first letter of the holder's name (a person's surname)
    const fifth = holderPan![4];
    if (holder.code === 'P') {
      if (f.personSurname?.trim()) {
        const initial = f.personSurname.trim()[0].toUpperCase();
        out.push(
          initial === fifth
            ? { id: 'PAN_NAME', level: 'pass', title: 'PAN matches the surname given' }
            : {
                id: 'PAN_NAME',
                level: 'info',
                title: `PAN's 5th character is "${fifth}", the surname starts with "${initial}"`,
                detail: "For a person's PAN the 5th character is the surname's first letter.",
              }
        );
      }
    } else if (f.legalName?.trim()) {
      const initials = nameInitials(f.legalName);
      out.push(
        initials.includes(fifth)
          ? { id: 'PAN_NAME', level: 'pass', title: 'PAN matches the first letter of the name' }
          : {
              id: 'PAN_NAME',
              level: 'warn',
              title: `PAN's 5th character is "${fifth}", the name "${f.legalName.trim()}" starts with "${initials[0] ?? '?'}"`,
              detail:
                "For a business PAN the 5th character is the first letter of the registered name. A mismatch can mean the PAN is someone else's.",
            }
      );
    }
  }

  // CIN
  if (cin) {
    const c = parseCin(cin);
    if (!c) {
      out.push({ id: 'CIN_FORMAT', level: 'fail', title: 'CIN is not in the published format' });
    } else {
      if (c.year < 1850 || c.year > year) {
        out.push({
          id: 'CIN_YEAR',
          level: 'fail',
          title: `CIN says incorporated in ${c.year}, which can't be right`,
        });
      } else if (f.foundedYear && f.foundedYear < c.year - 60) {
        out.push({
          id: 'CIN_YEAR',
          level: 'info',
          title: `Founded ${f.foundedYear}, incorporated ${c.year}`,
        });
      } else {
        out.push({ id: 'CIN_YEAR', level: 'info', title: `Incorporated in ${c.year}` });
      }
      if (!c.ownershipLabel) {
        out.push({
          id: 'CIN_OWNERSHIP',
          level: 'warn',
          title: `CIN ownership code "${c.ownership}" is not one MCA uses`,
        });
      } else {
        out.push({
          id: 'CIN_OWNERSHIP',
          level: 'info',
          title: `CIN says ${c.listed ? 'a listed' : 'an unlisted'} ${c.ownershipLabel}`,
        });
      }
      if (!c.stateName) {
        out.push({
          id: 'CIN_STATE',
          level: 'info',
          title: `CIN state code "${c.stateCode}" isn't one we recognise`,
        });
      } else if (f.state && !sameState(c.stateName, f.state)) {
        out.push({
          id: 'CIN_STATE',
          level: 'info',
          title: `Registered office in ${c.stateName}, the address says ${f.state}`,
          detail: 'Normal for a company that operates away from its registered office.',
        });
      }
    }
  }

  if (llpin && !/^[A-Z]{3}-\d{4}$/.test(llpin)) {
    out.push({ id: 'LLPIN_FORMAT', level: 'fail', title: 'LLPIN is not in the published format' });
  }

  return out;
}

/** The worst level in a list of checks ('pass' for an empty list). */
export function worstLevel(checks: IdentityCheck[]): CheckLevel {
  const order: CheckLevel[] = ['pass', 'info', 'warn', 'fail'];
  return checks.reduce<CheckLevel>(
    (worst, c) => (order.indexOf(c.level) > order.indexOf(worst) ? c.level : worst),
    'pass'
  );
}

/** "ABCDE1234F" → "••••••234F": what reviewers see of a PAN outside its own record. */
export function maskPan(pan: string | null | undefined): string | null {
  const p = normalizeLegalCode(pan);
  if (!p) return null;
  return `${'•'.repeat(Math.max(0, p.length - 4))}${p.slice(-4)}`;
}
