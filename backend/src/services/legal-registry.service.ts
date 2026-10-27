import { Prisma } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { checkGstin, normalizeGstin } from '../utils/gstin';
import { sameState, type IdentityCheck } from '../utils/legal-identity';

/**
 * GST registry lookups
 * ═══════════════════════════════════════════════════════════════════════
 *
 * A GST certificate is a PDF anyone can forge; the registry can't be. With a
 * provider configured (GST_REGISTRY_PROVIDER, see config/env.ts), reviewers
 * see what the registry itself says about a GSTIN: whether it exists, its
 * status (Active, Cancelled, Suspended), the legal and trade names, the
 * registration date and the principal address.
 *
 * Providers: `gstinapi` (gstinapi.in: pay per lookup from ₹0.40, free
 * starter lookups, unregistered and malformed GSTINs not charged) and
 * `cashfree` (Cashfree Secure ID, priced by quote, needs the server IP
 * whitelisted). Each keeps its own stored answers.
 *
 * Answers are kept in LegalRegistryLookup: 30 days for a found or not-found
 * GSTIN, 15 minutes for a failed call, so a paid lookup isn't repeated each
 * time someone opens the request. Without a provider every function returns
 * null and the console says so (reviewers then use the GST portal's own
 * "Search Taxpayer" page by hand).
 */

export type RegistryProvider = 'none' | 'cashfree' | 'gstinapi';

export interface RegistryRecord {
  provider: string;
  outcome: 'FOUND' | 'NOT_FOUND' | 'ERROR';
  gstin: string;
  /** The registry's words: "Active", "Cancelled", "Suspended"… */
  status: string | null;
  active: boolean | null;
  legalName: string | null;
  tradeName: string | null;
  registeredOn: string | null;
  /** When a cancelled registration was cancelled (gstinapi only) */
  cancelledOn: string | null;
  constitution: string | null;
  taxpayerType: string | null;
  address: string | null;
  addressState: string | null;
  natureOfBusiness: string[];
  lastUpdated: string | null;
  error: string | null;
  fetchedAt: string;
  /** Read from the store rather than fetched now */
  cached: boolean;
}

const FOUND_TTL_MS = 30 * 24 * 3600 * 1000;
const ERROR_TTL_MS = 15 * 60 * 1000;
const KIND = 'GSTIN';

/** The public GST portal page reviewers can use by hand. */
export const GST_PORTAL_SEARCH_URL = 'https://services.gst.gov.in/services/searchtp';

export function registryProvider(): RegistryProvider {
  return env.GST_REGISTRY_PROVIDER ?? 'none';
}

export function registryConfigured(): boolean {
  switch (registryProvider()) {
    case 'cashfree':
      return Boolean(
        env.CASHFREE_VERIFICATION_CLIENT_ID && env.CASHFREE_VERIFICATION_CLIENT_SECRET
      );
    case 'gstinapi':
      return Boolean(env.GSTINAPI_KEY);
    default:
      return false;
  }
}

interface StoredRow {
  provider: string;
  value: string;
  outcome: string;
  status: string | null;
  legalName: string | null;
  tradeName: string | null;
  payload: Prisma.JsonValue | null;
  error: string | null;
  fetchedAt: Date;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** A list of strings from an array, or from one comma- or semicolon-separated string. */
function listOf(v: unknown): string[] {
  const items = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[;,]/) : [];
  return items
    .filter((x): x is string => typeof x === 'string')
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 10);
}

function toRecord(row: StoredRow, cached: boolean): RegistryRecord {
  const p = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<
    string,
    unknown
  >;
  const nature = Array.isArray(p.natureOfBusiness)
    ? p.natureOfBusiness.filter((x): x is string => typeof x === 'string')
    : [];
  return {
    provider: row.provider,
    outcome: row.outcome as RegistryRecord['outcome'],
    gstin: row.value,
    status: row.status,
    active: row.status ? /^active$/i.test(row.status) : null,
    legalName: row.legalName,
    tradeName: row.tradeName,
    registeredOn: str(p.registeredOn),
    cancelledOn: str(p.cancelledOn),
    constitution: str(p.constitution),
    taxpayerType: str(p.taxpayerType),
    address: str(p.address),
    addressState: str(p.addressState),
    natureOfBusiness: nature,
    lastUpdated: str(p.lastUpdated),
    error: row.error,
    fetchedAt: row.fetchedAt.toISOString(),
    cached,
  };
}

