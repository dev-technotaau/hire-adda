/**
 * Marketing Messages API for WhatsApp (`/{phone_number_id}/marketing_messages`).
 *
 * Marketing templates sent through this endpoint get Meta's delivery
 * optimisation, automatic creative improvements, a delivery lifetime of up to
 * 30 days, an optional maximum price, and link-click / landing-page / conversion
 * reporting. Campaigns used to go through the ordinary `/messages` endpoint, so
 * none of that applied.
 *
 * What lives here:
 *  - the account's onboarding and terms status, and the switch that blocks
 *    marketing templates on the ordinary endpoint;
 *  - the account-wide creative optimisation choices, and each template's own
 *    (creative choices, maximum price, delivery lifetime);
 *  - the max-price agreement and Meta's reach estimate;
 *  - routing: which sends go to the marketing endpoint (dispatchOutbound asks,
 *    and jobs/whatsapp.worker for the messages Hire Adda sends itself);
 *  - link clicks and landing-page views from the `messages` webhook, and the
 *    metrics read back from Meta.
 */
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { redis } from '../config/redis';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { graphRequest } from './whatsapp-graph';
import { templateWaba, wabaAccess } from './whatsapp-waba';
import { getWaSettings } from './whatsapp-settings.service';
import { assertNotPlatformTemplate } from '../templates/whatsapp/platform-templates';
import { emitWa } from '../utils/whatsapp-realtime';
import { templateClickCount } from '../utils/wa-template-analytics';

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's response shapes */

export const MM_CREATIVE_FEATURES = [
  'image_brightness_and_contrast',
  'image_touchups',
  'add_text_overlay',
  'image_animation',
  'image_background_gen',
  'auto_promotion_tag',
  'text_extraction_for_headline',
  'text_extraction_for_tap_target',
  'product_extensions',
  'text_formatting_optimization',
] as const;
export type MmCreativeFeature = (typeof MM_CREATIVE_FEATURES)[number];
export type MmEnrollStatus = 'OPT_IN' | 'OPT_OUT';
export type MmCreativeFeatures = Partial<Record<MmCreativeFeature, MmEnrollStatus>>;

export const MM_PRODUCT_POLICIES = ['CLOUD_API_FALLBACK', 'STRICT'] as const;
export type MmProductPolicy = (typeof MM_PRODUCT_POLICIES)[number];

/** Delivery lifetime Meta allows for marketing templates (12 hours to 30 days) */
export const MM_TTL_MIN_SECONDS = 43_200;
export const MM_TTL_MAX_SECONDS = 2_592_000;

export const MAX_PRICE_BID_STRATEGY = 'LOWEST_COST_WITH_BID_CAP';
export const MAX_PRICE_COUNTRY_OVERRIDES_MAX = 240;
export const MM_REACH_INTERVALS = ['L1D', 'L7D', 'L14D', 'L28D'] as const;

/** Meta's refusal once an account blocks marketing on the ordinary endpoint */
const MARKETING_BLOCKED_CODE = '131063';
/** Meta's send errors that mean "use the other endpoint" */
export const MM_ROUTE_TO_MARKETING_CODES = new Set([MARKETING_BLOCKED_CODE, '131061']);
/**
 * And the other way round: the marketing endpoint takes MARKETING templates
 * only, so one Meta re-filed as utility since we last synced belongs on
 * `/messages`
 */
const MM_ROUTE_TO_CLOUD_CODES = new Set(['134100', '131055']);

const METRICS_CACHE_TTL_S = 1800;

// ── Account status ───────────────────────────────────────────────────────────

export interface WaMarketingMessagesStatus {
  wabaId: string;
  /** Did Meta answer the status read — false means the check failed */
  available: boolean;
  error?: string;
  /** ELIGIBLE, ONBOARDED, … (Meta's WABA field) */
  onboardingStatus: string | null;
  /** TERM_OF_SERVICE_SIGNED, REQUEST_SENT, NOT_STARTED (the business's terms) */
  termsStatus: string | null;
  termsAt: string | null;
  businessId: string | null;
  businessName: string | null;
  /** Marketing templates refused on the ordinary endpoint (error 131063) */
  cloudApiMarketingDisabled: boolean | null;
  /** Account-wide creative optimisation choices (Meta's default: all off) */
  creativeFeatures: MmCreativeFeatures;
  /** Our own routing choices */
  routeMarketing: boolean;
  productPolicy: MmProductPolicy;
  activitySharing: boolean | null;
  checkedAt: string;
}

function upper(v: unknown): string | null {
  return typeof v === 'string' && v ? v.toUpperCase() : null;
}

/**
 * Read a creative-features block in any of the shapes Meta uses: a map of
 * `{ feature: 'OPT_IN' }`, a map of `{ feature: { enroll_status } }`, or a list
 * of `{ key, value: { enroll_status } }` with upper-case keys — optionally
 * wrapped in `data`.
 */
