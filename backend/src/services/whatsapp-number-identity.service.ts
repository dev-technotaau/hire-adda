/**
 * A number's public identity: its display name (and a requested change under
 * Meta's review), and its Official Business Account (blue tick) request.
 *
 * Both used to be WhatsApp Manager only. A rename meant leaving the console,
 * and Meta's verdict — which arrives days later on the `phone_number_name_update`
 * webhook — went nowhere, so a rejected name was only discovered by someone
 * noticing customers still saw the old one. An approved name also has to be
 * re-registered within 14 days or it lapses, and nothing said so.
 */
import { prisma } from '../config/prisma';
import logger from '../config/logger';
import { AppError } from '../middleware/error';
import { AuditService } from './audit.service';
import { channelWithToken } from './whatsapp-channel.service';
import { graphRequest } from './whatsapp-graph';
import { emitWa } from '../utils/whatsapp-realtime';

/* eslint-disable @typescript-eslint/no-explicit-any -- Meta's response shapes */

/** After Meta approves a name, the number must re-register within this window. */
export const NAME_REREGISTER_DAYS = 14;

/** Meta's reasons for refusing a display name, in words an operator can act on. */
export const NAME_REJECTION_REASONS: Record<string, string> = {
  NAME_EMPLOYEE_ISSUE: "It includes a person's name or an employee's identifier.",
  NAME_INDIVIDUAL_ISSUE: "It includes a person's name or an employee's identifier.",
  NAME_ENDCLIENT_NOTRELATED: "It includes the name of a business that isn't yours.",
  NAME_FORMAT_UNACCEPTABLE: 'Its format is not allowed (capitals, symbols or spacing).',
  NAME_NOT_CONSISTENT: "It doesn't match the business's branding (website, documents).",
  UNKNOWN: 'Meta did not say why. Contact Meta support.',
};

export interface WaNumberIdentity {
  channelId: string;
  displayPhone: string;
  /** The name customers see now */
  verifiedName: string | null;
  /** Meta's review state of the current name */
  nameStatus: string | null;
  /** A requested new name and its review state */
  newDisplayName: string | null;
  newNameStatus: string | null;
  rejectionReason: string | null;
  rejectionText: string | null;
  decisionAt: string | null;
  /**
   * After an approved change: the date by which the number must be re-registered
   * for the new name to take effect, while that is still outstanding.
   */
  reRegisterBy: string | null;
  /** Official Business Account request status (blue tick) */
  obaStatus: string | null;
  obaCheckedAt: string | null;
  /** Did Meta answer the read — false means the check failed, not the account */
  available: boolean;
  error?: string;
}

type ChannelRow = NonNullable<Awaited<ReturnType<typeof prisma.waChannel.findUnique>>>;

function reRegisterBy(channel: ChannelRow): string | null {
  if (channel.newNameStatus !== 'APPROVED' || !channel.nameDecisionAt) return null;
  // Registered after the approval: done
  if (channel.registeredAt && channel.registeredAt >= channel.nameDecisionAt) return null;
  return new Date(
    channel.nameDecisionAt.getTime() + NAME_REREGISTER_DAYS * 86_400_000
  ).toISOString();
}

function toIdentity(channel: ChannelRow, extra: { available: boolean; error?: string }) {
  const reason = channel.nameRejectionReason;
  return {
    channelId: channel.id,
    displayPhone: channel.displayPhone,
    verifiedName: channel.displayName,
    nameStatus: channel.nameStatus,
    newDisplayName: channel.newDisplayName,
    newNameStatus: channel.newNameStatus,
    rejectionReason: reason,
    rejectionText: reason ? (NAME_REJECTION_REASONS[reason] ?? reason) : null,
    decisionAt: channel.nameDecisionAt?.toISOString() ?? null,
    reRegisterBy: reRegisterBy(channel),
    obaStatus: channel.obaStatus,
    obaCheckedAt: channel.obaCheckedAt?.toISOString() ?? null,
    ...extra,
  } satisfies WaNumberIdentity;
}

function upper(v: unknown): string | null {
  return typeof v === 'string' && v ? v.toUpperCase() : null;
}

/**
 * Read the name and blue-tick state from Meta onto the channel.
 *
 * Two requests on purpose: a token that cannot read `official_business_account`
 * must not take the display name down with it.
 */
export async function refreshNumberIdentity(channelId?: string): Promise<WaNumberIdentity> {
  const { channel, token } = await channelWithToken(channelId);
  let error: string | undefined;
  const data: Record<string, unknown> = {};
  try {
    const name = await graphRequest({
      path: channel.phoneNumberId,
      token,
      query: { fields: 'verified_name,name_status,new_display_name,new_name_status' },
    });
    if (typeof name.verified_name === 'string') data.displayName = name.verified_name;
    data.nameStatus = upper(name.name_status);
    data.newDisplayName =
      typeof name.new_display_name === 'string' && name.new_display_name
        ? name.new_display_name
        : null;
    data.newNameStatus = upper(name.new_name_status);
  } catch (e) {
    error = (e as Error).message;
  }
  try {
    const oba = await graphRequest({
      path: channel.phoneNumberId,
      token,
      query: { fields: 'official_business_account' },
    });
    data.obaStatus = upper(oba?.official_business_account?.oba_status);
    data.obaCheckedAt = new Date();
  } catch (e) {
    error ??= (e as Error).message;
  }
  const updated = Object.keys(data).length
    ? await prisma.waChannel.update({ where: { id: channel.id }, data })
    : channel;
  return toIdentity(updated, { available: !error, ...(error ? { error } : {}) });
}

/** What the console shows without asking Meta (the last read, plus webhook verdicts). */
export async function getNumberIdentity(channelId?: string): Promise<WaNumberIdentity> {
  const { channel } = await channelWithToken(channelId);
  return toIdentity(channel, { available: true });
}