function fresh(row: StoredRow): boolean {
  const age = Date.now() - row.fetchedAt.getTime();
  return row.outcome === 'ERROR' ? age < ERROR_TTL_MS : age < FOUND_TTL_MS;
}

/** The stored answer for a GSTIN, without calling anyone (null when there is none). */
export async function cachedGstinLookup(
  gstin: string | null | undefined
): Promise<RegistryRecord | null> {
  const value = normalizeGstin(gstin);
  if (!value || !registryConfigured()) return null;
  const row = await prisma.legalRegistryLookup.findUnique({
    where: { kind_value_provider: { kind: KIND, value, provider: registryProvider() } },
  });
  return row ? toRecord(row, true) : null;
}

interface FetchResult {
  outcome: RegistryRecord['outcome'];
  status: string | null;
  legalName: string | null;
  tradeName: string | null;
  payload: Record<string, unknown> | null;
  error: string | null;
}

/** Cashfree Secure ID: POST {base}/gstin with { GSTIN, business_name? }. */
async function fetchFromCashfree(
  gstin: string,
  businessName?: string | null
): Promise<FetchResult> {
  const base =
    env.CASHFREE_VERIFICATION_ENV === 'sandbox'
      ? 'https://sandbox.cashfree.com/verification'
      : 'https://api.cashfree.com/verification';
  // eslint-disable-next-line n/no-unsupported-features/node-builtins
  const res = await fetch(`${base}/gstin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-client-id': env.CASHFREE_VERIFICATION_CLIENT_ID ?? '',
      'x-client-secret': env.CASHFREE_VERIFICATION_CLIENT_SECRET ?? '',
    },
    body: JSON.stringify({
      GSTIN: gstin,
      ...(businessName ? { business_name: businessName.slice(0, 200) } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 200) {
    if (body.valid === true) {
      const split = (body.principal_place_split_address ?? {}) as Record<string, unknown>;
      return {
        outcome: 'FOUND',
        status: str(body.gst_in_status),
        legalName: str(body.legal_name_of_business),
        tradeName: str(body.trade_name_of_business),
        payload: {
          registeredOn: str(body.date_of_registration),
          constitution: str(body.constitution_of_business),
          taxpayerType: str(body.taxpayer_type),
          address: str(body.principal_place_address),
          addressState: str(split.state),
          natureOfBusiness: Array.isArray(body.nature_of_business_activities)
            ? body.nature_of_business_activities.filter((x) => typeof x === 'string').slice(0, 10)
            : [],
          lastUpdated: str(body.last_update_date),
          centreJurisdiction: str(body.center_jurisdiction),
          stateJurisdiction: str(body.state_jurisdiction),
        },
        error: null,
      };
    }
    return {
      outcome: 'NOT_FOUND',
      status: null,
      legalName: null,
      tradeName: null,
      payload: null,
      error: str(body.message),
    };
  }
  // A malformed number is "not found"; anything else is the call failing.
  if (res.status === 400 && /gstin/i.test(String(body.code ?? body.message ?? ''))) {
    return {
      outcome: 'NOT_FOUND',
      status: null,
      legalName: null,
      tradeName: null,
      payload: null,
      error: str(body.message),
    };
  }
  return {
    outcome: 'ERROR',
    status: null,
    legalName: null,
    tradeName: null,
    payload: null,
    error: `HTTP ${res.status}${str(body.message) ? `: ${str(body.message)}` : ''}`.slice(0, 300),
  };
}

/**
 * gstinapi.in: GET /v1/gstin/{gstin}?include=profile with the key in
 * `x-api-key` (the profile fills constitution, jurisdiction and nature of
 * business at the same price). A malformed or unregistered GSTIN (400, 404)
 * isn't charged; a 502 is their upstream failing, safe to retry.
 */
async function fetchFromGstinApi(gstin: string): Promise<FetchResult> {
  // eslint-disable-next-line n/no-unsupported-features/node-builtins
  const res = await fetch(
    `https://www.gstinapi.in/v1/gstin/${encodeURIComponent(gstin)}?include=profile`,
    {
      headers: { Accept: 'application/json', 'x-api-key': env.GSTINAPI_KEY ?? '' },
      signal: AbortSignal.timeout(10_000),
    }
  );
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 200 && body.success === true && body.data && typeof body.data === 'object') {
    const data = body.data as Record<string, unknown>;
    const split = (data.address_details ?? {}) as Record<string, unknown>;
    return {
      outcome: 'FOUND',
      status: str(data.status),
      legalName: str(data.legal_name),
      tradeName: str(data.trade_name),
      payload: {
        registeredOn: str(data.registration_date),
        cancelledOn: str(data.cancellation_date),
        constitution: str(data.business_constitution),
        taxpayerType: str(data.taxpayer_type),
        address: str(data.address),
        addressState: str(split.state),
        natureOfBusiness: listOf(data.nature_of_business),
        lastUpdated: str(data.last_updated),
        stateJurisdiction: str(data.state_jurisdiction),
        blockStatus: str(data.block_status),
      },
      error: null,
    };
  }
  if (res.status === 404 || res.status === 400) {
    return {
      outcome: 'NOT_FOUND',
      status: null,
      legalName: null,
      tradeName: null,
      payload: null,
      error: str(body.error),
    };
  }
  // 401 key, 402 out of credits, 403 account, 429 rate limit, 502 upstream
  return {
    outcome: 'ERROR',
    status: null,
    legalName: null,
    tradeName: null,
    payload: null,
    error: `HTTP ${res.status}${str(body.error) ? `: ${str(body.error)}` : ''}`.slice(0, 300),
  };
}