export function parseCreativeFeatures(raw: unknown): MmCreativeFeatures {
  const out: MmCreativeFeatures = {};
  const visit = (node: any, depth: number): void => {
    if (!node || depth > 4) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && 'key' in item) {
          const key = String(item.key).toLowerCase() as MmCreativeFeature;
          const status = upper(item.value?.enroll_status ?? item.value);
          if (MM_CREATIVE_FEATURES.includes(key) && (status === 'OPT_IN' || status === 'OPT_OUT')) {
            out[key] = status;
          }
        } else {
          visit(item, depth + 1);
        }
      }
      return;
    }
    if (typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      const key = k.toLowerCase() as MmCreativeFeature;
      if (MM_CREATIVE_FEATURES.includes(key)) {
        const status = upper((v as any)?.enroll_status ?? v);
        if (status === 'OPT_IN' || status === 'OPT_OUT') out[key] = status;
      } else if (v && typeof v === 'object') {
        visit(v, depth + 1);
      }
    }
  };
  visit(raw, 0);
  return out;
}

function creativeSpec(features: MmCreativeFeatures) {
  const spec: Record<string, { enroll_status: MmEnrollStatus }> = {};
  for (const [k, v] of Object.entries(features)) {
    if (v) spec[k] = { enroll_status: v };
  }
  return { creative_features_spec: spec };
}

async function field(wabaId: string, token: string, fields: string): Promise<any> {
  return graphRequest({ path: wabaId, token, query: { fields } });
}

/**
 * The account's Marketing Messages state, read from Meta. Each field is its own
 * request: an account that cannot read one (the terms need business access)
 * still shows the others.
 */
export async function getMarketingMessagesStatus(
  channelId?: string
): Promise<WaMarketingMessagesStatus> {
  const { wabaId, token } = await wabaAccess(channelId);
  const settings = await getWaSettings();
  const [onboarding, disabled, owner, dof] = await Promise.allSettled([
    field(wabaId, token, 'marketing_messages_onboarding_status'),
    field(wabaId, token, 'disable_marketing_messages_on_cloud_api'),
    field(wabaId, token, 'owner_business_info'),
    field(wabaId, token, 'degrees_of_freedom_spec'),
  ]);
  const value = <T>(r: PromiseSettledResult<T>): T | null =>
    r.status === 'fulfilled' ? r.value : null;
  const ob = value(onboarding);
  const dis = value(disabled);
  const own = value(owner)?.owner_business_info;
  const terms = own?.marketing_messages_onboarding_status;
  const onboardingStatus =
    typeof ob?.marketing_messages_onboarding_status === 'string'
      ? ob.marketing_messages_onboarding_status.toUpperCase()
      : upper(ob?.marketing_messages_onboarding_status?.status);
  const cloudApiMarketingDisabled =
    typeof dis?.disable_marketing_messages_on_cloud_api === 'boolean'
      ? dis.disable_marketing_messages_on_cloud_api
      : null;
  const now = new Date();

  // Kept on the numbers of this account so the send path can route without
  // asking Meta on every message
  await prisma.waChannel
    .updateMany({
      where: { wabaId },
      data: {
        ...(onboardingStatus ? { mmOnboardingStatus: onboardingStatus } : {}),
        ...(cloudApiMarketingDisabled !== null
          ? { mmCloudApiMarketingDisabled: cloudApiMarketingDisabled }
          : {}),
        mmCheckedAt: now,
      },
    })
    .catch(() => {});
  invalidateMarketingRouteCache();

  const failed = onboarding.status === 'rejected' ? (onboarding.reason as Error) : null;
  return {
    wabaId,
    available: !failed,
    ...(failed ? { error: failed.message } : {}),
    onboardingStatus,
    termsStatus: upper(terms?.status),
    termsAt: typeof terms?.time === 'string' ? terms.time : null,
    businessId: typeof own?.id === 'string' ? own.id : null,
    businessName: typeof own?.name === 'string' ? own.name : null,
    cloudApiMarketingDisabled,
    creativeFeatures: parseCreativeFeatures(value(dof)?.degrees_of_freedom_spec),
    routeMarketing: settings.mmRouteMarketing,
    productPolicy: (settings.mmProductPolicy as MmProductPolicy) ?? 'CLOUD_API_FALLBACK',
    activitySharing: settings.mmActivitySharing,
    checkedAt: now.toISOString(),
  };
}

/**
 * Block (or allow) marketing templates on the ordinary `/messages` endpoint.
 *
 * Only an onboarded account can block them. With the block on, the marketing
 * endpoint is the one way out, and it turns an account away that never accepted
 * Meta's terms: campaigns would stop, and so would the job alerts and welcome
 * messages Hire Adda sends itself.
 */
export async function setCloudApiMarketingDisabled(
  channelId: string | undefined,
  disabled: boolean
): Promise<WaMarketingMessagesStatus> {
  if (disabled) {
    const { onboardingStatus } = await getMarketingMessagesStatus(channelId);
    if (onboardingStatus !== 'ONBOARDED') {
      throw new AppError(
        onboardingStatus
          ? 'This account is not onboarded to the Marketing Messages API yet, so blocking the ordinary endpoint would stop every marketing message'
          : 'Meta did not say whether this account is onboarded, so nothing was changed. Try again in a moment.',
        409,
        'WA_MM_NOT_ONBOARDED'
      );
    }
  }
  const { wabaId, token } = await wabaAccess(channelId);
  await graphRequest({
    method: 'POST',
    path: wabaId,
    token,
    body: { disable_marketing_messages_on_cloud_api: disabled },
    errorCode: 'WA_MM_SETTING_FAILED',
  });
  await prisma.waChannel
    .updateMany({ where: { wabaId }, data: { mmCloudApiMarketingDisabled: disabled } })
    .catch(() => {});
  invalidateMarketingRouteCache();
  return getMarketingMessagesStatus(channelId);
}

