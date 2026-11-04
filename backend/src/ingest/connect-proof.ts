import { getDomain } from 'tldts';
import { JobSourceKind } from '@prisma/client';
import { officialDomainOf } from '../utils/email-domain';
import type { AtsKind, AtsReference } from './discovery/ats-fingerprints';

/**
 * Is the board the company's? The rules, without the database or the network
 * (connect-ownership.ts applies them; Connect your ATS, 4 Nov 2026).
 *
 * A company's verified domains are the work domains of verified email
 * addresses on its account (the owner and active team members): proving a
 * mailbox there is proving the domain. Free mail and throwaway providers
 * never count (utils/email-domain `officialDomainOf`).
 *
 * A board is shown to be the company's when its own address is on one of
 * those domains (a careers site, an ATS on the company's host), or when a page
 * of the company's own website, on such a domain, links to it. What discovery
 * stored on a board isn't proof: a name probe files the seed's website as the
 * board's careers page without reading it.
 */

/** The ATS whose links name a board of each source kind (the inverse of discover.ts ATS_SOURCE_KIND). */
export const ATS_OF_KIND: Partial<Record<JobSourceKind, AtsKind>> = {
  [JobSourceKind.WORKABLE_FEED]: 'WORKABLE',
  [JobSourceKind.LEVER]: 'LEVER',
  [JobSourceKind.ASHBY]: 'ASHBY',
  [JobSourceKind.GREENHOUSE]: 'GREENHOUSE',
  [JobSourceKind.SMARTRECRUITERS]: 'SMARTRECRUITERS',
  [JobSourceKind.WORKDAY_SITEMAP]: 'WORKDAY',
  [JobSourceKind.PERSONIO]: 'PERSONIO',
  [JobSourceKind.BREEZY]: 'BREEZY',
  [JobSourceKind.BAMBOOHR]: 'BAMBOOHR',
  [JobSourceKind.TEAMTAILOR]: 'TEAMTAILOR',
  [JobSourceKind.RECRUITEE]: 'RECRUITEE',
  [JobSourceKind.JAZZHR]: 'JAZZHR',
  [JobSourceKind.ORACLE_RECRUITING]: 'ORACLE_RECRUITING',
};

export interface Person {
  email: string | null;
  isEmailVerified: boolean;
}

/** The work domains of the verified addresses among these people, without repeats. */
export function verifiedDomainsFrom(people: Array<Person | null | undefined>): string[] {
  const domains = new Set<string>();
  for (const person of people) {
    if (!person?.isEmailVerified) continue;
    const domain = officialDomainOf(person.email);
    if (domain) domains.add(domain);
  }
  return [...domains];
}

/** The registrable domain of an address ("https://careers.acme.co.in/x" → "acme.co.in"), or null. */
export function domainOfUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return getDomain(url.hostname)?.toLowerCase() ?? null;
  } catch {
    return null;
  }
}

/**
 * Where the board itself lives: a careers site's domain, and the host of the
 * address the employer gave (an ATS on the company's own host, like an Oracle
 * site at careers.acme.com). A board name alone has none.
 */
export function boardAddressDomains(args: { siteDomain?: string | null; value: string }): string[] {
  const domains = new Set<string>();
  if (args.siteDomain) domains.add(args.siteDomain.toLowerCase());
  const fromValue = /^https?:\/\//i.test(args.value.trim()) ? domainOfUrl(args.value) : null;
  if (fromValue) domains.add(fromValue);
  return [...domains];
}

/** Whether a link found on a website names this board (board names compare without case). */
export function namesBoard(
  ref: Pick<AtsReference, 'ats' | 'board'>,
  target: { ats: AtsKind; boardKey: string }
): boolean {
  return ref.ats === target.ats && ref.board.toLowerCase() === target.boardKey.toLowerCase();
}

/** The most pages the website check starts from (each reads up to four: discovery/fingerprint.ts). */
export const MAX_CHECK_START_PAGES = 3;

/**
 * Where the website check starts: the company's careers page, the page
 * discovery saw the board on and the company's website, each only when it is
 * on a verified domain, then each verified domain's home page.
 */
export function pagesToCheck(args: {
  verified: string[];
  careersPageUrl?: string | null;
  website?: string | null;
  boardCareersUrl?: string | null;
}): string[] {
  const verified = new Set(args.verified);
  const pages: string[] = [];
  const add = (url: string | null | undefined) => {
    const domain = domainOfUrl(url);
    if (!url || !domain || !verified.has(domain)) return;
    const clean = url.trim().split('#')[0]!;
    if (!pages.includes(clean)) pages.push(clean);
  };
  add(args.careersPageUrl);
  add(args.boardCareersUrl);
  add(args.website);
  for (const domain of args.verified) add(`https://${domain}/`);
  return pages.slice(0, MAX_CHECK_START_PAGES);
}

/** What a waiting request is waiting on (AtsConnectRequest.reason). */
export const CONNECT_WAIT = {
  /** The worker reads the company's website for a link to the board */
  CHECKING: 'CHECKING',
  /** Nothing shows the board is the company's: a reviewer decides */
  NOT_PROVEN: 'NOT_PROVEN',
  /** The board is listed under another company: a reviewer settles that first */
  LINKED_ELSEWHERE: 'LINKED_ELSEWHERE',
} as const;
export type ConnectWait = (typeof CONNECT_WAIT)[keyof typeof CONNECT_WAIT];