/**
 * The registry's answer for a GSTIN: the stored one while it's fresh, else a
 * live lookup (stored). `force` asks again regardless. Null when no provider
 * is configured or the GSTIN is malformed. Never throws.
 */
export async function lookupGstin(
  gstin: string | null | undefined,
  opts: { force?: boolean; businessName?: string | null } = {}
): Promise<RegistryRecord | null> {
  const value = normalizeGstin(gstin);
  if (!value || !registryConfigured()) return null;
  if (!checkGstin(value).formatValid) return null;
  const provider = registryProvider();
  try {
    const stored = await prisma.legalRegistryLookup.findUnique({
      where: { kind_value_provider: { kind: KIND, value, provider } },
    });
    if (stored && !opts.force && fresh(stored)) return toRecord(stored, true);

    let result: FetchResult;
    try {
      result =
        provider === 'gstinapi'
          ? await fetchFromGstinApi(value)
          : await fetchFromCashfree(value, opts.businessName);
    } catch (err) {
      result = {
        outcome: 'ERROR',
        status: null,
        legalName: null,
        tradeName: null,
        payload: null,
        error: err instanceof Error ? err.message.slice(0, 300) : 'The registry did not answer',
      };
    }
    logger.info(`GST registry lookup (${provider}): ${value} → ${result.outcome}`);
    const data = {
      outcome: result.outcome,
      status: result.status,
      legalName: result.legalName,
      tradeName: result.tradeName,
      payload: (result.payload ?? Prisma.DbNull) as Prisma.InputJsonValue | typeof Prisma.DbNull,
      error: result.error,
      fetchedAt: new Date(),
    };
    // A failed call never overwrites a good answer we already have.
    if (result.outcome === 'ERROR' && stored && stored.outcome !== 'ERROR') {
      return { ...toRecord(stored, true), error: result.error };
    }
    const row = await prisma.legalRegistryLookup.upsert({
      where: { kind_value_provider: { kind: KIND, value, provider } },
      create: { kind: KIND, value, provider, ...data },
      update: data,
    });
    return toRecord(row, false);
  } catch (err) {
    logger.warn('GST registry lookup failed', {
      gstin: value,
      err: err instanceof Error ? err.message : err,
    });
    return null;
  }
}

export interface RegistryRedFlag {
  code: 'REGISTRY_NOT_FOUND' | 'REGISTRY_INACTIVE';
  gstin: string;
  /** The registry's words for an inactive one ("Cancelled", "Suspended"…) */
  status: string | null;
  message: string;
}

/**
 * What the GST registry says against approving a company with this GSTIN:
 * the registry never issued it, or the registration isn't active. Asked now
 * when no fresh answer is stored. Null without a provider, when the registry
 * couldn't be asked, or for an active registration, so a registry outage
 * never holds an approval up. Approving over a red flag takes the reviewer's
 * explicit override and reason (verification and claim approvals).
 */