/** The account-wide creative optimisation choices (each feature opt in / out). */
export async function setWabaCreativeFeatures(
  channelId: string | undefined,
  features: MmCreativeFeatures
): Promise<WaMarketingMessagesStatus> {
  const { wabaId, token } = await wabaAccess(channelId);
  await graphRequest({
    method: 'POST',
    path: wabaId,
    token,
    body: { degrees_of_freedom_spec: creativeSpec(features) },
    errorCode: 'WA_MM_SETTING_FAILED',
  });
  return getMarketingMessagesStatus(channelId);
}

/** Our own routing choices: which endpoint marketing sends use, and how. */
export async function updateMarketingRouting(patch: {
  routeMarketing?: boolean;
  productPolicy?: MmProductPolicy;
  activitySharing?: boolean | null;
}) {
  const saved = await prisma.waSettings.upsert({
    where: { id: 'default' },
    create: {
      id: 'default',
      ...(patch.routeMarketing !== undefined ? { mmRouteMarketing: patch.routeMarketing } : {}),
      ...(patch.productPolicy ? { mmProductPolicy: patch.productPolicy } : {}),
      ...(patch.activitySharing !== undefined ? { mmActivitySharing: patch.activitySharing } : {}),
    },
    update: {
      ...(patch.routeMarketing !== undefined ? { mmRouteMarketing: patch.routeMarketing } : {}),
      ...(patch.productPolicy ? { mmProductPolicy: patch.productPolicy } : {}),
      ...(patch.activitySharing !== undefined ? { mmActivitySharing: patch.activitySharing } : {}),
    },
  });
  invalidateMarketingRouteCache();
  emitWa('wa:settings', { settings: saved });
  return {
    routeMarketing: saved.mmRouteMarketing,
    productPolicy: saved.mmProductPolicy as MmProductPolicy,
    activitySharing: saved.mmActivitySharing,
  };
}

/**
 * `account_update` with `MM_LITE_TERMS_SIGNED`: the business accepted the
 * Marketing Messages terms, so marketing sends may now use the endpoint. The
 * account is named inside `waba_info` — `entry.id` is the partner's business.
 */
export async function handleMarketingAccountUpdate(value: any): Promise<void> {
  if (upper(value?.event) !== 'MM_LITE_TERMS_SIGNED') return;
  const wabaId = String(value?.waba_info?.waba_id ?? '');
  if (!wabaId) return;
  const channel = await prisma.waChannel.findFirst({
    where: { wabaId, isActive: true },
    select: { id: true },
  });
  // No number of that account here, and it is not the configured one either:
  // there is nothing of ours to refresh (another account would be read instead)
  if (!channel && env.META_WHATSAPP_WABA_ID !== wabaId) return;
  await getMarketingMessagesStatus(channel?.id).catch((e) =>
    logger.warn(`Marketing Messages status refresh failed for ${wabaId}: ${(e as Error).message}`)
  );
  emitWa('wa:channel', { wabaId, marketingMessages: true });
}

// ── Routing (asked by dispatchOutbound and the notice worker) ───────────────

export interface MarketingSendOptions {
  productPolicy: MmProductPolicy;
  activitySharing: boolean | null;
}

const ROUTE_CACHE_MS = 60_000;
let routeSettings: { at: number; value: MarketingSendOptions & { route: boolean } } | null = null;
const blockedOnCloud = new Map<string, { at: number; blocked: boolean }>();

/** Drop the cached routing choices (this process); others re-read within a minute. */
export function invalidateMarketingRouteCache(): void {
  routeSettings = null;
  blockedOnCloud.clear();
}

async function routingSettings() {
  if (routeSettings && Date.now() - routeSettings.at < ROUTE_CACHE_MS) return routeSettings.value;
  const s = await getWaSettings();
  const value = {
    route: s.mmRouteMarketing,
    productPolicy: (MM_PRODUCT_POLICIES as readonly string[]).includes(s.mmProductPolicy)
      ? (s.mmProductPolicy as MmProductPolicy)
      : 'CLOUD_API_FALLBACK',
    activitySharing: s.mmActivitySharing,
  };
  routeSettings = { at: Date.now(), value };
  return value;
}

async function isMarketingBlockedOnCloud(phoneNumberId: string | null): Promise<boolean> {
  if (!phoneNumberId) return false;
  const cached = blockedOnCloud.get(phoneNumberId);
  if (cached && Date.now() - cached.at < ROUTE_CACHE_MS) return cached.blocked;
  const row = await prisma.waChannel
    .findUnique({ where: { phoneNumberId }, select: { mmCloudApiMarketingDisabled: true } })
    .catch(() => null);
  const blocked = row?.mmCloudApiMarketingDisabled === true;
  blockedOnCloud.set(phoneNumberId, { at: Date.now(), blocked });
  return blocked;
}

/**
 * How a MARKETING template from this number should be sent: through the
 * Marketing Messages endpoint (with these options), or null for the ordinary
 * one. Marketing goes to the marketing endpoint when the operator chose it, and
 * always when the account blocks marketing on the ordinary endpoint.
 */
