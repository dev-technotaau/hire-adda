/**
 * The anonymous profile (27 Nov 2026; docs/candidate-career-stage/STAGE-FEATURES.md
 * EP4, §9.4; backend services/anonymous-profile.service.ts). An experienced
 * candidate on Candidate Premium can keep their name, photo, current company,
 * contact details and CV from employers until they accept a request to
 * connect. It isn't for freshers. Staff always see everything.
 */

/** A company's request to connect with an anonymous candidate. */
export type ConnectStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';

/**
 * On a candidate row an employer is shown: the candidate is anonymous to this
 * employer, and this is what stands in for their name
 * ("Senior Data Analyst · 6 years · Retail · Pune").
 */
export interface AnonymousMark {
  label: string;
}

/** What a masked row carries (cards, search hits, saved rows, list members). */
export interface AnonymousRowFields {
  anonymous?: AnonymousMark | null;
  /** This company's request to connect, when there is one */
  connect?: ConnectStatus | null;
}

/**
 * The candidate's own switch. The server decides who sees what (`showSwitch`,
 * `showRequests`), so every page follows one rule.
 */
export interface AnonymousState {
  on: boolean;
  since: string | null;
  /** They hold the plan's anonymous profile (Candidate Premium) */
  entitled: boolean;
  /** The site offers it (Super Admin → Career Stage → Settings) */
  available: boolean;
  /** Their career stage: a fresher can't turn it on, plan or not */
  experienced: boolean;
  /** Settings shows the switch: it's open to them, or it's on (so they can turn it off) */
  showSwitch: boolean;
  /** Their requests page and its link show: as the switch does, or they have requests */
  showRequests: boolean;
  /** What employers see in place of their name */
  label: string;
  pendingRequests: number;
}

/** A request to connect, as the candidate sees it. */
export interface CandidateConnectRequest {
  id: string;
  status: ConnectStatus;
  company: {
    id: string;
    name: string;
    logo: string | null;
    slug: string | null;
    isVerified: boolean;
  };
  job: { id: string; title: string } | null;
  message: string | null;
  createdAt: string;
  respondedAt: string | null;
}

/** The code the API answers with when an employer reaches for what an anonymous candidate keeps back. */
export const ANONYMOUS_CODE = 'ANONYMOUS_CANDIDATE';