export async function registryRedFlag(
  gstin: string | null | undefined,
  businessName?: string | null
): Promise<RegistryRedFlag | null> {
  const record = await lookupGstin(gstin, { businessName });
  if (!record) return null;
  if (record.outcome === 'NOT_FOUND') {
    return {
      code: 'REGISTRY_NOT_FOUND',
      gstin: record.gstin,
      status: null,
      message: `The GST registry has no GSTIN ${record.gstin}: it was never issued, so a certificate for it can't be genuine. To approve anyway, confirm you checked it yourself and say why.`,
    };
  }
  if (record.outcome === 'FOUND' && record.active === false) {
    return {
      code: 'REGISTRY_INACTIVE',
      gstin: record.gstin,
      status: record.status,
      message: `The GST registry says GSTIN ${record.gstin} is ${record.status ?? 'not active'}${record.cancelledOn ? ` (since ${record.cancelledOn})` : ''}: only an active registration shows a running business. To approve anyway, confirm you checked it yourself and say why.`,
    };
  }
  return null;
}

/** A reviewer's reason for approving over a registry red flag: at least this long. */
export const REGISTRY_OVERRIDE_MIN_NOTE = 10;

/** At submission: ask the registry in the background, when the settings say to. Never throws. */
export async function autoLookupGstin(
  gstin: string | null | undefined,
  businessName?: string | null
): Promise<void> {
  try {
    if (!registryConfigured()) return;
    const { getIntegritySettings } = await import('./company-integrity-settings.service');
    if (!(await getIntegritySettings()).registry.autoCheck) return;
    await lookupGstin(gstin, { businessName });
  } catch {
    // Signals only: the request itself already succeeded
  }
}

/** What the registry's answer says about the company, as reviewer checks. */
export async function registryChecks(
  record: RegistryRecord | null,
  facts: { name?: string | null; state?: string | null }
): Promise<IdentityCheck[]> {
  if (!record) return [];
  if (record.outcome === 'ERROR') {
    return [
      {
        id: 'REGISTRY',
        level: 'info',
        title: "The GST registry couldn't be asked",
        detail: record.error ?? undefined,
      },
    ];
  }
  if (record.outcome === 'NOT_FOUND') {
    return [
      {
        id: 'REGISTRY_FOUND',
        level: 'fail',
        title: 'The GST registry has no such GSTIN',
        detail: 'A GSTIN the registry has never issued: the certificate cannot be genuine.',
      },
    ];
  }
  const { likeNameKey } = await import('./company-identity.service');
  const { nameSimilarity } = await import('../ingest/companies/resolve');
  const out: IdentityCheck[] = [];
  out.push(
    record.active
      ? { id: 'REGISTRY_STATUS', level: 'pass', title: `GST registry status: ${record.status}` }
      : {
          id: 'REGISTRY_STATUS',
          level: 'fail',
          title: `GST registry status: ${record.status ?? 'unknown'}`,
          detail: 'Only an active GST registration shows a running business.',
        }
  );
  const key = likeNameKey(facts.name);
  if (key) {
    const names = [record.legalName, record.tradeName].filter((n): n is string => Boolean(n));
    const best = Math.max(
      0,
      ...names.map((n) => {
        const k = likeNameKey(n);
        return k ? nameSimilarity(key, k) : 0;
      })
    );
    const said = `"${record.legalName ?? '—'}"${record.tradeName && record.tradeName !== record.legalName ? ` (trade name "${record.tradeName}")` : ''}`;
    out.push(
      best >= 0.8
        ? { id: 'REGISTRY_NAME', level: 'pass', title: `Registry name matches: ${said}` }
        : {
            id: 'REGISTRY_NAME',
            level: 'warn',
            title: `The registry's name is ${said}`,
            detail: `It doesn't clearly match "${facts.name}". A brand can differ from the legal name; check the certificate says the same.`,
          }
    );
  }
  if (record.addressState && facts.state) {
    out.push(
      sameState(record.addressState, facts.state)
        ? {
            id: 'REGISTRY_STATE',
            level: 'pass',
            title: `Registered address in ${record.addressState}, as given`,
          }
        : {
            id: 'REGISTRY_STATE',
            level: 'info',
            title: `Registered address in ${record.addressState}, the address given is in ${facts.state}`,
          }
    );
  }
  if (record.registeredOn) {
    out.push({
      id: 'REGISTRY_DATE',
      level: 'info',
      title: `GST registered on ${record.registeredOn}`,
    });
  }
  return out;
}