export async function marketingSendOptions(
  phoneNumberId: string | null
): Promise<MarketingSendOptions | null> {
  const s = await routingSettings();
  if (s.route || (await isMarketingBlockedOnCloud(phoneNumberId))) {
    return { productPolicy: s.productPolicy, activitySharing: s.activitySharing };
  }
  return null;
}

/** Options for a send that has to use the marketing endpoint: `/messages` won't take it. */
export async function marketingRetryOptions(): Promise<MarketingSendOptions> {
  const s = await routingSettings();
  return { productPolicy: s.productPolicy, activitySharing: s.activitySharing };
}

/** What a routed send did: the endpoint it ended on, and whether it was a retry. */
export interface RoutedSend<R> {
  result: R;
  endpoint: 'marketing_messages' | 'cloud_api';
  /** Meta refused `/messages` and the send was made again through the marketing endpoint */
  fellBack: boolean;
}

/** What a send through either endpoint answers */
interface SendOutcome {
  ok: boolean;
  error?: { code?: unknown } | null;
}

/**
 * Send through the endpoint chosen, and once more through the other one when
 * Meta refuses the template with a code that means "not here": marketing
 * switched off on `/messages`, a template with a maximum price, or one Meta
 * re-categorised, either way, since we last synced. Such a refusal is final, so
 * nobody can get the message twice.
 *
 * `send` performs the actual Graph call with the options it is handed (null for
 * the ordinary endpoint); taking it as a parameter keeps the decision testable
 * without Graph.
 */
async function sendOnRoute<R extends SendOutcome>(
  route: {
    isTemplate: boolean;
    senderPhoneId: string | null;
    marketing: MarketingSendOptions | null;
  },
  send: (marketing: MarketingSendOptions | null) => Promise<R>
): Promise<RoutedSend<R>> {
  const { isTemplate, senderPhoneId, marketing } = route;
  const result = await send(marketing);
  const code = !result.ok && isTemplate ? String(result.error?.code ?? '') : '';
  if (!marketing && MM_ROUTE_TO_MARKETING_CODES.has(code)) {
    // Blocked at Meta before our own record of it caught up: the next minute's
    // marketing goes straight to the other endpoint
    if (code === MARKETING_BLOCKED_CODE && senderPhoneId) {
      blockedOnCloud.set(senderPhoneId, { at: Date.now(), blocked: true });
    }
    return {
      result: await send(await marketingRetryOptions()),
      endpoint: 'marketing_messages',
      fellBack: true,
    };
  }
  if (marketing && MM_ROUTE_TO_CLOUD_CODES.has(code)) {
    return { result: await send(null), endpoint: 'cloud_api', fellBack: false };
  }
  return { result, endpoint: marketing ? 'marketing_messages' : 'cloud_api', fellBack: false };
}

/**
 * Send one message through the right endpoint.
 *
 * A MARKETING template goes through the Marketing Messages API when the
 * operator chose it, or when the account blocks marketing on the ordinary
 * endpoint; see sendOnRoute for what happens when Meta disagrees.
 */
export async function sendWithMarketingRouting<R extends SendOutcome>(
  input: { isTemplate: boolean; isMarketingTemplate: boolean; senderPhoneId: string | null },
  send: (marketing: MarketingSendOptions | null) => Promise<R>
): Promise<RoutedSend<R>> {
  const marketing = input.isMarketingTemplate
    ? await marketingSendOptions(input.senderPhoneId).catch(() => null)
    : null;
  return sendOnRoute({ ...input, marketing }, send);
}

/**
 * The same for a message Hire Adda sends itself (a code, an alert, a notice;
 * jobs/whatsapp.worker), 26 Dec 2026. These only ever went to `/messages`, so
 * blocking marketing there for the campaigns would have stopped the ones Meta
 * files as MARKETING (11 of the 73 that day: job alerts, the welcome message,
 * renewal reminders).
 *
 * They stay on the ordinary endpoint whatever the operator chose for campaigns,
 * and take the marketing one only when the account leaves no other way. Meta
 * ends marketing on `/messages` for good on 13 October 2027.
 */
export async function sendNoticeWithRouting<R extends SendOutcome>(
  notice: { templateName: string; languageCode: string; senderPhoneId: string | null },
  send: (marketing: MarketingSendOptions | null) => Promise<R>
): Promise<RoutedSend<R>> {
  const marketing = await noticeSendOptions(notice).catch(() => null);
  return sendOnRoute({ isTemplate: true, senderPhoneId: notice.senderPhoneId, marketing }, send);
}

async function noticeSendOptions(notice: {
  templateName: string;
  languageCode: string;
  senderPhoneId: string | null;
}): Promise<MarketingSendOptions | null> {
  if (!(await isMarketingBlockedOnCloud(notice.senderPhoneId))) return null;
  const tpl = await prisma.waTemplate.findUnique({
    where: { name_language: { name: notice.templateName, language: notice.languageCode } },
    select: { category: true },
  });
  return tpl?.category === 'MARKETING' ? marketingRetryOptions() : null;
}

// ── A template's own optimisation settings ──────────────────────────────────

export interface WaTemplateOptimization {
  templateId: string;
  category: string;
  creativeFeatures: MmCreativeFeatures;
  /** Maximum price per 1,000 deliveries in the account currency's smallest unit */
  maxPrice: { bidAmountMinor: number; countryMultipliers: Record<string, number> } | null;
  ttlSeconds: number | null;
  currency: string | null;
}