/**
 * Ask Meta to change the number's display name. Meta reviews it (usually within
 * a few days) and answers on the `phone_number_name_update` webhook; the current
 * name stays until then. Meta allows ten requests per number in 30 days.
 */
export async function requestDisplayNameChange(
  channelId: string | undefined,
  newName: string
): Promise<WaNumberIdentity> {
  const { channel, token } = await channelWithToken(channelId);
  const name = newName.trim();
  if (name === channel.displayName) {
    throw new AppError('That is already the display name', 400, 'WA_NAME_UNCHANGED');
  }
  await graphRequest({
    method: 'POST',
    path: channel.phoneNumberId,
    token,
    query: { new_display_name: name },
    errorCode: 'WA_NAME_CHANGE_FAILED',
  });
  const updated = await prisma.waChannel.update({
    where: { id: channel.id },
    data: {
      newDisplayName: name,
      newNameStatus: 'PENDING_REVIEW',
      nameRejectionReason: null,
      nameDecisionAt: null,
    },
  });
  emitWa('wa:channel', { channelId: channel.id, identity: true });
  return toIdentity(updated, { available: true });
}

export interface ObaRequestInput {
  businessWebsiteUrl: string;
  primaryCountryOfOperation: string;
  primaryLanguage: string;
  parentBusinessOrBrand?: string;
  supportingLinks: string[];
  additionalSupportingInformation?: string;
}

/**
 * Request the blue tick. Meta needs the business verified, two-step verification
 * on and an approved display name; it refuses otherwise with a reason we pass
 * through. A refused request can be sent again after 30 days.
 */
export async function requestOfficialBusinessAccount(
  channelId: string | undefined,
  input: ObaRequestInput
): Promise<WaNumberIdentity> {
  const { channel, token } = await channelWithToken(channelId);
  await graphRequest({
    method: 'POST',
    path: `${channel.phoneNumberId}/official_business_account`,
    token,
    body: {
      business_website_url: input.businessWebsiteUrl,
      primary_country_of_operation: input.primaryCountryOfOperation,
      primary_language: input.primaryLanguage,
      ...(input.parentBusinessOrBrand
        ? { parent_business_or_brand: input.parentBusinessOrBrand }
        : {}),
      supporting_links: input.supportingLinks,
      ...(input.additionalSupportingInformation
        ? { additional_supporting_information: input.additionalSupportingInformation }
        : {}),
    },
    errorCode: 'WA_OBA_REQUEST_FAILED',
  });
  // Meta does not echo the new state; read it back
  return refreshNumberIdentity(channel.id).catch(async () => {
    const updated = await prisma.waChannel.update({
      where: { id: channel.id },
      data: { obaStatus: 'PENDING', obaCheckedAt: new Date() },
    });
    return toIdentity(updated, { available: true });
  });
}

const digits = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/**
 * Meta's verdict on a requested display name (`phone_number_name_update`).
 *
 * The payload names the number only by its display number, so it is matched on
 * digits within the WABA the entry came from.
 */
export async function applyNameDecision(value: any, wabaId?: string): Promise<void> {
  const phone = digits(value?.display_phone_number);
  const decision = upper(value?.decision);
  if (!phone || !decision) return;
  const candidates = await prisma.waChannel.findMany({
    where: wabaId ? { wabaId } : {},
  });
  const channel = candidates.find((c) => digits(c.displayPhone) === phone);
  if (!channel) {
    logger.warn(`WhatsApp name decision for unknown number ${phone} (${decision})`);
    return;
  }
  const requested =
    typeof value?.requested_verified_name === 'string' && value.requested_verified_name
      ? value.requested_verified_name
      : channel.newDisplayName;
  const rawReason = upper(value?.rejection_reason);
  const reason = decision === 'REJECTED' ? (rawReason ?? 'UNKNOWN') : null;
  const now = new Date();
  const isChange = !!channel.newDisplayName || requested !== channel.displayName;
  const data = isChange
    ? {
        newDisplayName: requested ?? null,
        newNameStatus: decision,
        nameRejectionReason: reason,
        nameDecisionAt: now,
      }
    : {
        // The name the number was created with: its review is the current name's
        nameStatus: decision,
        nameRejectionReason: reason,
        nameDecisionAt: now,
      };
  await prisma.waChannel.update({ where: { id: channel.id }, data });
  await AuditService.log({
    // A refusal goes to the account-alert banner; other verdicts to the trail
    action: decision === 'REJECTED' ? 'WA_DISPLAY_NAME_REJECTED' : 'WA_DISPLAY_NAME_DECISION',
    entity: 'WaChannel',
    entityId: channel.id,
    performedBy: null,
    actorType: 'WEBHOOK',
    source: 'webhook:whatsapp',
    details: {
      number: channel.displayPhone,
      requestedName: requested ?? null,
      decision,
      rejectionReason: reason,
    },
  }).catch(() => {});
  emitWa('wa:channel', { channelId: channel.id, identity: true });
  if (decision === 'REJECTED') {
    logger.warn(
      `WhatsApp display name "${requested}" for ${channel.displayPhone} rejected: ${reason}`
    );
  }
}

/** Daily: keep the name and blue-tick state current for every active number. */
export async function refreshAllNumberIdentities(): Promise<number> {
  const channels = await prisma.waChannel.findMany({
    where: { isActive: true },
    select: { id: true },
  });
  let refreshed = 0;
  for (const c of channels) {
    try {
      const r = await refreshNumberIdentity(c.id);
      if (r.available) refreshed += 1;
    } catch (e) {
      logger.warn(`WhatsApp identity refresh failed for ${c.id}: ${(e as Error).message}`);
    }
  }
  return refreshed;
}