async function templateRow(templateId: string) {
  const tpl = await prisma.waTemplate.findUnique({ where: { id: templateId } });
  if (!tpl) throw new AppError('Template not found', 404, 'WA_TEMPLATE_NOT_FOUND');
  if (!tpl.metaId) {
    throw new AppError(
      'This template has not been submitted to Meta yet',
      409,
      'WA_TEMPLATE_NOT_SUBMITTED'
    );
  }
  return tpl as typeof tpl & { metaId: string };
}

function parseMaxPrice(raw: any): WaTemplateOptimization['maxPrice'] {
  const amount = Number(raw?.bid_amount);
  if (!raw || !Number.isFinite(amount) || amount <= 0) return null;
  const countryMultipliers: Record<string, number> = {};
  const overrides = raw.bid_country_multiplier_overrides;
  if (Array.isArray(overrides)) {
    for (const o of overrides) {
      const k = String(o?.key ?? '').toUpperCase();
      const v = Number(o?.value);
      if (/^[A-Z]{2}$/.test(k) && Number.isFinite(v)) countryMultipliers[k] = v;
    }
  } else if (overrides && typeof overrides === 'object') {
    for (const [k, v] of Object.entries(overrides)) {
      if (/^[A-Za-z]{2}$/.test(k) && Number.isFinite(Number(v))) {
        countryMultipliers[k.toUpperCase()] = Number(v);
      }
    }
  }
  return { bidAmountMinor: Math.trunc(amount), countryMultipliers };
}

/** A template's creative choices, maximum price and delivery lifetime, from Meta. */
export async function getTemplateOptimization(templateId: string): Promise<WaTemplateOptimization> {
  const tpl = await templateRow(templateId);
  const { wabaId, token } = await templateWaba();
  const [spec, currency] = await Promise.all([
    graphRequest({
      path: tpl.metaId,
      token,
      query: {
        fields: 'category,degrees_of_freedom_spec,optimization_spec,message_send_ttl_seconds',
      },
    }),
    graphRequest({ path: wabaId, token, query: { fields: 'currency' } })
      .then((r) => (typeof r?.currency === 'string' ? r.currency : null))
      .catch(() => null),
  ]);
  const result: WaTemplateOptimization = {
    templateId,
    category: upper(spec?.category) ?? tpl.category,
    creativeFeatures: parseCreativeFeatures(spec?.degrees_of_freedom_spec),
    maxPrice: parseMaxPrice(spec?.optimization_spec),
    ttlSeconds: Number.isFinite(Number(spec?.message_send_ttl_seconds))
      ? Number(spec.message_send_ttl_seconds)
      : null,
    currency,
  };
  await prisma.waTemplate
    .update({
      where: { id: templateId },
      data: {
        creativeFeatures: result.creativeFeatures,
        optimizationSpec: result.maxPrice ?? Prisma.JsonNull,
      },
    })
    .catch(() => {});
  return result;
}

export interface TemplateOptimizationInput {
  creativeFeatures?: MmCreativeFeatures;
  /** null returns the template to standard (rate card) pricing */
  maxPrice?: { bidAmountMinor: number; countryMultipliers?: Record<string, number> } | null;
  ttlSeconds?: number;
}

/**
 * Change a MARKETING template's creative choices, maximum price or delivery
 * lifetime. None of these is a content edit, so the template is not re-reviewed.
 * A return to rate-card pricing must be sent on its own (Meta allows no other
 * field beside it), so it goes as its own request. The templates Hire Adda sends
 * itself are refused: these settings change what Meta delivers, and at what price.
 */
export async function updateTemplateOptimization(
  templateId: string,
  input: TemplateOptimizationInput
): Promise<WaTemplateOptimization> {
  const tpl = await templateRow(templateId);
  assertNotPlatformTemplate(tpl, 'edited');
  if (tpl.category !== 'MARKETING') {
    throw new AppError(
      'Creative optimisation, maximum price and a delivery lifetime over 12 hours apply to marketing templates only',
      400,
      'WA_TEMPLATE_NOT_MARKETING'
    );
  }
  const { token } = await templateWaba();
  const errors: Record<number, string> = {
    100: 'Meta refused the change — maximum price needs the max-price agreement signed and an onboarded account',
  };

  if (input.maxPrice === null) {
    await graphRequest({
      method: 'POST',
      path: tpl.metaId,
      token,
      body: { optimization_spec: { bid_amount: null, bid_strategy: null } },
      errors,
      errorCode: 'WA_TEMPLATE_OPTIMIZATION_FAILED',
    });
  }

  const body: Record<string, unknown> = {};
  if (input.creativeFeatures && Object.keys(input.creativeFeatures).length) {
    body.degrees_of_freedom_spec = creativeSpec(input.creativeFeatures);
  }
  if (input.maxPrice) {
    body.optimization_spec = {
      bid_amount: Math.trunc(input.maxPrice.bidAmountMinor),
      bid_strategy: MAX_PRICE_BID_STRATEGY,
      ...(input.maxPrice.countryMultipliers !== undefined
        ? { bid_country_multiplier_overrides: input.maxPrice.countryMultipliers }
        : {}),
    };
  }
  if (input.ttlSeconds !== undefined) body.message_send_ttl_seconds = input.ttlSeconds;
  if (Object.keys(body).length) {
    await graphRequest({
      method: 'POST',
      path: tpl.metaId,
      token,
      body,
      errors,
      errorCode: 'WA_TEMPLATE_OPTIMIZATION_FAILED',
    });
  }
  return getTemplateOptimization(templateId);
}

// ── Max price agreement and reach estimate ──────────────────────────────────

export interface WaMaxPriceAgreement {
  available: boolean;
  error?: string;
  businessId: string | null;
  /** none | pending | accepted */
  status: string | null;
  signerName: string | null;
  signerEmail: string | null;
}

async function ownerBusinessId(channelId?: string): Promise<{ businessId: string; token: string }> {
  const { wabaId, token } = await wabaAccess(channelId);
  const res = await field(wabaId, token, 'owner_business_info');
  const businessId = res?.owner_business_info?.id;
  if (typeof businessId !== 'string' || !businessId) {
    throw new AppError('Meta did not say which business owns this account', 502, 'WA_META_ERROR');
  }
  return { businessId, token };
}

export async function getMaxPriceAgreement(channelId?: string): Promise<WaMaxPriceAgreement> {
  try {
    const { businessId, token } = await ownerBusinessId(channelId);
    const res = await graphRequest({ path: `${businessId}/max_price_agreements`, token });
    const row = Array.isArray(res?.data) ? res.data[0] : res;
    return {
      available: true,
      businessId,
      status: typeof row?.status === 'string' ? row.status.toLowerCase() : 'none',
      signerName: typeof row?.signer_name === 'string' ? row.signer_name : null,
      signerEmail: typeof row?.signer_email === 'string' ? row.signer_email : null,
    };
  } catch (e) {
    return {
      available: false,
      error: (e as Error).message,
      businessId: null,
      status: null,
      signerName: null,
      signerEmail: null,
    };
  }
}

/**
 * Send the max-price beta agreement to the person who will sign it. Meta emails
 * them an acceptance link; nothing is agreed until they accept it there. A
 * re-send while pending is allowed once every five minutes.
 */
export async function requestMaxPriceAgreement(
  channelId: string | undefined,
  input: { signerName: string; signerEmail: string }
): Promise<WaMaxPriceAgreement> {
  const { businessId, token } = await ownerBusinessId(channelId);
  await graphRequest({
    method: 'POST',
    path: `${businessId}/max_price_agreements`,
    token,
    body: { signer_name: input.signerName, signer_email: input.signerEmail },
    errorCode: 'WA_MAX_PRICE_AGREEMENT_FAILED',
  });
  return getMaxPriceAgreement(channelId);
}

export interface WaReachEstimate {
  currency: string | null;
  estimates: Array<{
    bidAmountMinor: number;
    users: number;
    deliveriesLower: number;
    deliveriesUpper: number;
    costLower: number;
    costUpper: number;
  }>;
}

/** Meta's planning estimate of deliveries and cost at different maximum prices. */
export async function getReachEstimate(
  channelId: string | undefined,
  input: { countries: string[]; interval: (typeof MM_REACH_INTERVALS)[number] }
): Promise<WaReachEstimate> {
  const { wabaId, token } = await wabaAccess(channelId);
  const res = await graphRequest({
    path: `${wabaId}/reachestimate`,
    token,
    query: {
      targeting_spec: JSON.stringify({
        geo_locations: { countries: input.countries.map((c) => c.toUpperCase()) },
      }),
      date_interval: input.interval,
    },
    errorCode: 'WA_REACH_ESTIMATE_FAILED',
  });
  const body = Array.isArray(res?.data) ? res.data[0] : res;
  const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  return {
    currency: typeof body?.waba_currency === 'string' ? body.waba_currency : null,
    estimates: (Array.isArray(body?.estimates) ? body.estimates : []).map((e: any) => ({
      bidAmountMinor: num(e?.bid_amount),
      users: num(e?.users),
      deliveriesLower: num(e?.deliveries_lower_bound),
      deliveriesUpper: num(e?.deliveries_upper_bound),
      costLower: num(e?.cost_lower_bound),
      costUpper: num(e?.cost_upper_bound),
    })),
  };
}

// ── Link clicks and landing-page views (the `messages` webhook) ─────────────

/**
 * Record `user_actions` from a `messages` webhook: link clicks on marketing
 * messages and the landing-page views that follow. Meta sends no customer or
 * message id with these, so they are counted per number and correlated with each
 * other by `tracking_token` (then `click_id`). Replays are deduplicated.
 */
export async function recordMarketingUserActions(value: any): Promise<number> {
  const actions: any[] = Array.isArray(value?.user_actions) ? value.user_actions : [];
  if (!actions.length) return 0;
  const phoneNumberId = String(value?.metadata?.phone_number_id ?? '');
  const channel = phoneNumberId
    ? await prisma.waChannel
        .findUnique({ where: { phoneNumberId }, select: { id: true } })
        .catch(() => null)
    : null;
  const rows = actions
    .map((a) => {
      const actionType = String(a?.action_type ?? '').toLowerCase();
      if (!actionType) return null;
      const ts = Number(a?.timestamp);
      const occurredAt = Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date();
      const d = a?.marketing_messages_link_click_data ?? {};
      const clickId = typeof d.click_id === 'string' && d.click_id ? d.click_id : null;
      const trackingToken =
        typeof d.tracking_token === 'string' && d.tracking_token ? d.tracking_token : null;
      const component =
        typeof d.click_component === 'string' && d.click_component
          ? d.click_component.toLowerCase()
          : null;
      const productId = d.product_id != null && d.product_id !== '' ? String(d.product_id) : null;
      const dedupeKey = crypto
        .createHash('sha256')
        .update(
          [phoneNumberId, actionType, clickId ?? '', trackingToken ?? '', String(ts)].join('|')
        )
        .digest('hex');
      return {
        channelId: channel?.id ?? null,
        actionType,
        clickId,
        trackingToken,
        component,
        productId,
        occurredAt,
        dedupeKey,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);
  if (!rows.length) return 0;
  const res = await prisma.waMarketingEvent.createMany({ data: rows, skipDuplicates: true });
  if (res.count) emitWa('wa:marketing-event', { count: res.count });
  return res.count;
}

// ── Metrics ──────────────────────────────────────────────────────────────────

/** Sends, deliveries, reads, clicks and spend */
const MM_BASIC_METRICS = ['SENT', 'DELIVERED', 'READ', 'CLICKED', 'COST'] as const;

/** Conversion metrics Meta reports for marketing messages (website and app events) */
const MM_CONVERSION_METRICS = [
  'WEBSITE_ADD_TO_CART',
  'WEBSITE_CHECKOUTS_INITIATED',
  'WEBSITE_PURCHASES',
  'WEBSITE_PURCHASES_CONVERSION_VALUE',
  'WEBSITE_LEAD',
  'WEBSITE_COMPLETE_REGISTRATION',
  'WEBSITE_VIEW_CONTENT',
  'APP_ADD_TO_CART',
  'APP_CHECKOUTS_INITIATED',
  'APP_PURCHASES',
  'APP_PURCHASES_CONVERSION_VALUE',
  'APP_ACTIVATIONS',
] as const;

export interface WaMarketingTemplateMetrics {
  templateId: string;
  name: string;
  sent: number;
  delivered: number;
  read: number;
  clicked: number;
  spend: number;
  /** Website / app conversions Meta attributes to the template, by metric */
  conversions: Record<string, number>;
}

export interface WaMarketingMessagesMetrics {
  days: number;
  /** Our own record of clicks and landing-page views (from the webhook) */
  events: {
    clicks: number;
    landingPageViews: number;
    byComponent: Record<string, number>;
    daily: Array<{ date: string; clicks: number; landingPageViews: number }>;
  };
  /** Our sends that went through the marketing endpoint */
  sends: { total: number; delivered: number; read: number; failed: number };
  /** Meta's per-template figures for marketing-endpoint sends */
  meta: {
    available: boolean;
    error?: string;
    currency: string | null;
    templates: WaMarketingTemplateMetrics[];
    covered: number;
    total: number;
  };
}

/**
 * A data point's figures, whatever shape Meta gives each one: plain numbers by
 * name (`sent`, `website_purchases`), and list entries by name and type
 * (`cost.amount_spent`, `clicked.unique_url_button`). Clicks are read with
 * `templateClickCount`, which knows which of the click entries are clicks.
 */
export function pointFigures(p: any): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(p ?? {})) {
    if (['template_id', 'start', 'end'].includes(k)) continue;
    if (
      typeof v === 'number' ||
      (typeof v === 'string' && v !== '' && Number.isFinite(Number(v)))
    ) {
      out[k.toLowerCase()] = (out[k.toLowerCase()] ?? 0) + Number(v);
    } else if (Array.isArray(v)) {
      for (const item of v) {
        const n = Number(item?.value ?? item?.count);
        if (!Number.isFinite(n)) continue;
        const key = item?.type ? `${k}.${String(item.type).toLowerCase()}` : k.toLowerCase();
        out[key] = (out[key] ?? 0) + n;
      }
    }
  }
  return out;
}

/** How far back Meta's template analytics go */
const MM_METRICS_MAX_DAYS = 90;
/** Templates read from Meta per request (10 per call) */
const MM_METRICS_MAX_TEMPLATES = 50;

export async function getMarketingMessagesMetrics(
  requestedDays = 30
): Promise<WaMarketingMessagesMetrics> {
  const days = Math.min(Math.max(Math.trunc(requestedDays) || 30, 1), MM_METRICS_MAX_DAYS);
  const cacheKey = `wa:mm-metrics:${days}`;
  const cached = await redis.get(cacheKey).catch(() => null);
  if (cached) {
    try {
      return JSON.parse(cached) as WaMarketingMessagesMetrics;
    } catch {
      // fall through
    }
  }

  const since = new Date(Date.now() - days * 86_400_000);
  // Counted by the database. Every event of the window used to be read into
  // memory and counted here; a busy account records tens of thousands of clicks
  // a month, and 90 days of them is a dashboard request that can run a pod out
  // of heap. Days are UTC, as before.
  const [byTypeAndComponent, dailyRows, sendGroups] = await Promise.all([
    prisma.waMarketingEvent.groupBy({
      by: ['actionType', 'component'],
      where: { occurredAt: { gte: since } },
      _count: { _all: true },
    }),
    prisma.$queryRaw<Array<{ day: string; action_type: string; n: bigint | number }>>`
      SELECT to_char(date_trunc('day', "occurredAt"), 'YYYY-MM-DD') AS day,
             "actionType" AS action_type,
             count(*) AS n
        FROM "WaMarketingEvent"
       WHERE "occurredAt" >= ${since}
       GROUP BY 1, 2
       ORDER BY 1`,
    prisma.waMessage.groupBy({
      by: ['status'],
      where: { sentVia: 'MARKETING_MESSAGES', createdAt: { gte: since } },
      _count: { _all: true },
    }),
  ]);
  const byComponent: Record<string, number> = {};
  let clicks = 0;
  let views = 0;
  for (const g of byTypeAndComponent) {
    const n = g._count._all;
    if (g.actionType === 'landing_page_view') {
      views += n;
    } else {
      clicks += n;
      const c = g.component ?? 'unknown';
      byComponent[c] = (byComponent[c] ?? 0) + n;
    }
  }
  const byDay = new Map<string, { clicks: number; landingPageViews: number }>();
  for (const r of dailyRows) {
    const day = byDay.get(r.day) ?? { clicks: 0, landingPageViews: 0 };
    const n = Number(r.n);
    if (r.action_type === 'landing_page_view') day.landingPageViews += n;
    else day.clicks += n;
    byDay.set(r.day, day);
  }
  const count = (statuses: string[]) =>
    sendGroups.filter((g) => statuses.includes(g.status)).reduce((s, g) => s + g._count._all, 0);

  const result: WaMarketingMessagesMetrics = {
    days,
    events: {
      clicks,
      landingPageViews: views,
      byComponent,
      daily: [...byDay.entries()]
        .map(([date, v]) => ({ date, ...v }))
        .sort((a, b) => a.date.localeCompare(b.date)),
    },
    sends: {
      total: sendGroups.reduce((s, g) => s + g._count._all, 0),
      delivered: count(['DELIVERED', 'READ']),
      read: count(['READ']),
      failed: count(['FAILED']),
    },
    meta: await metaTemplateMetrics(days),
  };
  await redis.set(cacheKey, JSON.stringify(result), 'EX', METRICS_CACHE_TTL_S).catch(() => {});
  return result;
}

async function metaTemplateMetrics(days: number): Promise<WaMarketingMessagesMetrics['meta']> {
  const templates = await prisma.waTemplate.findMany({
    where: { category: 'MARKETING', metaId: { not: null } },
    select: { metaId: true, name: true },
    orderBy: { updatedAt: 'desc' },
  });
  const empty = { currency: null, templates: [], covered: 0, total: templates.length };
  if (!templates.length) return { available: true, ...empty };
  let access;
  try {
    access = await templateWaba();
  } catch (e) {
    return { available: false, error: (e as Error).message, ...empty };
  }
  const { wabaId, token } = access;
  const names = new Map(templates.map((t) => [t.metaId as string, t.name]));
  const ids = templates.slice(0, MM_METRICS_MAX_TEMPLATES).map((t) => t.metaId as string);
  const end = Math.floor(Date.now() / 1000);
  const start = end - days * 86_400;
  const agg = new Map<string, WaMarketingTemplateMetrics>();
  let error: string | undefined;
  for (let i = 0; i < ids.length; i += 10) {
    const batch = ids.slice(i, i + 10);
    try {
      const read = (metrics: readonly string[]) =>
        graphRequest({
          path: `${wabaId}/template_analytics`,
          token,
          query: {
            start,
            end,
            granularity: 'DAILY',
            product_type: 'MARKETING_MESSAGES_LITE_API',
            template_ids: JSON.stringify(batch),
            metric_types: JSON.stringify(metrics),
          },
        });
      // The conversion metrics are the Marketing Messages API's own; an account
      // Meta has not onboarded may be refused them, so the basic figures are
      // asked for again on their own rather than leaving the table empty.
      const res = await read([...MM_BASIC_METRICS, ...MM_CONVERSION_METRICS]).catch(() =>
        read(MM_BASIC_METRICS)
      );
      for (const block of Array.isArray(res?.data) ? res.data : []) {
        for (const p of Array.isArray(block?.data_points) ? block.data_points : []) {
          const id = String(p?.template_id ?? '');
          if (!id) continue;
          const row = agg.get(id) ?? {
            templateId: id,
            name: names.get(id) ?? id,
            sent: 0,
            delivered: 0,
            read: 0,
            clicked: 0,
            spend: 0,
            conversions: {},
          };
          const f = pointFigures(p);
          row.sent += f.sent ?? 0;
          row.delivered += f.delivered ?? 0;
          row.read += f.read ?? 0;
          // Clicks, not clicks plus unique clickers (see templateClickCount)
          row.clicked += templateClickCount(p?.clicked);
          row.spend += f['cost.amount_spent'] ?? 0;
          for (const [k, v] of Object.entries(f)) {
            if (/^(website|app)_/.test(k)) row.conversions[k] = (row.conversions[k] ?? 0) + v;
          }
          agg.set(id, row);
        }
      }
    } catch (e) {
      error = (e as Error).message;
    }
  }
  const currency = await graphRequest({ path: wabaId, token, query: { fields: 'currency' } })
    .then((r) => (typeof r?.currency === 'string' ? r.currency : null))
    .catch(() => null);
  return {
    available: !error || agg.size > 0,
    ...(error ? { error } : {}),
    currency,
    templates: [...agg.values()]
      .map((r) => ({ ...r, spend: Math.round(r.spend * 100) / 100 }))
      .sort((a, b) => b.sent - a.sent),
    covered: ids.length,
    total: templates.length,
  };
}
