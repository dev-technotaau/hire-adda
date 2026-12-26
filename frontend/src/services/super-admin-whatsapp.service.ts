import api from '@/lib/api';
import { API } from '@/constants/api';
import { assertUploadSize, assertWaMediaSize, MAX_UPLOAD_BYTES } from '@/constants/config';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type { TemplateSendPayload } from '@/lib/whatsapp-template-vars';
import type { WaCampaignTemplateParams } from '@/types/whatsapp';
import type {
  WaAccountAlert,
  WaInboundWebhookHealth,
  WaInboundWebhookEvent,
} from '@/types/whatsapp';
import type {
  WaCapiEvent,
  WaCapiStatus,
  WaCreativeFeatures,
  WaFlowKeyState,
  WaMarketingMessagesMetrics,
  WaMarketingMessagesStatus,
  WaMaxPriceAgreement,
  WaMmProductPolicy,
  WaNumberIdentity,
  WaObaRequestInput,
  WaQrCode,
  WaQrCodeList,
  WaReachEstimate,
  WaTemplateGroup,
  WaTemplateGroupAnalytics,
  WaTemplateOptimization,
  WaWelcomeSequence,
  WaWelcomeSequenceInput,
} from '@/types/whatsapp';
import type {
  WaFlow,
  WaFlowAnalytics,
  WaFlowDesign,
  WaFlowDataSources,
  WaFlowSubmission,
  WaFlowSubmissionFilters,
} from '@/types/whatsapp';
import type {
  WaAgent,
  WaAgentProductivity,
  WaAnalyticsOverview,
  WaCampaign,
  WaCampaignTemplate,
  WaCostSummary,
  WaOptOutPoint,
  WaSlaMetrics,
  WaTimeSeriesPoint,
  WaCampaignsPage,
  WaCannedReply,
  WaFaq,
  WaAutoMediaArea,
  WaReplyContent,
  WaReplyMediaKind,
  WaStoredFile,
  WaChannel,
  WaBusinessUsername,
  WaChannelTestResult,
  WaBusinessProfile,
  WaCommerceSettings,
  WaConversationalAutomation,
  WaInteractiveInput,
  WaContact,
  WaContactsPage,
  WaPlatformUsersPage,
  WaDuplicateGroup,
  WaMergeResult,
  WaImportJob,
  WaConversation,
  WaConversationMedia,
  WaConversationsPage,
  WaThreadSearchResult,
  WaForwardResult,
  WaConsentEvent,
  WaKeywordRule,
  WaMatchType,
  WaBotFlow,
  WaBotStep,
  WaConversationBotFlows,
  WaFailedMediaArchive,
  WaMessage,
  WaNote,
  WaRecipientsPage,
  WaSequenceStep,
  WaSettings,
  WaTemplate,
  WaTemplateAnalytics,
  WaTemplateKind,
  WaTemplatesPage,
  WaLibraryTemplate,
  WaAudiencePreview,
  WaCampaignPreflight,
  WaCampaignVariant,
  WaAbMetric,
  WaAbTestReport,
  WaSegmentFilter,
  WaShortLink,
  WaLinkOption,
  WaConversionKey,
  WaRoutingAgent,
  WaAgentStatus,
  WaAssignmentRule,
  WaSlaClock,
  WaWallboard,
  WaContactField,
  WaScoreRule,
  WaScoreHistory,
  WaAutomation,
  WaAutomationRun,
  WaBestSendTimes,
  WaCampaignApprovalNeed,
  WaMediaLibraryItem,
  WaCampaignExperiment,
  WaAssistIntent,
  WaConversationAssist,
  WaGroup,
  WaGroupJoinMode,
  WaGroupJoinRequest,
  WaGroupMessage,
  WaGroupSyncResult,
  WaGroupsList,
  WaBotFlowVersions,
  WaBotStepReportRow,
  WaBotSimMessage,
  WaBotSimState,
  WaFlowChoiceList,
  WaConversionKeys,
  WaCampaignClickConversions,
  WaScheduledMessage,
  WaScheduledMessageStatus,
  WaScheduledMessageWithContact,
  WaScheduledTemplateParamsInput,
  WaHeatmapPoint,
  WaKeywordCount,
  WaHealthSnapshot,
  WaCsatSummary,
  WaMetaAnalytics,
  WaOptOutSummary,
  WaClickPoint,
  WaCtwaReport,
  WaSegmentPerformance,
  WaCohortReport,
  WaCampaignLinkStats,
  WaCampaignClickStats,
  WaSuppression,
  WaSuppressionsPage,
  WaSegment,
  WaConversion,
  WaConversionSummary,
  WaPlatformContext,
} from '@/types/whatsapp';

/**
 * Budget for a request that carries a file, in ms.
 *
 * The shared axios instance allows 30s, which is fine for JSON and far too
 * short for an upload: a large attachment on a slow uplink blew through it, the
 * browser aborted, the operator saw "Failed to send media" — and the backend
 * finished the Graph upload and delivered the message anyway. The idempotency
 * key covers the retry; this stops the false failure happening in the first
 * place.
 */
const UPLOAD_TIMEOUT_MS = 120_000;

function toMediaForm(
  file: File,
  conversationId?: string,
  phone?: string,
  channelId?: string,
): FormData {
  const form = new FormData();
  form.append('file', file);
  if (conversationId) form.append('conversationId', conversationId);
  // Only when there is no conversation yet; the backend prefers conversationId.
  else if (phone) form.append('phone', phone);
  // A campaign has neither: its header media is one file for the whole audience,
  // staged under the campaign's own channel so the media id is scoped to the
  // number the broadcast actually sends from.
  else if (channelId) form.append('channelId', channelId);
  return form;
}

/**
 * PUT a file straight to storage and return the key the API takes in place of
 * the bytes.
 *
 * Everything else in this file goes through the BFF proxy, which buffers the
 * whole body before forwarding it and is capped by the hosting platform at a few
 * megabytes. That cap — not WhatsApp — is why an ordinary 6 MB PDF could not be
 * sent. The signed URL is deliberately fetched through the proxy (it is a tiny
 * JSON call) and only the bytes bypass it.
 */
async function stageDirectUpload(
  file: File,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) throw new Error('Upload cancelled');
  const signed = await api.post(API.SUPER_ADMIN.WA_UPLOAD_SIGN, {
    filename: file.name,
    mime: file.type || 'application/octet-stream',
    size: file.size,
  });
  const data = (signed.data as ApiResponse<{ url: string; key: string; contentType: string }>).data;
  if (!data?.url || !data.key) throw new Error('Could not prepare the upload');
  // Raw XHR, NOT the axios instance: its baseURL is the proxy this whole path
  // exists to avoid, and storage rejects the extra credentialed headers.
  //
  // XHR rather than fetch because only XHR reports upload progress, and this is
  // the branch the LARGEST files take — the one where a static filename and no
  // percentage leaves the operator unable to tell a slow upload from a stalled
  // one on a long call.
  const corsHint = 'If this persists, the storage bucket may be missing a CORS rule for this site.';
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', data.url);
    xhr.setRequestHeader('Content-Type', data.contentType);
    if (onProgress) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(`Upload to storage failed (${xhr.status}). ${corsHint}`));
    };
    // status 0 — the browser blocked it or the connection died, and it never
    // reached storage at all, so there is no status code to report.
    xhr.onerror = () => reject(new Error(`Upload to storage failed (network). ${corsHint}`));
    xhr.onabort = () => reject(new Error('Upload cancelled'));
    // This is the ONLY leg with no deadline of its own — the proxied branch is
    // capped by UPLOAD_TIMEOUT_MS. A half-open connection here (a dropped uplink
    // mid-PUT, which XHR reports as neither load nor error) left the progress bar
    // frozen forever with nothing to press. Scaled to the file: 60s of headroom
    // plus a minute per 5 MB, so a slow-but-alive 90 MB video is not killed for
    // being large.
    xhr.timeout = 60_000 + Math.ceil(file.size / (5 * 1024 * 1024)) * 60_000;
    xhr.ontimeout = () =>
      reject(new Error('Upload to storage timed out — check the connection and try again.'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(file);
  });
  return data.key;
}

/** A file already PUT to storage, named by its key (see stageDirectUpload). */
interface StagedFileRef {
  r2Key: string;
  mime: string;
  filename: string;
}

/** A scheduled template's values with its files named by staged key. */
type StagedTemplateParams = Omit<WaScheduledTemplateParamsInput, 'carouselCards'> & {
  headerFile?: StagedFileRef;
  carouselCards?: Array<
    NonNullable<WaScheduledTemplateParamsInput['carouselCards']>[number] & {
      file?: StagedFileRef;
    }
  >;
};

export interface WaConversationFilters {
  /** Only threads on this connected number (WaChannel id). */
  channelId?: string;
  status?: string;
  assignedTo?: string;
  q?: string;
  unread?: boolean;
  onPlatform?: boolean;
  searchMessages?: boolean;
  includeArchived?: boolean;
  /** ONLY archived threads — the archive as its own view, not mixed into the queue. */
  archivedOnly?: boolean;
  /** Show conversations whose snooze has not expired yet. */
  includeSnoozed?: boolean;
  /** ONLY threads that are currently snoozed. */
  snoozedOnly?: boolean;
  /** Triage labels to match (any-of). */
  labels?: string[];
  /** Only threads where the customer is still waiting on a reply from us. */
  awaiting?: boolean;
  /** Only chats flagged to follow up (WhatsApp could not deliver our message). */
  followUp?: boolean;
  /** The reply target: due soon, or overdue. */
  sla?: 'due_soon' | 'overdue';
  /** The customer's mood, as the free assistant read it. */
  sentiment?: 'negative' | 'neutral' | 'positive';
  /** What the chat is about (the assistant's topic key). */
  intent?: string;
  /** Inclusive `YYYY-MM-DD` lower bound on the thread's last activity. */
  from?: string;
  /** Inclusive `YYYY-MM-DD` upper bound on the thread's last activity. */
  to?: string;
  /**
   * Ordering. `recent` is the default and the only one that used to exist.
   *
   * The cursor is minted against the active sort and the server discards one
   * that does not match, so changing the sort mid-scroll restarts cleanly rather
   * than paging into a different ordering.
   */
  sort?: 'recent' | 'oldest' | 'waiting';
  page?: number;
  limit?: number;
  /**
   * Keyset position of the last row already loaded, from the previous page's
   * `nextCursor`. Preferred over `page`: the list reorders on every inbound
   * message, so an offset page 2 can miss a row that page 1 pushed past it.
   */
  cursor?: string;
}

/** Which half of the traffic the busiest-hours heatmap counts. */
export type WaHeatmapDirection = 'INBOUND' | 'OUTBOUND' | 'ALL';

/**
 * Super-admin WhatsApp inbox API. Targets `/super-admin/whatsapp/*` (SUPER_ADMIN
 * + MFA gated). Backend responses are `{ success, data }` (ApiResponse).
 */
export const superAdminWhatsappService = {
  async listConversations(
    f: WaConversationFilters = {},
  ): Promise<ApiResponse<WaConversationsPage>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONVERSATIONS, {
      params: {
        channelId: f.channelId || undefined,
        status: f.status,
        assignedTo: f.assignedTo,
        q: f.q || undefined,
        unread: f.unread ? 'true' : undefined,
        onPlatform: f.onPlatform === undefined ? undefined : f.onPlatform ? 'true' : 'false',
        searchMessages: f.searchMessages ? 'true' : undefined,
        includeArchived: f.includeArchived ? 'true' : undefined,
        includeSnoozed: f.includeSnoozed ? 'true' : undefined,
        archivedOnly: f.archivedOnly ? 'true' : undefined,
        snoozedOnly: f.snoozedOnly ? 'true' : undefined,
        labels: f.labels?.length ? f.labels.join(',') : undefined,
        awaiting: f.awaiting ? 'true' : undefined,
        followUp: f.followUp ? 'true' : undefined,
        sla: f.sla || undefined,
        sentiment: f.sentiment || undefined,
        intent: f.intent || undefined,
        from: f.from || undefined,
        to: f.to || undefined,
        sort: f.sort && f.sort !== 'recent' ? f.sort : undefined,
        page: f.page,
        limit: f.limit,
        // Keyset position of the last row already loaded. Supersedes `page` —
        // offset paging over a list that reorders on every inbound message drops
        // rows between pages.
        cursor: f.cursor,
      },
    });
    return res.data;
  },

  /** Total unread messages across the inbox (single aggregate) — sidebar badge. */
  /**
   * `total` counts only what the DEFAULT inbox view shows; `snoozedTotal` is the
   * unread sitting in snoozed threads. They were one number built from a
   * different predicate than the list, so the badge could point at messages the
   * list refused to display.
   */
  async getUnreadTotal(): Promise<ApiResponse<{ total: number; snoozedTotal: number }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_UNREAD_TOTAL);
    return res.data;
  },

  async getConversation(id: string): Promise<ApiResponse<WaConversation>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONVERSATION(id));
    return res.data;
  },

  async getMessages(
    id: string,
    before?: string,
    /** Id of the oldest loaded message; disambiguates the boundary second. */
    beforeId?: string,
    /**
     * Centre the page on this message instead of opening at the newest one —
     * how a message-search hit is deep-linked. Mutually exclusive with `before`.
     */
    around?: string,
  ): Promise<ApiResponse<{ items: WaMessage[] }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_MESSAGES(id), {
      params: { before, beforeId, around },
    });
    return res.data;
  },

  /**
   * Every media message in a conversation, newest first. The gallery used to
   * filter the thread buffer the inbox happened to be holding, so it only ever
   * saw the media in the last loaded page.
   */
  async listConversationMedia(
    id: string,
    params: { before?: string; beforeId?: string; limit?: number } = {},
  ): Promise<ApiResponse<{ items: WaConversationMedia[]; hasMore: boolean }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONV_MEDIA(id), { params });
    return res.data;
  },

  // "Delete for me" — soft-delete one or more messages from the inbox view
  // (inbound, outbound, media — anything). The customer keeps their copy.
  async deleteMessages(
    id: string,
    messageIds: string[],
  ): Promise<ApiResponse<{ deleted: number }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_MESSAGES_DELETE(id), { messageIds });
    return res.data;
  },

  async sendMessage(
    id: string,
    text: string,
    contextWamid?: string,
  ): Promise<ApiResponse<WaMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_MESSAGES(id), { text, contextWamid });
    return res.data;
  },

  async markRead(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.post(API.SUPER_ADMIN.WA_READ(id));
    return res.data;
  },

  /**
   * Put a triaged thread back in the unread queue.
   *
   * Local state only: the Cloud API has no un-read call and a read receipt, once
   * sent, cannot be withdrawn — the customer has already seen the blue ticks.
   * This restores our own queue position, nothing more.
   */
  async markUnread(id: string): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_UNREAD(id));
    return res.data;
  },

  /**
   * Show the customer a "typing…" bubble.
   *
   * Purely cosmetic and fire-and-forget: Meta displays it for up to 25s or until
   * the next outbound message, so the composer re-sends it on a throttle instead
   * of cancelling it. Answers `{ sent: false }` when the thread has no inbound
   * message to attach it to (the Cloud API rides the indicator on a read
   * receipt), which is not an error worth showing anyone.
   */
  async sendTyping(id: string): Promise<ApiResponse<{ sent: boolean }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TYPING(id));
    return res.data;
  },

  /**
   * Dismiss Meta's identity-change warning once an agent has re-verified who
   * they are speaking to.
   */
  async acknowledgeIdentityChange(id: string): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_IDENTITY_ACK(id));
    return res.data;
  },

  async assign(id: string, assignedTo: string | null): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_ASSIGN(id), { assignedTo });
    return res.data;
  },

  async setStatus(id: string, status: string): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_STATUS(id), { status });
    return res.data;
  },

  // ── Bulk actions (one atomic backend call; ids OR allMatching+filters) ──
  async bulkConversations(payload: {
    action:
      | 'archive'
      | 'unarchive'
      | 'resolve'
      | 'open'
      | 'pending'
      | 'markRead'
      | 'snooze'
      | 'unsnooze'
      | 'assign'
      | 'addLabel'
      | 'removeLabel';
    ids?: string[];
    allMatching?: boolean;
    filters?: Record<string, unknown>;
    assignedTo?: string | null;
    snoozedUntil?: string | null;
    label?: string;
  }): Promise<
    ApiResponse<{
      count: number;
      /** Rows already in the requested state — skipped, not failed. */
      skippedNoChange?: number;
    }>
  > {
    const res = await api.post(API.SUPER_ADMIN.WA_CONVERSATIONS_BULK, payload);
    return res.data;
  },

  async bulkContacts(payload: {
    action:
      | 'tag'
      | 'untag'
      | 'optIn'
      | 'optOut'
      | 'block'
      | 'unblock'
      | 'addSuppression'
      /** The inverse of `addSuppression`, which had none at this scale. */
      | 'removeSuppression'
      | 'erase';
    ids?: string[];
    allMatching?: boolean;
    filters?: Record<string, unknown>;
    tag?: string;
  }): Promise<
    ApiResponse<{
      count: number;
      skippedOptedOut?: number;
      /** Already in the requested consent state — deliberately left untouched. */
      skippedNoChange?: number;
      failed?: string[];
    }>
  > {
    const res = await api.post(API.SUPER_ADMIN.WA_CONTACTS_BULK, payload);
    return res.data;
  },

  async listChannels(): Promise<ApiResponse<WaChannel[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CHANNELS);
    return res.data;
  },

  /**
   * Connect another WhatsApp business number. `accessToken` is only needed for a
   * number on a different WABA — omitted, it sends with the env token.
   */
  async createChannel(body: {
    phoneNumberId: string;
    wabaId?: string;
    displayPhone?: string;
    displayName?: string;
    accessToken?: string;
    isDefault?: boolean;
  }): Promise<ApiResponse<WaChannel>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CHANNELS, body);
    return res.data;
  },

  /** Edit a channel, rotate its token (null clears it), or activate/deactivate it. */
  async updateChannel(
    id: string,
    patch: {
      wabaId?: string;
      displayPhone?: string;
      displayName?: string | null;
      accessToken?: string | null;
      isActive?: boolean;
    },
  ): Promise<ApiResponse<WaChannel>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_CHANNEL(id), patch);
    return res.data;
  },

  /** Make this the number campaigns and console-started conversations go out from. */
  async setDefaultChannel(id: string): Promise<ApiResponse<WaChannel>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CHANNEL_DEFAULT(id));
    return res.data;
  },

  /**
   * Can we still talk to Meta as this number? Resolves with `ok: false` and the
   * reason on a credential failure — an expired token is a test result, not a
   * request error.
   */
  async testChannel(id: string): Promise<ApiResponse<WaChannelTestResult>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CHANNEL_TEST(id));
    return res.data;
  },

  // ── Number identity: business profile, registration, commerce ──
  //
  // All of this used to live only in Meta Business Manager, so the console could
  // report a number's health but not change a single thing a customer sees.

  /** The number's WhatsApp username, read fresh from Meta. */
  async getBusinessUsername(channelId?: string): Promise<ApiResponse<WaBusinessUsername>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CHANNEL_USERNAME, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /**
   * Claim or change the number's username. `transfer` takes it over from
   * another number in the same business portfolio.
   */
  async setBusinessUsername(
    username: string,
    transfer: boolean,
    channelId?: string,
  ): Promise<ApiResponse<WaBusinessUsername>> {
    const res = await api.put(
      API.SUPER_ADMIN.WA_CHANNEL_USERNAME,
      { username, transfer },
      { params: channelId ? { channelId } : {} },
    );
    return res.data;
  },

  /** Give up the number's username. */
  async deleteBusinessUsername(channelId?: string): Promise<ApiResponse<WaBusinessUsername>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CHANNEL_USERNAME, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** Usernames Meta has reserved for this business. */
  async getBusinessUsernameSuggestions(
    channelId?: string,
  ): Promise<ApiResponse<{ suggestions: string[] }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CHANNEL_USERNAME_SUGGESTIONS, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** The profile customers see when they tap the business name in WhatsApp. */
  async getBusinessProfile(channelId?: string): Promise<ApiResponse<WaBusinessProfile>> {
    const res = await api.get(API.SUPER_ADMIN.WA_BUSINESS_PROFILE, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** Only the keys supplied are written — Meta leaves an omitted field alone. */
  async updateBusinessProfile(
    patch: {
      about?: string;
      address?: string;
      description?: string;
      email?: string;
      websites?: string[];
      vertical?: string;
      profilePictureHandle?: string;
    },
    channelId?: string,
  ): Promise<ApiResponse<WaBusinessProfile>> {
    const res = await api.post(API.SUPER_ADMIN.WA_BUSINESS_PROFILE, patch, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** Upload a profile photo; returns Meta's resumable-upload handle to save with. */
  async uploadProfilePhoto(file: File): Promise<ApiResponse<{ handle: string }>> {
    const form = new FormData();
    form.append('file', file);
    const res = await api.post(API.SUPER_ADMIN.WA_BUSINESS_PROFILE_PHOTO, form);
    return res.data;
  },

  /** Register the number for Cloud API use with its six-digit two-step PIN. */
  async registerNumber(pin: string, channelId?: string): Promise<ApiResponse<WaChannel>> {
    const res = await api.post(
      API.SUPER_ADMIN.WA_CHANNEL_REGISTER,
      { pin },
      { params: channelId ? { channelId } : {} },
    );
    return res.data;
  },

  /** Rotate the two-step PIN on a number that is already registered. */
  async setTwoStepPin(pin: string, channelId?: string): Promise<ApiResponse<WaChannel>> {
    const res = await api.post(
      API.SUPER_ADMIN.WA_CHANNEL_TWO_STEP_PIN,
      { pin },
      { params: channelId ? { channelId } : {} },
    );
    return res.data;
  },

  /** Take the number off the Cloud API (e.g. moving it to another platform). */
  async deregisterNumber(channelId?: string): Promise<ApiResponse<WaChannel>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CHANNEL_DEREGISTER, undefined, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** Ice breakers, commands and the welcome-message hook, read live from Meta. */
  async getConversationalAutomation(
    channelId?: string,
  ): Promise<ApiResponse<WaConversationalAutomation>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONVERSATIONAL_AUTOMATION, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /**
   * Meta replaces the whole set on every write, so an omitted key is filled in
   * from the current value server-side rather than clearing it.
   */
  async updateConversationalAutomation(
    patch: Partial<WaConversationalAutomation>,
    channelId?: string,
  ): Promise<ApiResponse<WaConversationalAutomation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONVERSATIONAL_AUTOMATION, patch, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async getCommerceSettings(channelId?: string): Promise<ApiResponse<WaCommerceSettings>> {
    const res = await api.get(API.SUPER_ADMIN.WA_COMMERCE_SETTINGS, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async updateCommerceSettings(
    patch: { isCartEnabled?: boolean; isCatalogVisible?: boolean; catalogId?: string | null },
    channelId?: string,
  ): Promise<ApiResponse<WaCommerceSettings>> {
    const res = await api.post(API.SUPER_ADMIN.WA_COMMERCE_SETTINGS, patch, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  // ── Display name and Official Business Account ──

  /** The last-known name and blue-tick state (webhook verdicts included). */
  async getNumberIdentity(channelId?: string): Promise<ApiResponse<WaNumberIdentity>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CHANNEL_IDENTITY, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** Re-read the name and blue-tick state from Meta. */
  async refreshNumberIdentity(channelId?: string): Promise<ApiResponse<WaNumberIdentity>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CHANNEL_IDENTITY_REFRESH, undefined, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** Ask Meta to change the display name (reviewed; the old name stays until then). */
  async requestDisplayName(
    displayName: string,
    channelId?: string,
  ): Promise<ApiResponse<WaNumberIdentity>> {
    const res = await api.post(
      API.SUPER_ADMIN.WA_CHANNEL_DISPLAY_NAME,
      { displayName },
      { params: channelId ? { channelId } : {} },
    );
    return res.data;
  },

  /** Request the Official Business Account (blue tick). */
  async requestOfficialBusinessAccount(
    input: WaObaRequestInput,
    channelId?: string,
  ): Promise<ApiResponse<WaNumberIdentity>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CHANNEL_OBA, input, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  // ── QR codes and chat links ──

  async listQrCodes(channelId?: string): Promise<ApiResponse<WaQrCodeList>> {
    const res = await api.get(API.SUPER_ADMIN.WA_QR_CODES, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async createQrCode(prefilledMessage: string, channelId?: string): Promise<ApiResponse<WaQrCode>> {
    const res = await api.post(
      API.SUPER_ADMIN.WA_QR_CODES,
      { prefilledMessage },
      { params: channelId ? { channelId } : {} },
    );
    return res.data;
  },

  async updateQrCode(
    code: string,
    prefilledMessage: string,
    channelId?: string,
  ): Promise<ApiResponse<WaQrCode>> {
    const res = await api.patch(
      API.SUPER_ADMIN.WA_QR_CODE(code),
      { prefilledMessage },
      { params: channelId ? { channelId } : {} },
    );
    return res.data;
  },

  async deleteQrCode(code: string, channelId?: string): Promise<ApiResponse<{ deleted: true }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_QR_CODE(code), {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** The QR image for a wa.me link, as an object URL (revoke it when done). */
  async fetchQrImageObjectUrl(
    link: string,
    format: 'png' | 'svg' = 'png',
    size = 512,
  ): Promise<string> {
    const res = await api.get(API.SUPER_ADMIN.WA_QR_IMAGE, {
      params: { link, format, size },
      responseType: 'blob',
    });
    return URL.createObjectURL(res.data as Blob);
  },

  // ── Welcome message sequences (click-to-WhatsApp ads) ──

  async listWelcomeSequences(channelId?: string): Promise<ApiResponse<WaWelcomeSequence[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_WELCOME_SEQUENCES, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async createWelcomeSequence(
    input: WaWelcomeSequenceInput,
    channelId?: string,
  ): Promise<ApiResponse<WaWelcomeSequence>> {
    const res = await api.post(API.SUPER_ADMIN.WA_WELCOME_SEQUENCES, input, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async updateWelcomeSequence(
    id: string,
    input: WaWelcomeSequenceInput,
    channelId?: string,
  ): Promise<ApiResponse<WaWelcomeSequence>> {
    const res = await api.put(API.SUPER_ADMIN.WA_WELCOME_SEQUENCE(id), input, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async deleteWelcomeSequence(
    id: string,
    channelId?: string,
  ): Promise<ApiResponse<{ deleted: true }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_WELCOME_SEQUENCE(id), {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  // ── Template groups ──

  async listTemplateGroups(): Promise<
    ApiResponse<{ groups: WaTemplateGroup[]; insightsEnabled: boolean | null }>
  > {
    const res = await api.get(API.SUPER_ADMIN.WA_TEMPLATE_GROUPS);
    return res.data;
  },

  async createTemplateGroup(input: {
    name: string;
    description?: string | null;
    templateIds: string[];
  }): Promise<ApiResponse<WaTemplateGroup>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATE_GROUPS, input);
    return res.data;
  },

  async updateTemplateGroup(
    id: string,
    patch: {
      name?: string;
      description?: string | null;
      addTemplateIds?: string[];
      removeTemplateIds?: string[];
    },
  ): Promise<ApiResponse<WaTemplateGroup>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_TEMPLATE_GROUP(id), patch);
    return res.data;
  },

  async deleteTemplateGroup(id: string): Promise<ApiResponse<{ deleted: true }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_TEMPLATE_GROUP(id));
    return res.data;
  },

  async getTemplateGroupAnalytics(
    groupIds: string[],
    days = 30,
  ): Promise<ApiResponse<WaTemplateGroupAnalytics>> {
    const res = await api.get(API.SUPER_ADMIN.WA_TEMPLATE_GROUP_ANALYTICS, {
      params: { groupIds: groupIds.join(','), days },
    });
    return res.data;
  },

  /** Switch template analytics on for the account (Meta cannot switch it off). */
  async enableTemplateInsights(): Promise<ApiResponse<{ insightsEnabled: true }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATE_GROUP_INSIGHTS);
    return res.data;
  },

  // ── Marketing Messages API ──

  async getMarketingMessagesStatus(
    channelId?: string,
  ): Promise<ApiResponse<WaMarketingMessagesStatus>> {
    const res = await api.get(API.SUPER_ADMIN.WA_MARKETING_MESSAGES, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async updateMarketingRouting(patch: {
    routeMarketing?: boolean;
    productPolicy?: WaMmProductPolicy;
    activitySharing?: boolean | null;
  }): Promise<
    ApiResponse<{
      routeMarketing: boolean;
      productPolicy: WaMmProductPolicy;
      activitySharing: boolean | null;
    }>
  > {
    const res = await api.put(API.SUPER_ADMIN.WA_MARKETING_ROUTING, patch);
    return res.data;
  },

  async setCloudApiMarketingDisabled(
    disabled: boolean,
    channelId?: string,
  ): Promise<ApiResponse<WaMarketingMessagesStatus>> {
    const res = await api.put(
      API.SUPER_ADMIN.WA_MARKETING_CLOUD_API,
      { disabled },
      { params: channelId ? { channelId } : {} },
    );
    return res.data;
  },

  async setAccountCreativeFeatures(
    creativeFeatures: WaCreativeFeatures,
    channelId?: string,
  ): Promise<ApiResponse<WaMarketingMessagesStatus>> {
    const res = await api.put(
      API.SUPER_ADMIN.WA_MARKETING_CREATIVE,
      { creativeFeatures },
      { params: channelId ? { channelId } : {} },
    );
    return res.data;
  },

  async getMaxPriceAgreement(channelId?: string): Promise<ApiResponse<WaMaxPriceAgreement>> {
    const res = await api.get(API.SUPER_ADMIN.WA_MAX_PRICE_AGREEMENT, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async requestMaxPriceAgreement(
    input: { signerName: string; signerEmail: string },
    channelId?: string,
  ): Promise<ApiResponse<WaMaxPriceAgreement>> {
    const res = await api.post(API.SUPER_ADMIN.WA_MAX_PRICE_AGREEMENT, input, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async getReachEstimate(
    countries: string[],
    interval: 'L1D' | 'L7D' | 'L14D' | 'L28D',
    channelId?: string,
  ): Promise<ApiResponse<WaReachEstimate>> {
    const res = await api.get(API.SUPER_ADMIN.WA_REACH_ESTIMATE, {
      params: { countries: countries.join(','), interval, ...(channelId ? { channelId } : {}) },
    });
    return res.data;
  },

  async getMarketingMessagesMetrics(days = 30): Promise<ApiResponse<WaMarketingMessagesMetrics>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_MARKETING_MESSAGES, {
      params: { days },
    });
    return res.data;
  },

  async getTemplateOptimization(id: string): Promise<ApiResponse<WaTemplateOptimization>> {
    const res = await api.get(API.SUPER_ADMIN.WA_TEMPLATE_OPTIMIZATION(id));
    return res.data;
  },

  async updateTemplateOptimization(
    id: string,
    patch: {
      creativeFeatures?: WaCreativeFeatures;
      maxPrice?: { bidAmountMinor: number; countryMultipliers?: Record<string, number> } | null;
      ttlSeconds?: number;
    },
  ): Promise<ApiResponse<WaTemplateOptimization>> {
    const res = await api.put(API.SUPER_ADMIN.WA_TEMPLATE_OPTIMIZATION(id), patch);
    return res.data;
  },

  // ── Conversions API ──

  async getConversionsApi(): Promise<ApiResponse<WaCapiStatus>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONVERSIONS_API);
    return res.data;
  },

  async connectConversionsDataset(channelId?: string): Promise<ApiResponse<WaCapiStatus>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONVERSIONS_API_DATASET, undefined, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async updateConversionsApi(patch: {
    enabled?: boolean;
    pageId?: string | null;
    defaultEvent?: WaCapiEvent;
    currency?: string;
  }): Promise<ApiResponse<WaCapiStatus>> {
    const res = await api.put(API.SUPER_ADMIN.WA_CONVERSIONS_API, patch);
    return res.data;
  },

  async resendConversion(id: string): Promise<ApiResponse<WaConversion>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONVERSION_RESEND(id));
    return res.data;
  },

  // ── Flows encryption keys ──

  async getFlowKeys(channelId?: string): Promise<ApiResponse<WaFlowKeyState>> {
    const res = await api.get(API.SUPER_ADMIN.WA_FLOW_KEYS, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async checkFlowKeys(channelId?: string): Promise<ApiResponse<WaFlowKeyState>> {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_KEYS_CHECK, undefined, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async rotateFlowKey(channelId?: string): Promise<ApiResponse<WaFlowKeyState>> {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_KEYS_ROTATE, undefined, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async reuploadFlowKey(channelId?: string): Promise<ApiResponse<WaFlowKeyState>> {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_KEYS_UPLOAD, undefined, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  async retireFlowKey(id: string, channelId?: string): Promise<ApiResponse<WaFlowKeyState>> {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_KEY_RETIRE(id), undefined, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  /** Fetch inbound media (proxied + auth) as an object URL for display/download. */
  /**
   * @param variant 'thumb' asks for the small WebP derivative the archival
   * worker wrote. The gallery fires one of these PER TILE the moment it opens,
   * so at full size a grid of twenty photos was twenty multi-megabyte downloads
   * at once. The server falls back to the original when no derivative exists.
   */
  async fetchMediaObjectUrl(mediaId: string, variant?: 'thumb'): Promise<string> {
    const res = await api.get(API.SUPER_ADMIN.WA_MEDIA(mediaId), {
      responseType: 'blob',
      params: variant ? { variant } : undefined,
    });
    return URL.createObjectURL(res.data as Blob);
  },

  /**
   * Stage a file at Meta and get its media id back, without sending it.
   *
   * A media-header template could otherwise only be sent from a public URL the
   * operator hosted themselves, which Meta re-downloads on every single send.
   * Multipart, so the axios JSON default Content-Type must be overridden.
   *
   * `conversationId` matters on a WABA with more than one number: Meta scopes a
   * media id to the phone number that uploaded it, and a reply goes out from the
   * thread's own number — so staging under the default number made Meta reject
   * the send outright. Omitted for a brand-new conversation, which does start
   * from the default number.
   */
  /**
   * @param target Where the media will be SENT from. A media id is scoped to the
   * uploading phone-number id, so this has to match the number the send resolves:
   * the conversation for a reply, or the recipient's phone for a new thread.
   */
  async uploadMedia(
    file: File,
    target?: string | { conversationId?: string; phone?: string; channelId?: string },
  ): Promise<string> {
    const conversationId = typeof target === 'string' ? target : target?.conversationId;
    const phone = typeof target === 'string' ? undefined : target?.phone;
    const channelId = typeof target === 'string' ? undefined : target?.channelId;
    assertWaMediaSize(file);
    const res =
      file.size > MAX_UPLOAD_BYTES
        ? await api.post(
            API.SUPER_ADMIN.WA_MEDIA_UPLOAD,
            {
              r2Key: await stageDirectUpload(file),
              mime: file.type || 'application/octet-stream',
              filename: file.name,
              ...(conversationId ? { conversationId } : {}),
              ...(!conversationId && phone ? { phone } : {}),
              ...(!conversationId && !phone && channelId ? { channelId } : {}),
            },
            { timeout: UPLOAD_TIMEOUT_MS },
          )
        : await api.post(
            API.SUPER_ADMIN.WA_MEDIA_UPLOAD,
            toMediaForm(file, conversationId, phone, channelId),
            {
              headers: { 'Content-Type': 'multipart/form-data' },
              timeout: UPLOAD_TIMEOUT_MS,
            },
          );
    return (res.data as ApiResponse<{ mediaId: string }>).data?.mediaId ?? '';
  },

  // ── Templates ──
  async listTemplates(
    filters: {
      status?: string;
      category?: string;
      q?: string;
      /** One of the Templates page's two lists; every template when left out */
      kind?: WaTemplateKind;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<ApiResponse<WaTemplatesPage>> {
    const res = await api.get(API.SUPER_ADMIN.WA_TEMPLATES, { params: filters });
    return res.data;
  },

  async getTemplate(id: string): Promise<ApiResponse<WaTemplate>> {
    const res = await api.get(API.SUPER_ADMIN.WA_TEMPLATE(id));
    return res.data;
  },

  /**
   * Edit and resubmit an existing template.
   *
   * Name and language are immutable at Meta, so only category and components can
   * change. Meta re-reviews every edit, so the template returns to PENDING.
   */
  async editTemplate(
    id: string,
    body: {
      category?: string;
      components: unknown[];
      variableSample?: unknown;
      /** Meta requires 'NAMED' for a body that uses {{word}} rather than {{1}}. */
      parameterFormat?: 'POSITIONAL' | 'NAMED';
      /** Delivery deadline: auth templates 60-600s, utility 30-900s. */
      messageSendTtlSeconds?: number;
    },
  ): Promise<ApiResponse<WaTemplate>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_TEMPLATE(id), body);
    return res.data;
  },

  async deleteTemplate(id: string): Promise<ApiResponse<{ deleted: boolean }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_TEMPLATE(id));
    return res.data;
  },

  async createTemplate(body: {
    name: string;
    language: string;
    category: string;
    components: unknown[];
    variableSample?: unknown;
    /** Meta requires 'NAMED' for a body that uses {{word}} rather than {{1}}. */
    parameterFormat?: 'POSITIONAL' | 'NAMED';
    /**
     * Delivery deadline: authentication 30 s–15 min, utility 30 s–12 h,
     * marketing 12 h–30 days (honoured through the Marketing Messages API).
     */
    messageSendTtlSeconds?: number;
    /** Marketing: Meta's automatic creative improvements, each opted in or out */
    creativeFeatures?: WaCreativeFeatures;
  }): Promise<ApiResponse<WaTemplate>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATES, body);
    return res.data;
  },

  /**
   * Save a half-finished template locally (status LOCAL) without submitting it.
   *
   * Meta is not called at all, so nothing is claimed and nothing is reviewed.
   * Closing the builder used to discard everything — including the uploaded
   * header sample, whose handle cannot be recovered without the original file.
   */
  async saveTemplateDraft(body: {
    name: string;
    language: string;
    category: string;
    components: unknown[];
    variableSample?: unknown;
  }): Promise<ApiResponse<WaTemplate>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATE_DRAFT, body);
    return res.data;
  },

  /** Submit a saved draft to Meta for review (the draft's own create call). */
  async submitTemplateDraft(id: string): Promise<ApiResponse<WaTemplate>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATE_SUBMIT(id));
    return res.data;
  },

  /** Browse Meta's pre-approved template library. */
  async listLibraryTemplates(
    params: { search?: string; language?: string; category?: string; limit?: number } = {},
    // unavailable: Meta does not expose the library edge to this WABA. Reported
    // rather than thrown, so the dialog can say so without a 502 in the console.
  ): Promise<ApiResponse<{ items: WaLibraryTemplate[]; unavailable?: boolean }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_TEMPLATE_LIBRARY, { params });
    return res.data;
  },

  /**
   * Create a template from a library entry. Meta supplies the content and
   * approves it instantly; only the name, language and button inputs are ours.
   */
  async createTemplateFromLibrary(body: {
    name: string;
    language: string;
    category: string;
    libraryTemplateName: string;
    buttonInputs?: unknown[];
  }): Promise<ApiResponse<WaTemplate>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATE_LIBRARY, body);
    return res.data;
  },

  async syncTemplates(): Promise<ApiResponse<{ synced: number; missing: number }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATE_SYNC);
    return res.data;
  },

  /**
   * Re-read ONE template's status/quality/rejection reason from Meta.
   *
   * `syncTemplates` walks the entire WABA; after submitting a template the only
   * question is whether that row was approved yet, and the whole-catalogue pull
   * is both slow and able to fail on an unrelated page.
   */
  async refreshTemplate(id: string): Promise<ApiResponse<WaTemplate>> {
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATE_REFRESH(id));
    return res.data;
  },

  /**
   * Upload a sample HEADER media file (image / video / document) to Meta and
   * get back the resumable-upload `handle` that a media-header template
   * component references via `example.header_handle`. Multipart upload, so the
   * axios JSON default Content-Type must be overridden (same pattern as
   * `sendMedia`). The backend (POST /templates/media-handle) returns
   * `{ handle }`; surfaces Meta's "App ID not configured" etc. on failure.
   */
  async uploadHeaderSample(file: File): Promise<string> {
    assertUploadSize(file);
    const form = new FormData();
    form.append('file', file);
    const res = await api.post(API.SUPER_ADMIN.WA_TEMPLATE_MEDIA_HANDLE, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: UPLOAD_TIMEOUT_MS,
    });
    return (res.data as ApiResponse<{ handle: string }>).data?.handle ?? '';
  },

  async getTemplateAnalytics(id: string, days?: number): Promise<ApiResponse<WaTemplateAnalytics>> {
    const res = await api.get(API.SUPER_ADMIN.WA_TEMPLATE_ANALYTICS(id), {
      params: days ? { days } : undefined,
    });
    return res.data;
  },

  // ── Template-based sends ──
  /**
   * @param body.channelId Which connected number to open the thread FROM.
   *   Omitted, the default is used. Narrower than it looks: a contact who
   *   already has a thread keeps it whatever number it is on, because Meta
   *   cannot move history between numbers.
   */
  async startConversation(
    body: { phone: string; channelId?: string } & TemplateSendPayload,
  ): Promise<ApiResponse<{ conversationId: string; message: WaMessage }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_START_CONVERSATION, body);
    return res.data;
  },

  async sendTemplate(
    conversationId: string,
    body: TemplateSendPayload,
  ): Promise<ApiResponse<WaMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_SEND_TEMPLATE(conversationId), body);
    return res.data;
  },

  // ── Contacts ──
  async listContacts(
    filters: {
      optInStatus?: string;
      tag?: string;
      /** OR across several tags — what a saved segment carries. */
      tags?: string[];
      /**
       * Apply a saved set by ID. Sent as an id rather than as flattened tags so
       * the backend resolves its rules with the campaign's own predicate — the
       * flattened form silently dropped attribute/recency/engagement rules and
       * showed a wider audience than a campaign on the same set would reach.
       */
      segmentId?: string;
      blocked?: boolean;
      onPlatform?: boolean;
      role?: string;
      /** On / off the global do-not-contact list. Omit for "either". */
      suppressed?: boolean;
      q?: string;
      page?: number;
      limit?: number;
      /** Newest first (the default), or highest lead score first */
      sort?: 'recent' | 'score';
    } = {},
  ): Promise<ApiResponse<WaContactsPage>> {
    const { tags, ...rest } = filters;
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACTS, {
      // Comma-joined rather than repeated keys: the backend accepts both, and
      // one flat value keeps the react-query key and the shareable URL readable.
      params: { ...rest, ...(tags?.length ? { tags: tags.join(',') } : {}) },
    });
    return res.data;
  },

  /**
   * Contacts that look like the same person (matched on their last nine digits).
   *
   * Phone is the sole identity, so normalisation differences alone produce two
   * rows for one human — with two conversation threads and two consent states,
   * of which an opt-out may only have reached one.
   */
  async listDuplicateContacts(limit?: number): Promise<ApiResponse<WaDuplicateGroup[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_DUPLICATES, {
      params: limit ? { limit } : undefined,
    });
    return res.data;
  },

  /**
   * Fold `mergeId` into `survivorId`. The survivor keeps every conversation,
   * message, campaign row and consent event; the other becomes a tombstone.
   * Consent is TIGHTENED — an opt-out on either row wins.
   */
  async mergeContacts(survivorId: string, mergeId: string): Promise<ApiResponse<WaMergeResult>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONTACT_MERGE(survivorId), { mergeId });
    return res.data;
  },

  /**
   * One contact with its full consent record. The list payload carries the same
   * fields, but the detail drawer refetches so a drawer opened from a stale page
   * shows the current opt-in state and evidence rather than the cached row.
   */
  async getContact(id: string): Promise<ApiResponse<WaContact>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT(id));
    return res.data;
  },

  /**
   * One contact's consent history, newest first.
   *
   * The consent COLUMNS are a mutable projection — a re-opt-in nulls the
   * opt-out date — so they say what the status is now and nothing about how it
   * got there.
   */
  async listConsentEvents(
    id: string,
    params?: { page?: number; limit?: number },
  ): Promise<PaginatedResponse<WaConsentEvent>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_CONSENT_EVENTS(id), { params });
    return res.data;
  },

  /**
   * Every tag in use, with counts — the shared vocabulary.
   *
   * Tags are free text and the filter matches exactly, so "VIP" and "vip" are
   * two different tags: a segment built on one silently excludes everyone
   * carrying the other.
   */
  async listContactTags(): Promise<ApiResponse<Array<{ tag: string; count: number }>>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_TAGS);
    return res.data;
  },

  /**
   * Campaigns this contact has been a recipient of, most recent first.
   *
   * The panel showed who they are and what the thread says, and nothing about
   * what has been SENT to them — so before writing "just following up on our
   * offer" an agent had no way to know whether three campaigns had already said
   * exactly that this month, or whether the last one bounced.
   */
  async listContactCampaigns(
    id: string,
    params?: { limit?: number },
  ): Promise<
    ApiResponse<{
      items: Array<{
        id: string;
        campaignId: string;
        status: string;
        sentAt: string | null;
        repliedAt: string | null;
        clickedAt: string | null;
        errorCode: string | null;
        campaign: { id: string; name: string; status: string } | null;
      }>;
      total: number;
    }>
  > {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_CAMPAIGNS(id), { params });
    return res.data;
  },

  /** This contact's recorded conversions, and what they are worth in total. */
  async listContactConversions(
    id: string,
    params?: { limit?: number },
  ): Promise<
    ApiResponse<{
      /** Each with its Conversions API status, so an ad's conversion can be checked here */
      items: Array<WaConversion & { campaign: { id: string; name: string } | null }>;
      total: number;
      totalValuePaise: number;
    }>
  > {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_CONVERSIONS(id), { params });
    return res.data;
  },

  /** The currency conversion values are recorded, shown and reported to Meta in. */
  async getConversionCurrency(): Promise<ApiResponse<{ currency: string }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONVERSION_CURRENCY);
    return res.data;
  },

  /**
   * Catalogue orders this contact has placed.
   *
   * An ORDER message is rendered once in its own bubble and never looked at
   * again, so "has this customer bought from us before?" had no answer on the
   * screen where an agent decides how much time they are worth.
   */
  async listContactOrders(
    id: string,
    params?: { limit?: number },
  ): Promise<
    ApiResponse<{
      items: Array<{
        id: string;
        conversationId: string;
        createdAt: string;
        totalQuantity: number;
        totalPrice: number;
        currency: string;
        note: string | null;
        productCount: number;
      }>;
      total: number;
      summedValue: number;
      /** Whether `summedValue` covers every order or only the page returned. */
      summedAll: boolean;
      currency: string;
    }>
  > {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_ORDERS(id), { params });
    return res.data;
  },

  async updateContact(
    id: string,
    body: {
      name?: string | null;
      tags?: string[];
      isBlocked?: boolean;
      optInStatus?: string;
      /**
       * SPARSE patch — a key with `null` deletes it, keys absent are untouched.
       *
       * Never send the whole map: it would erase the `ctwa*` keys the inbound
       * worker writes, which the editor does not show and the operator cannot
       * know to preserve.
       */
      attributes?: Record<string, string | null>;
    },
  ): Promise<ApiResponse<WaContact>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_CONTACT(id), body);
    return res.data;
  },

  /**
   * Submit a contact file. Returns the import JOB, not the outcome.
   *
   * The import used to run inside this request, and at the advertised 5000 rows
   * it could not finish inside the server's 30s budget — the operator got a
   * timeout while rows kept being written behind it. Poll `getImportJob` for
   * progress; a deployment without Redis answers COMPLETED straight away.
   */
  async importContacts(body: {
    optIn?: boolean;
    /** Replace existing tags instead of merging into them (default: merge). */
    replaceTags?: boolean;
    contacts: Array<{
      phone: string;
      name?: string;
      tags?: string[];
      /** Unmapped file columns, personalisable as `{{attr.<key>}}`. */
      attributes?: Record<string, string>;
    }>;
  }): Promise<ApiResponse<WaImportJob>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONTACT_IMPORT, body);
    return res.data;
  },

  /** Platform User accounts reachable on WhatsApp (whatsappNumber ?? mobileNumber). */
  async listPlatformUsers(
    filters: { q?: string; role?: string; page?: number; limit?: number } = {},
  ): Promise<ApiResponse<WaPlatformUsersPage>> {
    const res = await api.get(API.SUPER_ADMIN.WA_PLATFORM_USERS, { params: filters });
    return res.data;
  },

  async getImportJob(jobId: string): Promise<ApiResponse<WaImportJob>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_IMPORT_JOB(jobId));
    return res.data;
  },

  // ── WhatsApp Flows ──

  async listFlows() {
    const res = await api.get(API.SUPER_ADMIN.WA_FLOWS);
    return res.data as ApiResponse<WaFlow[]>;
  },

  async syncFlows() {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOWS_SYNC);
    return res.data as ApiResponse<{ synced: number }>;
  },

  async createFlow(body: { name: string; categories: string[]; endpointUri?: string }) {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOWS, body);
    return res.data as ApiResponse<WaFlow>;
  },

  /** The ready-made forms, and the endpoint Meta calls for them. */
  async listFlowDataSources() {
    const res = await api.get(API.SUPER_ADMIN.WA_FLOW_DATA_SOURCES);
    return res.data as ApiResponse<WaFlowDataSources>;
  },

  /** Create a ready-made form on Meta: a draft with its design uploaded. */
  async createFlowFromSource(body: { source: string; name?: string }) {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_FROM_SOURCE, body);
    return res.data as ApiResponse<WaFlow>;
  },

  /** Upload a ready-made form's design to its draft again. */
  async uploadFlowSourceDesign(id: string) {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_SOURCE_DESIGN(id));
    return res.data as ApiResponse<WaFlow>;
  },

  async updateFlowJson(id: string, flowJson: unknown) {
    const res = await api.put(API.SUPER_ADMIN.WA_FLOW_JSON(id), { flowJson });
    return res.data as ApiResponse<WaFlow>;
  },

  async publishFlow(id: string) {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_PUBLISH(id));
    return res.data as ApiResponse<WaFlow>;
  },

  async deprecateFlow(id: string) {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_DEPRECATE(id));
    return res.data as ApiResponse<WaFlow>;
  },

  async deleteFlow(id: string) {
    const res = await api.delete(API.SUPER_ADMIN.WA_FLOW(id));
    return res.data as ApiResponse<{ deleted: boolean }>;
  },

  /** A flow's name, categories or data endpoint (Meta refuses what it won't allow) */
  async updateFlow(
    id: string,
    patch: { name?: string; categories?: string[]; endpointUri?: string },
  ) {
    const res = await api.patch(API.SUPER_ADMIN.WA_FLOW(id), patch);
    return res.data as ApiResponse<WaFlow>;
  },

  /** A copy as a new draft: Meta copies the design */
  async cloneFlow(id: string, name: string) {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_CLONE(id), { name });
    return res.data as ApiResponse<WaFlow>;
  },

  /** The design for the editor: a draft's as Meta holds it now */
  async getFlowDesign(id: string) {
    const res = await api.get(API.SUPER_ADMIN.WA_FLOW_DESIGN(id));
    return res.data as ApiResponse<WaFlowDesign>;
  },

  /** Sends, completion, the daily trend and Meta's health over 7, 30 or 90 days */
  async getFlowAnalytics(id: string, days: number) {
    const res = await api.get(API.SUPER_ADMIN.WA_FLOW_ANALYTICS(id), { params: { days } });
    return res.data as ApiResponse<WaFlowAnalytics>;
  },

  /**
   * Keep a file for an automatic reply (a welcome photo, a saved reply's PDF, a
   * bot step's video), under the path of the editor using it. Large files go
   * straight to storage first, as an attachment does.
   */
  async uploadAutoMedia(
    area: WaAutoMediaArea,
    file: File,
    onProgress?: (pct: number) => void,
  ): Promise<WaStoredFile & { kind: WaReplyMediaKind }> {
    assertWaMediaSize(file);
    const url = API.SUPER_ADMIN.WA_AUTO_MEDIA_UPLOAD(area);
    const res =
      file.size > MAX_UPLOAD_BYTES
        ? await api.post(
            url,
            {
              r2Key: await stageDirectUpload(file, onProgress),
              mime: file.type || 'application/octet-stream',
              filename: file.name,
            },
            { timeout: UPLOAD_TIMEOUT_MS },
          )
        : await api.post(url, toMediaForm(file), {
            headers: { 'Content-Type': 'multipart/form-data' },
            timeout: UPLOAD_TIMEOUT_MS,
            onUploadProgress: onProgress
              ? (e) => {
                  if (e.total) onProgress(Math.round((e.loaded / e.total) * 100));
                }
              : undefined,
          });
    return (res.data as ApiResponse<WaStoredFile & { kind: WaReplyMediaKind }>).data!;
  },

  /** The saved replies, for a conversation's composer (whoever reads the inbox) */
  async listConversationSavedReplies(conversationId: string) {
    const res = await api.get(API.SUPER_ADMIN.WA_CONV_SAVED_REPLIES(conversationId));
    return res.data as ApiResponse<WaCannedReply[]>;
  },

  /** Send a saved reply as it is (a photo, buttons, a location: more than text) */
  async sendSavedReply(conversationId: string, replyId: string, contextWamid?: string) {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_SAVED_REPLY_SEND(conversationId, replyId), {
      ...(contextWamid ? { contextWamid } : {}),
    });
    return res.data as ApiResponse<WaMessage>;
  },

  /** The active FAQs, for a conversation's composer */
  async listConversationFaqs(conversationId: string) {
    const res = await api.get(API.SUPER_ADMIN.WA_CONV_FAQS(conversationId));
    return res.data as ApiResponse<WaFaq[]>;
  },

  /** Send the FAQ menu into a chat by hand */
  async sendFaqMenu(conversationId: string, contextWamid?: string) {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_FAQ_MENU(conversationId), {
      ...(contextWamid ? { contextWamid } : {}),
    });
    return res.data as ApiResponse<WaMessage>;
  },

  /** Send one FAQ's answer into a chat by hand */
  async sendFaqAnswer(conversationId: string, faqId: string, contextWamid?: string) {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_FAQ_SEND(conversationId, faqId), {
      ...(contextWamid ? { contextWamid } : {}),
    });
    return res.data as ApiResponse<WaMessage>;
  },

  async previewFlow(id: string) {
    const res = await api.get(API.SUPER_ADMIN.WA_FLOW_PREVIEW(id));
    return res.data as ApiResponse<{ previewUrl: string | null; expiresAt: string | null }>;
  },

  /** Flow submissions, newest first, each with its answers already in words. */
  async listFlowSubmissions(filters: WaFlowSubmissionFilters = {}) {
    const res = await api.get(API.SUPER_ADMIN.WA_FLOW_RESPONSES, {
      params: {
        page: filters.page ?? 1,
        limit: filters.limit ?? 20,
        ...(filters.flow ? { flow: filters.flow } : {}),
        ...(filters.from ? { from: filters.from } : {}),
        ...(filters.to ? { to: filters.to } : {}),
      },
    });
    return res.data as ApiResponse<{
      items: WaFlowSubmission[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>;
  },

  // Outbound webhooks: Hire Adda's webhooks v2 carries the WhatsApp events
  // (staff-only); staff manage their URLs in Settings → Webhooks & API.

  // ── Inbound webhook (Meta → us): health + raw-event inspection ──

  /**
   * `checkSubscription` costs a Graph round trip, so the polling panel asks for
   * it only when the operator explicitly presses Re-check.
   */
  async getInboundWebhookHealth(checkSubscription = false) {
    const res = await api.get(API.SUPER_ADMIN.WA_WEBHOOK_HEALTH, {
      params: checkSubscription ? { checkSubscription: 'true' } : {},
    });
    return res.data as ApiResponse<WaInboundWebhookHealth>;
  },

  /**
   * Meta's policy warnings, restriction notices and template re-categorisations
   * from the last 30 days (audit-trail rows, read on the WhatsApp permission).
   */
  async getAccountAlerts() {
    const res = await api.get(API.SUPER_ADMIN.WA_ACCOUNT_ALERTS);
    return res.data as ApiResponse<{ items: WaAccountAlert[] }>;
  },

  async listInboundWebhookEvents(
    filters: {
      eventType?: string;
      /** 'processed' | 'unprocessed' | 'deferred' */
      state?: string;
      from?: string;
      to?: string;
      page?: number;
      limit?: number;
    } = {},
  ) {
    const res = await api.get(API.SUPER_ADMIN.WA_WEBHOOK_EVENTS, { params: filters });
    return res.data as ApiResponse<{
      items: WaInboundWebhookEvent[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>;
  },

  async getInboundWebhookEvent(id: string) {
    const res = await api.get(API.SUPER_ADMIN.WA_WEBHOOK_EVENT(id));
    return res.data as ApiResponse<WaInboundWebhookEvent>;
  },

  /**
   * Replay one stuck event through the inbound worker. `requeued: false` means a
   * job for it was already waiting or running, so nothing new was scheduled.
   */
  async reprocessInboundWebhookEvent(id: string) {
    const res = await api.post(API.SUPER_ADMIN.WA_WEBHOOK_EVENT_REPROCESS(id));
    return res.data as ApiResponse<WaInboundWebhookEvent & { requeued: boolean }>;
  },

  // ── Campaigns ──
  async listCampaigns(
    filters: {
      status?: string;
      /** Name search (case-insensitive substring), matched server-side. */
      q?: string;
      page?: number;
      limit?: number;
      archived?: boolean;
    } = {},
  ): Promise<ApiResponse<WaCampaignsPage>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGNS, { params: filters });
    return res.data;
  },

  async getCampaign(id: string): Promise<ApiResponse<WaCampaign>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN(id));
    return res.data;
  },

  async createCampaign(body: {
    name: string;
    description?: string;
    templateId: string;
    audienceType: string;
    audienceFilter?: WaSegmentFilter;
    variableMapping?: string[];
    /** Header media/text + URL-button value; required by some templates. */
    templateParams?: WaCampaignTemplateParams;
    scheduledAt?: string;
    /** Hold sends (and drip steps) outside the configured business hours. */
    respectBusinessHours?: boolean;
    holdoutPercent?: number | null;
    sendTimeOptimization?: boolean;
    throttlePerSec?: number;
    type?: 'BROADCAST' | 'SEQUENCE';
    steps?: WaSequenceStep[];
    isAbTest?: boolean;
    variants?: Array<{ label: string; templateId: string; weight?: number }>;
    /** Launch to this % of the audience, holding the rest back for the winner. */
    abTestSamplePct?: number | null;
    abTestMetric?: WaAbMetric | null;
    recurrenceDays?: number;
    segmentId?: string;
  }): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGNS, body);
    return res.data;
  },

  async previewCampaign(id: string): Promise<ApiResponse<WaAudiencePreview>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_PREVIEW(id));
    return res.data;
  },

  /**
   * The same size + cost preview for an audience that has not been saved yet,
   * so the builder can show it while the filters are still being chosen instead
   * of only after the draft exists (which the edit modal then cannot change).
   *
   * POST because the body carries the whole audience filter, uploaded phone list
   * included. It writes nothing.
   */
  async previewAudienceDraft(body: {
    templateId: string;
    audienceType: 'segment' | 'upload' | 'manual';
    audienceFilter?: unknown;
    segmentId?: string;
    variableMapping?: string[];
  }): Promise<ApiResponse<WaAudiencePreview>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_PREVIEW_AUDIENCE, body);
    return res.data;
  },

  /** Keyset-paged: pass the previous response's `nextCursor` to advance. */
  async getRecipients(
    id: string,
    params: { cursor?: string; limit?: number; status?: string; clicked?: boolean } = {},
  ): Promise<ApiResponse<WaRecipientsPage>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_RECIPIENTS(id), { params });
    return res.data;
  },

  /**
   * `overrideHealth`: the admin confirmed launching although the number's
   * quality rating is RED (the API refuses that with WA_QUALITY_RED otherwise).
   */
  async launchCampaign(
    id: string,
    opts: { overrideHealth?: boolean } = {},
  ): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(
      API.SUPER_ADMIN.WA_CAMPAIGN_LAUNCH(id),
      opts.overrideHealth ? { overrideHealth: true } : undefined,
    );
    return res.data;
  },
  async pauseCampaign(id: string): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_PAUSE(id));
    return res.data;
  },
  async resumeCampaign(id: string): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_RESUME(id));
    return res.data;
  },
  async cancelCampaign(id: string): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_CANCEL(id));
    return res.data;
  },
  async retryFailedCampaign(id: string): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_RETRY(id));
    return res.data;
  },
  /** Flag the chats of those it could not reach for good, to follow up */
  async followUpCampaignFailures(id: string): Promise<ApiResponse<{ flagged: number }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_FOLLOW_UP_FAILED(id));
    return res.data;
  },

  // ── Edit / reschedule / re-use ──
  async updateCampaign(
    id: string,
    patch: {
      name?: string;
      description?: string | null;
      templateId?: string;
      audienceType?: string;
      audienceFilter?: WaSegmentFilter;
      variableMapping?: string[];
      /**
       * The campaign-wide send parameters. The API has always accepted these on
       * a PATCH; this signature omitted them, so the editor could not repair a
       * campaign whose header media, coupon code or offer expiry was wrong — the
       * one thing its own launch error tells the operator to go and do.
       */
      templateParams?: WaCampaignTemplateParams;
      scheduledAt?: string | null;
      respectBusinessHours?: boolean;
      holdoutPercent?: number | null;
      sendTimeOptimization?: boolean;
      batchSize?: number;
      throttlePerSec?: number;
      recurrenceDays?: number | null;
      segmentId?: string;
      abTestSamplePct?: number | null;
      abTestMetric?: WaAbMetric | null;
    },
  ): Promise<ApiResponse<WaCampaign>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_CAMPAIGN(id), patch);
    return res.data;
  },
  async duplicateCampaign(id: string): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_DUPLICATE(id));
    return res.data;
  },
  /**
   * Remove a campaign: a DRAFT is deleted outright, anything that already sent is
   * archived out of the list instead so its numbers survive.
   */
  async deleteCampaign(id: string): Promise<ApiResponse<{ deleted: boolean; archived: boolean }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CAMPAIGN(id));
    return res.data;
  },
  /**
   * Send the campaign's real message to one number. `variantId` picks which A/B
   * template to preview — the base template is the one thing an A/B campaign
   * never sends to anybody.
   */
  async testSendCampaign(
    id: string,
    phone: string,
    opts: { variantId?: string; contactId?: string } = {},
  ): Promise<ApiResponse<unknown>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_TEST_SEND(id), { phone, ...opts });
    return res.data;
  },
  async saveCampaignAsTemplate(
    id: string,
    name?: string,
  ): Promise<ApiResponse<WaCampaignTemplate>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_SAVE_TEMPLATE(id), { name });
    return res.data;
  },
  async listCampaignTemplates(): Promise<ApiResponse<WaCampaignTemplate[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_TEMPLATES);
    return res.data;
  },
  async useCampaignTemplate(
    id: string,
    body: { name?: string; scheduledAt?: string } = {},
  ): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_TEMPLATE_USE(id), body);
    return res.data;
  },
  async deleteCampaignTemplate(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CAMPAIGN_TEMPLATE(id));
    return res.data;
  },

  // ── Analytics ──
  /** Omit `days` for the lifetime totals; pass it to scope every count + delta. */
  async getAnalytics(days?: number, channelId?: string): Promise<ApiResponse<WaAnalyticsOverview>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS, { params: { days, channelId } });
    return res.data;
  },

  /**
   * Omit `channelId` for every connected number. On a multi-number deployment
   * the blended figure answers no question an operator actually has — volume,
   * cost and delivery all belong to the number that produced them.
   */
  async getTimeSeries(
    days?: number,
    channelId?: string,
  ): Promise<ApiResponse<WaTimeSeriesPoint[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_TIMESERIES, {
      params: { days, channelId },
    });
    return res.data;
  },

  async getSlaMetrics(days?: number): Promise<ApiResponse<WaSlaMetrics>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_SLA, { params: { days } });
    return res.data;
  },

  async getAgentProductivity(days?: number): Promise<ApiResponse<WaAgentProductivity[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_AGENTS, { params: { days } });
    return res.data;
  },

  async getCostSummary(days?: number, channelId?: string): Promise<ApiResponse<WaCostSummary>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_COST, { params: { days, channelId } });
    return res.data;
  },

  async getOptOutTrend(days?: number): Promise<ApiResponse<WaOptOutPoint[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_OPTOUT, { params: { days } });
    return res.data;
  },

  /** Opt-out RATE (per 1,000 delivered) plus which campaigns caused them. */
  async getOptOutSummary(days?: number): Promise<ApiResponse<WaOptOutSummary>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_OPTOUT_SUMMARY, { params: { days } });
    return res.data;
  },

  /** Daily short-link clicks across every campaign. */
  async getClickSeries(days?: number): Promise<ApiResponse<WaClickPoint[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_CLICKS, { params: { days } });
    return res.data;
  },

  /** Click-to-WhatsApp acquisition grouped by the ad that produced it. */
  async getCtwaReport(days?: number): Promise<ApiResponse<WaCtwaReport>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_CTWA, { params: { days } });
    return res.data;
  },

  /** The whole dashboard as a downloadable file (CSV by default). */
  async exportAnalytics(days: number, format: 'csv' | 'json' = 'csv'): Promise<void> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_EXPORT, {
      params: { days, format },
      responseType: 'blob',
    });
    downloadBlob(res.data as Blob, `wa-analytics-${days}d.${format}`);
  },

  /** CTWA contacts with their ctwa_clid, for offline conversion upload to Meta. */
  async exportCtwaContacts(days: number): Promise<void> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_CTWA_EXPORT, {
      params: { days },
      responseType: 'blob',
    });
    downloadBlob(res.data as Blob, 'wa-ctwa-contacts.csv');
  },

  /** Omit `channelId` to sync the default number. */
  async syncChannelHealth(channelId?: string): Promise<ApiResponse<WaChannel>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CHANNEL_SYNC, undefined, {
      params: channelId ? { channelId } : {},
    });
    return res.data;
  },

  // ── Canned replies ──
  async listCannedReplies(): Promise<ApiResponse<WaCannedReply[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CANNED_REPLIES);
    return res.data;
  },
  async createCannedReply(body: {
    title: string;
    text?: string;
    /** The whole message when it is more than text */
    content?: WaReplyContent | null;
    shortcut?: string | null;
  }): Promise<ApiResponse<WaCannedReply>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CANNED_REPLIES, body);
    return res.data;
  },
  async updateCannedReply(
    id: string,
    body: {
      title: string;
      text?: string;
      content?: WaReplyContent | null;
      shortcut?: string | null;
    },
  ): Promise<ApiResponse<WaCannedReply>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_CANNED_REPLY(id), body);
    return res.data;
  },
  async deleteCannedReply(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CANNED_REPLY(id));
    return res.data;
  },

  // ── FAQ menu ──
  async listFaqs(): Promise<ApiResponse<WaFaq[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_FAQS);
    return res.data;
  },
  async createFaq(body: {
    question: string;
    answer?: string;
    /** The whole answer when it is more than text */
    answerContent?: WaReplyContent | null;
    isActive?: boolean;
  }): Promise<ApiResponse<WaFaq>> {
    const res = await api.post(API.SUPER_ADMIN.WA_FAQS, body);
    return res.data;
  },
  async updateFaq(
    id: string,
    body: {
      question?: string;
      answer?: string;
      answerContent?: WaReplyContent | null;
      isActive?: boolean;
      order?: number;
    },
  ): Promise<ApiResponse<WaFaq>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_FAQ(id), body);
    return res.data;
  },
  async deleteFaq(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_FAQ(id));
    return res.data;
  },
  async reorderFaqs(ids: string[]): Promise<ApiResponse<WaFaq[]>> {
    const res = await api.post(API.SUPER_ADMIN.WA_FAQ_REORDER, { ids });
    return res.data;
  },

  // ── Interactive send ──
  async sendInteractive(
    conversationId: string,
    body: WaInteractiveInput,
  ): Promise<ApiResponse<WaMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_SEND_INTERACTIVE(conversationId), body);
    return res.data;
  },

  // ── Media send (upload → Meta → conversation) ──
  /**
   * @param idempotencyKey Generated ONCE per file the operator picked and reused
   *   for every attempt at sending it. The backend requires it: without one, a
   *   send that outlived the client timeout was retried by hand and the customer
   *   received (and the account was billed for) the same attachment twice.
   * @param onProgress Percentage of the file's BYTES that have left the browser,
   *   0-100. Only the upload leg is measurable; the caller keeps the indicator up
   *   after 100 while the backend forwards the file on to Meta.
   */
  async sendMedia(
    conversationId: string,
    file: File,
    caption?: string,
    voice?: boolean,
    idempotencyKey?: string,
    onProgress?: (pct: number) => void,
    /** WAMID this attachment quotes, when the reply banner was up. */
    contextWamid?: string,
    /** Aborts the upload when the operator presses Cancel. */
    signal?: AbortSignal,
  ): Promise<ApiResponse<WaMessage>> {
    // Refuse a file WhatsApp itself will not carry. Anything under that but over
    // the proxy's body limit goes straight to storage instead of being refused.
    assertWaMediaSize(file);
    const headers: Record<string, string> = {};
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    const url = API.SUPER_ADMIN.WA_SEND_MEDIA(conversationId);

    if (file.size > MAX_UPLOAD_BYTES) {
      const r2Key = await stageDirectUpload(file, onProgress, signal);
      // The bytes are up; what follows is a small JSON call, so hold the bar at
      // 100 rather than letting it sit at 99 for the whole Meta hop.
      onProgress?.(100);
      const res = await api.post(
        url,
        {
          r2Key,
          mime: file.type || 'application/octet-stream',
          filename: file.name,
          caption,
          voice,
          contextWamid,
        },
        { headers, timeout: UPLOAD_TIMEOUT_MS, signal },
      );
      return res.data;
    }

    const form = toMediaForm(file);
    if (caption) form.append('caption', caption);
    if (voice) form.append('voice', 'true');
    if (contextWamid) form.append('contextWamid', contextWamid);
    // Must override the axios instance's default `Content-Type: application/json`
    // so the multipart boundary is set — otherwise multer can't parse the upload
    // and the backend 400s with "A file is required" (matches the avatar/logo/
    // resume upload pattern elsewhere in the app).
    const res = await api.post(url, form, {
      headers: { ...headers, 'Content-Type': 'multipart/form-data' },
      timeout: UPLOAD_TIMEOUT_MS,
      signal,
      onUploadProgress: onProgress
        ? (e) => {
            // `total` is absent when the size is not known up front; there is no
            // percentage to report in that case, so leave the last one standing.
            if (e.total) onProgress(Math.round((e.loaded / e.total) * 100));
          }
        : undefined,
    });
    return res.data;
  },

  // ── Exports (CSV download) ──
  async exportContacts(
    filters: {
      optInStatus?: string;
      q?: string;
      tag?: string;
      tags?: string[];
      /** Applied saved set — resolved server-side, exactly as the list does. */
      segmentId?: string;
      blocked?: boolean;
      onPlatform?: boolean;
      role?: string;
      suppressed?: boolean;
      ids?: string[];
    } = {},
  ): Promise<void> {
    const { ids, tags, ...rest } = filters;
    const params: Record<string, unknown> = { ...rest };
    if (tags && tags.length) params.tags = tags.join(',');
    // Selected-rows export: send ids as a comma list (backend splits on ',').
    if (ids && ids.length) params.ids = ids.join(',');
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACTS_EXPORT, {
      params,
      responseType: 'blob',
    });
    downloadBlob(res.data as Blob, 'wa-contacts.csv');
  },
  async exportRecipients(campaignId: string): Promise<void> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_RECIPIENTS_EXPORT(campaignId), {
      responseType: 'blob',
    });
    downloadBlob(res.data as Blob, 'campaign-recipients.csv');
  },

  // ── Settings ──
  async getSettings(): Promise<ApiResponse<WaSettings>> {
    const res = await api.get(API.SUPER_ADMIN.WA_SETTINGS);
    return res.data;
  },
  async updateSettings(patch: Partial<WaSettings>): Promise<ApiResponse<WaSettings>> {
    const res = await api.put(API.SUPER_ADMIN.WA_SETTINGS, patch);
    return res.data;
  },

  // ── Keyword rules ──
  async listKeywordRules(): Promise<ApiResponse<WaKeywordRule[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_KEYWORD_RULES);
    return res.data;
  },
  async createKeywordRule(input: {
    name: string;
    match: string;
    matchType: WaMatchType;
    replyText?: string | null;
    /** The whole reply when it is more than text (a photo, buttons, a location...) */
    replyContent?: WaReplyContent | null;
    replyTemplateId?: string | null;
    /** {{n}} values for replyTemplateId — omitted, the reply sent blank slots. */
    replyVariables?: string[] | null;
    /** 'handoff' routes the thread to a human instead of answering it. */
    action?: 'reply' | 'handoff';
    handoffAssignee?: string | null;
    handoffLabel?: string | null;
    handoffStatus?: 'OPEN' | 'PENDING' | null;
    isActive?: boolean;
    priority?: number;
  }): Promise<ApiResponse<WaKeywordRule>> {
    const res = await api.post(API.SUPER_ADMIN.WA_KEYWORD_RULES, input);
    return res.data;
  },
  async updateKeywordRule(
    id: string,
    patch: Partial<Omit<WaKeywordRule, 'id' | 'createdAt'>>,
  ): Promise<ApiResponse<WaKeywordRule>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_KEYWORD_RULE(id), patch);
    return res.data;
  },
  async deleteKeywordRule(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_KEYWORD_RULE(id));
    return res.data;
  },

  // ── Conversational bot flows ──
  async listBotFlows(): Promise<ApiResponse<WaBotFlow[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_BOT_FLOWS);
    return res.data;
  },
  async createBotFlow(input: {
    name: string;
    description?: string | null;
    isActive?: boolean;
    triggerType?: 'keyword' | 'manual';
    triggerKeywords?: string[];
    triggerMatchType?: WaMatchType;
    entryStepKey?: string | null;
    timeoutMinutes?: number;
    escapeKeywords?: string[];
    cancelMessage?: string | null;
  }): Promise<ApiResponse<WaBotFlow>> {
    const res = await api.post(API.SUPER_ADMIN.WA_BOT_FLOWS, input);
    return res.data;
  },
  async updateBotFlow(
    id: string,
    patch: Partial<Omit<WaBotFlow, 'id' | 'createdAt' | 'updatedAt' | 'steps'>>,
  ): Promise<ApiResponse<WaBotFlow>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_BOT_FLOW(id), patch);
    return res.data;
  },
  async deleteBotFlow(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_BOT_FLOW(id));
    return res.data;
  },
  async createBotStep(
    flowId: string,
    input: Partial<Omit<WaBotStep, 'id' | 'flowId' | 'createdAt' | 'updatedAt'>> & { key: string },
  ): Promise<ApiResponse<WaBotStep>> {
    const res = await api.post(API.SUPER_ADMIN.WA_BOT_FLOW_STEPS(flowId), input);
    return res.data;
  },
  // ── Choice lists a Flow reads from our endpoint ──
  async listFlowChoiceLists(): Promise<ApiResponse<WaFlowChoiceList[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_FLOW_LISTS);
    return res.data;
  },
  async createFlowChoiceList(body: {
    key: string;
    name: string;
    items: WaFlowChoiceList['items'];
  }): Promise<ApiResponse<WaFlowChoiceList>> {
    const res = await api.post(API.SUPER_ADMIN.WA_FLOW_LISTS, body);
    return res.data;
  },
  async updateFlowChoiceList(
    id: string,
    body: { name?: string; items?: WaFlowChoiceList['items'] },
  ): Promise<ApiResponse<WaFlowChoiceList>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_FLOW_LIST(id), body);
    return res.data;
  },
  async deleteFlowChoiceList(id: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_FLOW_LIST(id));
    return res.data;
  },

  // ── Bot flow versions (draft and live), drop-off, the test ──
  async listBotFlowVersions(flowId: string): Promise<ApiResponse<WaBotFlowVersions>> {
    const res = await api.get(API.SUPER_ADMIN.WA_BOT_FLOW_VERSIONS(flowId));
    return res.data;
  },
  async publishBotFlow(flowId: string, note?: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_BOT_FLOW_PUBLISH(flowId), { note: note || null });
    return res.data;
  },
  async makeBotFlowVersionLive(
    flowId: string,
    versionId: string,
  ): Promise<ApiResponse<{ id: string }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_BOT_FLOW_VERSION_LIVE(flowId, versionId));
    return res.data;
  },
  async restoreBotFlowVersion(
    flowId: string,
    versionId: string,
  ): Promise<ApiResponse<{ steps: number }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_BOT_FLOW_VERSION_RESTORE(flowId, versionId));
    return res.data;
  },
  async botFlowReport(flowId: string, days = 30): Promise<ApiResponse<WaBotStepReportRow[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_BOT_FLOW_REPORT(flowId), { params: { days } });
    return res.data;
  },
  async simulateBotFlow(
    flowId: string,
    body: {
      source?: 'draft' | 'live';
      state?: WaBotSimState | null;
      input?: { text?: string; option?: number; form?: Record<string, string> };
      contactId?: string;
      apiOutcome?: 'ok' | 'fail';
    },
  ): Promise<ApiResponse<{ messages: WaBotSimMessage[]; state: WaBotSimState }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_BOT_FLOW_SIMULATE(flowId), body);
    return res.data;
  },
  async updateBotStep(
    flowId: string,
    stepId: string,
    patch: Partial<Omit<WaBotStep, 'id' | 'flowId' | 'createdAt' | 'updatedAt'>>,
  ): Promise<ApiResponse<WaBotStep>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_BOT_FLOW_STEP(flowId, stepId), patch);
    return res.data;
  },
  async deleteBotStep(flowId: string, stepId: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_BOT_FLOW_STEP(flowId, stepId));
    return res.data;
  },

  // ── Failed media archives ──
  /** Inbound files whose durable archive gave up — the operator dead-letter list. */
  async listFailedMedia(limit = 50): Promise<ApiResponse<{ items: WaFailedMediaArchive[] }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_MEDIA_FAILED, { params: { limit } });
    return res.data;
  },
  /** Re-enqueue one. Only recovers the file inside Meta's ~30-day window. */
  async retryFailedMedia(messageId: string): Promise<ApiResponse<{ messageId: string }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_MEDIA_RETRY(messageId));
    return res.data;
  },

  // ── Conversation notes ──
  /**
   * @param opts.before / opts.beforeId Keyset position of the OLDEST note
   *   already shown. The server has supported this from the start and the
   *   client never sent it, so the panel showed the newest 200 and the rest of
   *   a long relationship's history was simply unreachable.
   * @param opts.scope `'contact'` widens to every thread with the same person.
   *   A contact can hold one per connected number, so a note written on the
   *   support number was invisible from the marketing number's thread.
   */
  async listNotes(
    conversationId: string,
    opts?: { limit?: number; before?: string; beforeId?: string; scope?: 'contact' },
  ): Promise<ApiResponse<WaNote[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_NOTES(conversationId), {
      params: {
        limit: opts?.limit,
        before: opts?.before,
        beforeId: opts?.beforeId,
        scope: opts?.scope,
      },
    });
    return res.data;
  },
  async createNote(conversationId: string, body: string): Promise<ApiResponse<WaNote>> {
    const res = await api.post(API.SUPER_ADMIN.WA_NOTES(conversationId), { body });
    return res.data;
  },
  async updateNote(
    conversationId: string,
    noteId: string,
    body: string,
  ): Promise<ApiResponse<WaNote>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_NOTE(conversationId, noteId), { body });
    return res.data;
  },
  async deleteNote(conversationId: string, noteId: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_NOTE(conversationId, noteId));
    return res.data;
  },

  // ── Labels & snooze ──
  async setLabels(conversationId: string, labels: string[]): Promise<ApiResponse<WaConversation>> {
    const res = await api.put(API.SUPER_ADMIN.WA_LABELS(conversationId), { labels });
    return res.data;
  },
  async setSnooze(
    conversationId: string,
    snoozedUntil: string | null,
  ): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_SNOOZE(conversationId), { snoozedUntil });
    return res.data;
  },

  /** Suppress every automated reply on one thread (null resumes it). */
  async setBotPause(
    conversationId: string,
    botPausedUntil: string | null,
  ): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_BOT_PAUSE(conversationId), { botPausedUntil });
    return res.data;
  },
  /** The flows an admin can start on this conversation, and the one running there. */
  async getConversationBotFlows(
    conversationId: string,
  ): Promise<ApiResponse<WaConversationBotFlows>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONVERSATION_BOT_FLOWS(conversationId));
    return res.data;
  },
  /** Start a bot flow on the conversation by hand; its first messages go out now. */
  async startConversationBotFlow(
    conversationId: string,
    flowId: string,
  ): Promise<ApiResponse<{ flowId: string; name: string }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONVERSATION_BOT_FLOW(conversationId), {
      flowId,
    });
    return res.data;
  },
  /** End the flow running on the conversation, without a word to the customer. */
  async stopConversationBotFlow(
    conversationId: string,
  ): Promise<ApiResponse<{ stopped: boolean }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CONVERSATION_BOT_FLOW(conversationId));
    return res.data;
  },

  // ── Campaign sequence steps ──
  async getCampaignSteps(id: string): Promise<ApiResponse<WaSequenceStep[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_STEPS(id));
    return res.data;
  },
  async setCampaignSteps(
    id: string,
    steps: WaSequenceStep[],
  ): Promise<ApiResponse<WaSequenceStep[]>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_STEPS(id), { steps });
    return res.data;
  },

  // ── Contact DPDP data export / erasure ──
  async exportContactData(id: string): Promise<void> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_DATA_EXPORT(id), {
      responseType: 'blob',
    });
    downloadBlob(res.data as Blob, `wa-contact-${id}.json`);
  },
  async eraseContact(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CONTACT_ERASE(id));
    return res.data;
  },

  // ── Agents (assignable admins) ──
  async listAgents(): Promise<ApiResponse<WaAgent[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_AGENTS);
    return res.data;
  },

  // ── Campaign A/B variants ──
  async getCampaignVariants(id: string): Promise<ApiResponse<WaCampaignVariant[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_VARIANTS(id));
    return res.data;
  },
  async setCampaignVariants(
    id: string,
    variants: WaCampaignVariant[],
  ): Promise<ApiResponse<WaCampaignVariant[]>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_VARIANTS(id), { variants });
    return res.data;
  },

  // ── Campaign A/B decision (rates, significance, winner, remainder) ──
  async getAbTest(id: string): Promise<ApiResponse<WaAbTestReport>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_AB_TEST(id));
    return res.data;
  },
  /** Omit `variantId` to accept the measured leader. */
  async selectAbWinner(
    id: string,
    body: { variantId?: string; metric?: WaAbMetric } = {},
  ): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_AB_WINNER(id), body);
    return res.data;
  },
  /** Release the held-back rest of the audience to the winning variant. */
  async sendAbRemainder(
    id: string,
  ): Promise<ApiResponse<{ campaign: WaCampaign | null; added: number }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_AB_REMAINDER(id));
    return res.data;
  },

  // ── Campaign short links ──
  /**
   * Links WITH their click-through. This used to return a bare array of links
   * whose only metric was a lifetime click count, so CTR — the number an
   * operator optimises a link campaign on — appeared nowhere in the product.
   */
  async getCampaignLinks(id: string): Promise<ApiResponse<WaCampaignLinkStats>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_LINKS(id));
    return res.data;
  },
  async getCampaignClicks(id: string, days = 30): Promise<ApiResponse<WaCampaignClickStats>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_CLICKS(id), { params: { days } });
    return res.data;
  },
  async createCampaignLink(
    id: string,
    targetUrl: string,
    name?: string | null,
  ): Promise<ApiResponse<WaShortLink>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_LINKS(id), {
      targetUrl,
      ...(name?.trim() ? { name: name.trim() } : {}),
    });
    return res.data;
  },
  /** How many of a campaign's clickers went on to convert (campaign analytics). */
  async getCampaignClickConversions(id: string): Promise<ApiResponse<WaCampaignClickConversions>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_CLICK_CONVERSIONS(id));
    return res.data;
  },

  // ── Tracked links (made once, used in any message) ──
  async listLinks(params?: {
    q?: string;
    status?: 'active' | 'disabled' | 'all';
    /** A campaign's id, or `none` for the links no campaign has used yet */
    campaignId?: string;
    limit?: number;
  }): Promise<ApiResponse<{ items: WaShortLink[]; total: number }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_LINKS, { params });
    return res.data;
  },
  /** The switched-on links, for the pickers in a chat's boxes (read with the inbox). */
  async listLinkOptions(q?: string): Promise<ApiResponse<WaLinkOption[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_LINK_OPTIONS, {
      params: q ? { q } : undefined,
    });
    return res.data;
  },
  async createLink(body: {
    targetUrl: string;
    name?: string | null;
    campaignId?: string | null;
  }): Promise<ApiResponse<WaShortLink>> {
    const res = await api.post(API.SUPER_ADMIN.WA_LINKS, body);
    return res.data;
  },
  async updateLink(
    id: string,
    body: {
      targetUrl?: string;
      name?: string | null;
      campaignId?: string | null;
      disabled?: boolean;
    },
  ): Promise<ApiResponse<WaShortLink>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_LINK(id), body);
    return res.data;
  },
  async deleteLink(id: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_LINK(id));
    return res.data;
  },

  // ── Conversion keys (a website or CRM reports conversions with one) ──
  async listConversionKeys(): Promise<ApiResponse<WaConversionKeys>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONVERSION_KEYS);
    return res.data;
  },
  /** The answer carries `key`, the only time it can be read. */
  async createConversionKey(body: {
    name: string;
    allowedIps?: string[];
    scopes?: Array<'conversions' | 'send'>;
    sendPerMinute?: number | null;
  }): Promise<ApiResponse<WaConversionKey>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONVERSION_KEYS, body);
    return res.data;
  },
  async updateConversionKey(
    id: string,
    body: {
      name?: string;
      allowedIps?: string[];
      scopes?: Array<'conversions' | 'send'>;
      sendPerMinute?: number | null;
    },
  ): Promise<ApiResponse<WaConversionKey>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_CONVERSION_KEY(id), body);
    return res.data;
  },
  async revokeConversionKey(id: string): Promise<ApiResponse<WaConversionKey>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONVERSION_KEY_REVOKE(id));
    return res.data;
  },

  // ── Agents, routing and the wallboard ──
  async listRoutingAgents(): Promise<ApiResponse<WaRoutingAgent[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ROUTING_AGENTS);
    return res.data;
  },
  async setMyAgentStatus(status: WaAgentStatus): Promise<ApiResponse<WaRoutingAgent>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_ROUTING_AGENT_ME, { status });
    return res.data;
  },
  async updateRoutingAgent(
    id: string,
    body: Partial<
      Pick<
        WaRoutingAgent,
        'status' | 'maxOpenChats' | 'languages' | 'skills' | 'isManager' | 'isActive'
      >
    >,
  ): Promise<ApiResponse<WaRoutingAgent>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_ROUTING_AGENT(id), body);
    return res.data;
  },
  async listRoutingRules(): Promise<ApiResponse<WaAssignmentRule[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ROUTING_RULES);
    return res.data;
  },
  async createRoutingRule(
    body: Partial<Omit<WaAssignmentRule, 'id' | 'createdAt' | 'updatedAt'>> & { name: string },
  ): Promise<ApiResponse<WaAssignmentRule>> {
    const res = await api.post(API.SUPER_ADMIN.WA_ROUTING_RULES, body);
    return res.data;
  },
  async updateRoutingRule(
    id: string,
    body: Partial<Omit<WaAssignmentRule, 'id' | 'createdAt' | 'updatedAt'>>,
  ): Promise<ApiResponse<WaAssignmentRule>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_ROUTING_RULE(id), body);
    return res.data;
  },
  async deleteRoutingRule(id: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_ROUTING_RULE(id));
    return res.data;
  },
  async getWallboard(): Promise<ApiResponse<WaWallboard>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ROUTING_WALLBOARD);
    return res.data;
  },
  /** The reply targets, for the inbox's timers */
  async getSlaClock(): Promise<ApiResponse<WaSlaClock>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ROUTING_SLA_CLOCK);
    return res.data;
  },

  // ── Contact fields (typed attributes) and lead scoring ──
  async listContactFields(opts: { usage?: boolean } = {}): Promise<ApiResponse<WaContactField[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_FIELDS, {
      params: opts.usage ? { usage: 1 } : undefined,
    });
    return res.data;
  },
  async createContactField(body: {
    label: string;
    key?: string;
    type: WaContactField['type'];
    options?: string[];
    description?: string | null;
  }): Promise<ApiResponse<WaContactField>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONTACT_FIELDS, body);
    return res.data;
  },
  async updateContactField(
    id: string,
    body: Partial<Pick<WaContactField, 'label' | 'type' | 'options' | 'description' | 'position'>>,
  ): Promise<ApiResponse<WaContactField>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_CONTACT_FIELD(id), body);
    return res.data;
  },
  async deleteContactField(id: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CONTACT_FIELD(id));
    return res.data;
  },
  async listScoreRules(): Promise<ApiResponse<WaScoreRule[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_SCORE_RULES);
    return res.data;
  },
  async createScoreRule(
    body: Pick<WaScoreRule, 'name' | 'event' | 'points'> &
      Partial<Pick<WaScoreRule, 'match' | 'limit' | 'isActive'>>,
  ): Promise<ApiResponse<WaScoreRule>> {
    const res = await api.post(API.SUPER_ADMIN.WA_SCORE_RULES, body);
    return res.data;
  },
  async updateScoreRule(
    id: string,
    body: Partial<Pick<WaScoreRule, 'name' | 'event' | 'points' | 'match' | 'limit' | 'isActive'>>,
  ): Promise<ApiResponse<WaScoreRule>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_SCORE_RULE(id), body);
    return res.data;
  },
  async deleteScoreRule(id: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_SCORE_RULE(id));
    return res.data;
  },
  async getContactScore(contactId: string): Promise<ApiResponse<WaScoreHistory>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONTACT_SCORE(contactId));
    return res.data;
  },
  // ── Media library: files saved to send again and again ──
  async listMediaLibrary(
    params: { q?: string; kind?: string } = {},
  ): Promise<ApiResponse<WaMediaLibraryItem[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_MEDIA_LIBRARY, { params });
    return res.data;
  },
  /** After the upload (uploadAutoMedia('media-library', file)) */
  async createMediaLibraryItem(body: {
    title: string;
    kind: WaReplyMediaKind;
    file: WaStoredFile;
    caption?: string | null;
    tags?: string[];
  }): Promise<ApiResponse<WaMediaLibraryItem>> {
    const res = await api.post(API.SUPER_ADMIN.WA_MEDIA_LIBRARY, body);
    return res.data;
  },
  async updateMediaLibraryItem(
    id: string,
    body: { title?: string; caption?: string | null; tags?: string[] },
  ): Promise<ApiResponse<WaMediaLibraryItem>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_MEDIA_LIBRARY_ITEM(id), body);
    return res.data;
  },
  async deleteMediaLibraryItem(id: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_MEDIA_LIBRARY_ITEM(id));
    return res.data;
  },
  async sendMediaLibraryItem(
    conversationId: string,
    itemId: string,
    caption: string | null,
  ): Promise<ApiResponse<unknown>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_MEDIA_LIBRARY_SEND(conversationId, itemId), {
      caption,
    });
    return res.data;
  },
  /** The customer was reached another way: the "follow up" flag goes */
  async clearFollowUp(conversationId: string): Promise<ApiResponse<{ cleared: boolean }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_FOLLOW_UP_CLEAR(conversationId), {});
    return res.data;
  },
  // ── Approval of large broadcasts ──
  async getCampaignApproval(id: string): Promise<ApiResponse<WaCampaignApprovalNeed>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_APPROVAL(id));
    return res.data;
  },
  async requestCampaignApproval(id: string, note: string | null): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_APPROVAL_REQUEST(id), { note });
    return res.data;
  },
  async decideCampaignApproval(
    id: string,
    approve: boolean,
    note: string | null,
  ): Promise<ApiResponse<WaCampaign>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CAMPAIGN_APPROVAL(id), { approve, note });
    return res.data;
  },
  // ── Campaign experiments ──
  async getCampaignExperiment(id: string, days = 7): Promise<ApiResponse<WaCampaignExperiment>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_EXPERIMENT(id), { params: { days } });
    return res.data;
  },
  /** When the audience reads and writes most (reads of our messages and their own) */
  async getBestSendTimes(days = 90): Promise<ApiResponse<WaBestSendTimes>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_BEST_SEND_TIME, { params: { days } });
    return res.data;
  },
  // ── The free assistant (word lists on the server; nothing sent anywhere) ──
  async getConversationAssist(id: string): Promise<ApiResponse<WaConversationAssist>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONV_ASSIST(id));
    return res.data;
  },
  async listAssistIntents(): Promise<ApiResponse<WaAssistIntent[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ASSIST_INTENTS);
    return res.data;
  },
  // ── Groups (Meta's Groups API) ──
  async listGroups(): Promise<ApiResponse<WaGroupsList>> {
    const res = await api.get(API.SUPER_ADMIN.WA_GROUPS);
    return res.data;
  },
  async getGroup(id: string): Promise<ApiResponse<WaGroup>> {
    const res = await api.get(API.SUPER_ADMIN.WA_GROUP(id));
    return res.data;
  },
  async createGroup(body: {
    subject: string;
    description?: string | null;
    joinApprovalMode?: WaGroupJoinMode;
  }): Promise<ApiResponse<WaGroup>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUPS, body);
    return res.data;
  },
  async syncGroups(): Promise<ApiResponse<WaGroupSyncResult>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUPS_SYNC, {});
    return res.data;
  },
  async updateGroup(
    id: string,
    body: { subject?: string; description?: string | null },
  ): Promise<ApiResponse<WaGroup>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_GROUP(id), body);
    return res.data;
  },
  async deleteGroup(id: string): Promise<ApiResponse<WaGroup>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_GROUP(id));
    return res.data;
  },
  async refreshGroup(id: string): Promise<ApiResponse<WaGroup>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUP_REFRESH(id), {});
    return res.data;
  },
  async markGroupRead(id: string): Promise<ApiResponse<WaGroup>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUP_READ(id), {});
    return res.data;
  },
  async getGroupInviteLink(id: string): Promise<ApiResponse<{ inviteLink: string }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_GROUP_INVITE_LINK(id));
    return res.data;
  },
  async resetGroupInviteLink(id: string): Promise<ApiResponse<{ inviteLink: string }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUP_INVITE_RESET(id), {});
    return res.data;
  },
  /** Send a contact the invite link in their own chat ({link} marks where it goes) */
  async shareGroupInviteLink(
    id: string,
    body: { contactId: string; text?: string | null },
  ): Promise<ApiResponse<{ conversationId: string }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUP_INVITE_SHARE(id), body);
    return res.data;
  },
  /** Phone numbers (+digits) or BSUIDs, 8 at most */
  async removeGroupParticipants(id: string, participants: string[]): Promise<ApiResponse<WaGroup>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUP_REMOVE(id), { participants });
    return res.data;
  },
  async listGroupJoinRequests(id: string): Promise<ApiResponse<WaGroupJoinRequest[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_GROUP_JOIN_REQUESTS(id));
    return res.data;
  },
  async answerGroupJoinRequests(
    id: string,
    ids: string[],
    approve: boolean,
  ): Promise<
    ApiResponse<{ done: string[]; failed: Array<{ id: string; error: string }>; group: WaGroup }>
  > {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUP_JOIN_REQUESTS(id), { ids, approve });
    return res.data;
  },
  async listGroupMessages(
    id: string,
    params: { before?: string; limit?: number } = {},
  ): Promise<ApiResponse<WaGroupMessage[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_GROUP_MESSAGES(id), { params });
    return res.data;
  },
  /** Text, or a file uploaded first with uploadMedia(file, { channelId }) and a caption */
  async sendGroupMessage(
    id: string,
    body: {
      text?: string | null;
      media?: { id: string; mime?: string | null; filename?: string | null } | null;
    },
  ): Promise<ApiResponse<WaGroupMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUP_MESSAGES(id), body);
    return res.data;
  },
  async pinGroupMessage(
    id: string,
    messageId: string,
    body: { pin: boolean; days?: number },
  ): Promise<ApiResponse<WaGroupMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_GROUP_MESSAGE_PIN(id, messageId), body);
    return res.data;
  },
  // ── Automations ──
  async listAutomations(): Promise<ApiResponse<WaAutomation[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_AUTOMATIONS);
    return res.data;
  },
  async createAutomation(
    body: Omit<
      WaAutomation,
      'id' | 'runCount' | 'lastRunAt' | 'createdBy' | 'createdAt' | 'updatedAt'
    >,
  ): Promise<ApiResponse<WaAutomation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_AUTOMATIONS, body);
    return res.data;
  },
  async updateAutomation(
    id: string,
    body: Partial<
      Omit<WaAutomation, 'id' | 'runCount' | 'lastRunAt' | 'createdBy' | 'createdAt' | 'updatedAt'>
    >,
  ): Promise<ApiResponse<WaAutomation>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_AUTOMATION(id), body);
    return res.data;
  },
  async deleteAutomation(id: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_AUTOMATION(id));
    return res.data;
  },
  async listAutomationRuns(id: string, status?: string): Promise<ApiResponse<WaAutomationRun[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_AUTOMATION_RUNS(id), {
      params: status ? { status } : undefined,
    });
    return res.data;
  },
  async cancelAutomationRun(runId: string): Promise<ApiResponse<{ id: string }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_AUTOMATION_RUN_CANCEL(runId));
    return res.data;
  },
  async adjustContactScore(
    contactId: string,
    body: { points: number; reason?: string },
  ): Promise<ApiResponse<{ score: number }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONTACT_SCORE(contactId), body);
    return res.data;
  },

  // ── Conversation transcript export (CSV download) ──
  /**
   * @param opts Both flags have been accepted by the endpoint from the start —
   *   it reads `?notes=true` and `?includeDeleted=true`, and streams a
   *   decrypted notes section for the first. The client simply never sent
   *   either, so the export a team reached for during a dispute contained
   *   neither the internal commentary nor anything an agent had deleted.
   */
  async exportTranscript(
    id: string,
    opts?: { notes?: boolean; includeDeleted?: boolean },
  ): Promise<void> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONV_TRANSCRIPT(id), {
      responseType: 'blob',
      params: {
        ...(opts?.notes ? { notes: 'true' } : {}),
        ...(opts?.includeDeleted ? { includeDeleted: 'true' } : {}),
      },
    });
    downloadBlob(res.data as Blob, `wa-transcript-${id}.csv`);
  },

  // ── Conversation CSAT / archive ──
  async requestCsat(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_CSAT(id));
    return res.data;
  },
  /**
   * Pin/unpin a thread to the top of the inbox.
   *
   * Capped server-side (409 `WA_PIN_LIMIT`) — the pinned block sits above the
   * paged list, so an unbounded one starves the list it sits on top of.
   */
  async pinConversation(id: string, pinned: boolean): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_PIN(id), { pinned });
    return res.data;
  },
  /**
   * Silence a thread's notifications until `mutedUntil` (null unmutes).
   *
   * A time rather than a boolean on purpose: a mute with no expiry is one an
   * operator sets in a busy hour and forgets, and the thread goes quiet for good.
   */
  async muteConversation(
    id: string,
    mutedUntil: string | null,
  ): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_MUTE(id), { mutedUntil });
    return res.data;
  },
  /**
   * Copy messages into other conversations.
   *
   * Always resolves with a per-target result list rather than throwing on a
   * single failure: three targets accepting and one having a closed 24h window
   * is a partial success, and an error would say nothing about which three.
   */
  async forwardMessages(
    conversationId: string,
    body: { messageIds: string[]; toConversationIds: string[] },
  ): Promise<ApiResponse<{ results: WaForwardResult[] }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_FORWARD(conversationId), body);
    return res.data;
  },

  /**
   * Search inside ONE conversation.
   *
   * Distinct from the inbox search, which finds the thread and returns a single
   * newest hit per thread — no way to walk the rest.
   */
  async searchThreadMessages(
    id: string,
    q: string,
    opts?: { limit?: number; cursorCreatedAt?: string; cursorId?: string },
  ): Promise<ApiResponse<WaThreadSearchResult>> {
    const res = await api.get(API.SUPER_ADMIN.WA_MESSAGES_SEARCH(id), {
      params: {
        q,
        limit: opts?.limit,
        cursorCreatedAt: opts?.cursorCreatedAt,
        cursorId: opts?.cursorId,
      },
    });
    return res.data;
  },

  /** Star/unstar one message for later reference. */
  async starMessage(
    conversationId: string,
    messageId: string,
    starred: boolean,
  ): Promise<ApiResponse<WaMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_MSG_STAR(conversationId, messageId), { starred });
    return res.data;
  },
  async archiveConversation(id: string, archived: boolean): Promise<ApiResponse<WaConversation>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_ARCHIVE(id), { archived });
    return res.data;
  },

  // "Clear chat history" — soft-delete every message in the conversation (our
  // side). The customer keeps their copy (the Cloud API has no revoke).
  async clearConversation(id: string): Promise<ApiResponse<{ cleared: number }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_CLEAR(id), {});
    return res.data;
  },

  // ── Reactions / location / contacts sends ──
  // Reactions attach to the target message (not a bubble); empty emoji removes ours.
  async sendReaction(
    id: string,
    wamid: string,
    emoji: string,
  ): Promise<ApiResponse<{ ok: boolean; targetWamid: string; emoji: string; side: 'out' }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_REACTION(id), { wamid, emoji });
    return res.data;
  },
  async sendLocation(
    id: string,
    body: {
      latitude: number;
      longitude: number;
      name?: string;
      address?: string;
      contextWamid?: string;
    },
  ): Promise<ApiResponse<WaMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_LOCATION(id), body);
    return res.data;
  },
  async sendContacts(
    id: string,
    contacts: unknown[],
    contextWamid?: string,
  ): Promise<ApiResponse<WaMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_CONTACTS(id), { contacts, contextWamid });
    return res.data;
  },

  // ── Scheduled messages ──
  async listScheduled(id: string): Promise<ApiResponse<WaScheduledMessage[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CONV_SCHEDULED(id));
    return res.data;
  },
  /** Schedule plain text. A template goes through scheduleTemplateMessage, a file through scheduleMediaMessage. */
  async scheduleMessage(
    id: string,
    body: { kind: 'text'; text: string; sendAt: string },
  ): Promise<ApiResponse<WaScheduledMessage>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_SCHEDULED(id), body);
    return res.data;
  },
  /**
   * Schedule a FILE for later.
   *
   * Multipart, like an immediate media send: the bytes are archived server-side
   * at schedule time and only uploaded to Meta in the dispatch tick, because a
   * Meta media id expires after 30 days and anything scheduled beyond that would
   * otherwise fail at the one moment nobody is watching.
   */
  async scheduleMediaMessage(
    id: string,
    file: File,
    body: { sendAt: string; caption?: string },
  ): Promise<ApiResponse<WaScheduledMessage>> {
    assertWaMediaSize(file);
    // Too big for the proxy: straight to storage, and the request names it by
    // key — the same route an immediate send of the same file takes
    if (file.size > MAX_UPLOAD_BYTES) {
      const res = await api.post(
        API.SUPER_ADMIN.WA_CONV_SCHEDULED(id),
        {
          kind: 'media',
          r2Key: await stageDirectUpload(file),
          mime: file.type || 'application/octet-stream',
          filename: file.name,
          sendAt: body.sendAt,
          ...(body.caption ? { caption: body.caption } : {}),
        },
        { timeout: UPLOAD_TIMEOUT_MS },
      );
      return res.data;
    }
    const form = new FormData();
    form.append('kind', 'media');
    form.append('file', file);
    form.append('sendAt', body.sendAt);
    if (body.caption) form.append('caption', body.caption);
    const res = await api.post(API.SUPER_ADMIN.WA_CONV_SCHEDULED(id), form, {
      timeout: UPLOAD_TIMEOUT_MS,
    });
    return res.data;
  },
  /**
   * Schedule an approved template with every value it takes: header text, file,
   * link or pin, link-button values, coupon, offer expiry, tap target, products
   * and carousel cards.
   *
   * The header file and the cards' files are NOT uploaded to WhatsApp here: a
   * WhatsApp media id expires after 30 days, so they are held in our own storage
   * and uploaded when the message goes out. They travel with the request
   * (`headerFile`, `cardFile<n>`) when they fit through the proxy together;
   * otherwise each goes straight to storage first and the request names them by
   * key.
   */
  async scheduleTemplateMessage(
    id: string,
    body: {
      sendAt: string;
      templateId: string;
      bodyParams?: string[];
      templateParams: WaScheduledTemplateParamsInput;
      headerFile?: File | null;
      /** By card index; a card with no file has no entry */
      cardFiles?: Array<File | null | undefined>;
    },
  ): Promise<ApiResponse<WaScheduledMessage>> {
    const files = [
      ...(body.headerFile ? [{ field: 'headerFile', card: -1, file: body.headerFile }] : []),
      ...(body.cardFiles ?? []).flatMap((file, card) =>
        file ? [{ field: `cardFile${card}`, card, file }] : [],
      ),
    ];
    files.forEach(({ file }) => assertWaMediaSize(file));
    const fields = {
      kind: 'template' as const,
      templateId: body.templateId,
      sendAt: body.sendAt,
      ...(body.bodyParams ? { bodyParams: body.bodyParams } : {}),
    };
    const url = API.SUPER_ADMIN.WA_CONV_SCHEDULED(id);

    if (files.length === 0) {
      const res = await api.post(url, { ...fields, templateParams: body.templateParams });
      return res.data;
    }

    if (files.reduce((n, f) => n + f.file.size, 0) > MAX_UPLOAD_BYTES) {
      const { carouselCards, ...rest } = body.templateParams;
      const params: StagedTemplateParams = {
        ...rest,
        ...(carouselCards ? { carouselCards: carouselCards.map((card) => ({ ...card })) } : {}),
      };
      // One at a time: a ten-card carousel of large videos is not ten
      // simultaneous uploads on the operator's connection
      for (const { card, file } of files) {
        const ref: StagedFileRef = {
          r2Key: await stageDirectUpload(file),
          mime: file.type || 'application/octet-stream',
          filename: file.name,
        };
        if (card < 0) params.headerFile = ref;
        else if (params.carouselCards?.[card]) params.carouselCards[card].file = ref;
      }
      const res = await api.post(
        url,
        { ...fields, templateParams: params },
        { timeout: UPLOAD_TIMEOUT_MS },
      );
      return res.data;
    }

    // Multipart carries every value as text, so the structured ones go as JSON
    const form = new FormData();
    form.append('kind', fields.kind);
    form.append('templateId', fields.templateId);
    form.append('sendAt', fields.sendAt);
    if (fields.bodyParams) form.append('bodyParams', JSON.stringify(fields.bodyParams));
    form.append('templateParams', JSON.stringify(body.templateParams));
    for (const { field, file } of files) form.append(field, file);
    const res = await api.post(url, form, { timeout: UPLOAD_TIMEOUT_MS });
    return res.data;
  },
  async cancelScheduled(id: string, msgId: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CONV_SCHEDULED_ITEM(id, msgId));
    return res.data;
  },
  /**
   * The whole send-later queue, not just one conversation's — what is about to
   * go out, and what already failed.
   */
  async listAllScheduled(
    filters: {
      status?: WaScheduledMessageStatus;
      /** ISO bounds on sendAt. */
      from?: string;
      to?: string;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<
    ApiResponse<{
      items: WaScheduledMessageWithContact[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }>
  > {
    const res = await api.get(API.SUPER_ADMIN.WA_SCHEDULED, { params: filters });
    return res.data;
  },

  // ── Advanced analytics (heatmap / keywords / health history / CSAT) ──
  /**
   * Busiest-hours grid. Inbound-only by default (server-side): counting outbound
   * too let one campaign blast decide which cell looks busiest, turning "when is
   * my audience active" into "when did I last press send".
   */
  async getHeatmap(
    days?: number,
    direction?: WaHeatmapDirection,
    channelId?: string,
  ): Promise<ApiResponse<WaHeatmapPoint[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_HEATMAP, {
      params: { days, direction, channelId },
    });
    return res.data;
  },
  async getKeywords(days?: number, channelId?: string): Promise<ApiResponse<WaKeywordCount[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_KEYWORDS, {
      params: { days, channelId },
    });
    return res.data;
  },
  /** Quality/tier snapshots for one connected number (default channel when omitted). */
  async getHealthHistory(
    days?: number,
    channelId?: string,
  ): Promise<ApiResponse<WaHealthSnapshot[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_HEALTH_HISTORY, {
      params: { days, channelId: channelId || undefined },
    });
    return res.data;
  },
  /**
   * Meta's send-eligibility verdict for a campaign's number + template.
   *
   * Kept off `previewCampaign` deliberately: that one is answered from our own
   * database, this one makes two live Graph calls, and pairing them would put a
   * Meta round-trip in front of the audience count every draft page shows.
   */
  async campaignPreflight(id: string): Promise<ApiResponse<WaCampaignPreflight>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_PREFLIGHT(id));
    return res.data;
  },

  async getMetaAnalytics(days = 30): Promise<ApiResponse<WaMetaAnalytics>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_META, { params: { days } });
    return res.data;
  },
  async getCsat(days?: number): Promise<ApiResponse<WaCsatSummary>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_CSAT, { params: { days } });
    return res.data;
  },
  /**
   * Saved segments compared side by side, plus campaigns split by audience type.
   * Omit `days` for lifetime totals, as the other summary endpoints do.
   */
  async getSegmentPerformance(
    days?: number,
    channelId?: string,
  ): Promise<ApiResponse<WaSegmentPerformance>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_SEGMENTS, {
      params: { days, channelId: channelId || undefined },
    });
    return res.data;
  },
  /**
   * Contacts followed by the month they were acquired. Counted in MONTHS, not
   * days — a retention curve over a seven-day window is a single point.
   */
  async getCohortReport(months?: number, channelId?: string): Promise<ApiResponse<WaCohortReport>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_COHORTS, {
      params: { months, channelId: channelId || undefined },
    });
    return res.data;
  },

  // ── Suppressions (do-not-contact list) ──
  /**
   * One PAGE of the do-not-contact list. It used to return the whole table: a
   * single "select all matching → Suppress" can put six figures of rows in
   * there, and rendering one `<tr>` each froze the settings page for good.
   */
  async listSuppressions(
    params: { page?: number; limit?: number; q?: string } = {},
  ): Promise<ApiResponse<WaSuppressionsPage>> {
    const res = await api.get(API.SUPER_ADMIN.WA_SUPPRESSIONS, { params });
    return res.data;
  },
  async addSuppression(phone: string, reason?: string): Promise<ApiResponse<WaSuppression>> {
    const res = await api.post(API.SUPER_ADMIN.WA_SUPPRESSIONS, { phone, reason });
    return res.data;
  },
  /** Bulk-load a supplied DNC list (parsed client-side into phone numbers). */
  async importSuppressions(
    phones: string[],
    reason?: string,
  ): Promise<ApiResponse<{ added: number; duplicates: number; skipped: number }>> {
    const res = await api.post(API.SUPER_ADMIN.WA_SUPPRESSIONS_IMPORT, { phones, reason });
    return res.data;
  },
  async exportSuppressions(q?: string): Promise<void> {
    const res = await api.get(API.SUPER_ADMIN.WA_SUPPRESSIONS_EXPORT, {
      params: q ? { q } : {},
      responseType: 'blob',
    });
    downloadBlob(res.data as Blob, 'wa-suppressions.csv');
  },
  async removeSuppression(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_SUPPRESSION(id));
    return res.data;
  },

  // ── Segments (saved audience filters) ──
  async listSegments(): Promise<ApiResponse<WaSegment[]>> {
    const res = await api.get(API.SUPER_ADMIN.WA_SEGMENTS);
    return res.data;
  },
  async getSegment(id: string): Promise<ApiResponse<WaSegment>> {
    const res = await api.get(API.SUPER_ADMIN.WA_SEGMENT(id));
    return res.data;
  },
  /**
   * How many contacts a segment currently matches, resolved server-side with the
   * campaign's own predicate — so the number shown beside a segment is the
   * number a campaign targeting it will reach.
   */
  async getSegmentCount(id: string): Promise<ApiResponse<{ count: number }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_SEGMENT_COUNT(id));
    return res.data;
  },
  async createSegment(body: {
    name: string;
    description?: string;
    filter: WaSegmentFilter;
  }): Promise<ApiResponse<WaSegment>> {
    const res = await api.post(API.SUPER_ADMIN.WA_SEGMENTS, body);
    return res.data;
  },
  async updateSegment(
    id: string,
    patch: Partial<{ name: string; description: string | null; filter: WaSegmentFilter }>,
  ): Promise<ApiResponse<WaSegment>> {
    const res = await api.patch(API.SUPER_ADMIN.WA_SEGMENT(id), patch);
    return res.data;
  },
  async deleteSegment(id: string): Promise<ApiResponse<unknown>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_SEGMENT(id));
    return res.data;
  },

  // ── Conversions (attribution tracking) ──
  async deleteConversion(id: string): Promise<ApiResponse<WaConversion>> {
    const res = await api.delete(API.SUPER_ADMIN.WA_CONVERSION(id));
    return res.data;
  },

  async recordConversion(body: {
    campaignId?: string;
    contactId?: string;
    valuePaise?: number;
    note?: string;
    occurredAt?: string;
    /** What Meta's Conversions API is told it was (the configured default when omitted) */
    eventName?: WaCapiEvent;
  }): Promise<ApiResponse<WaConversion>> {
    const res = await api.post(API.SUPER_ADMIN.WA_CONVERSIONS, body);
    return res.data;
  },
  /**
   * The campaign's most recent conversions plus the full count. Bounded server
   * side — a campaign that keeps converting would otherwise send every row ever
   * attributed to it just to render the recent list.
   */
  async getCampaignConversions(
    id: string,
    limit?: number,
  ): Promise<ApiResponse<{ items: WaConversion[]; total: number }>> {
    const res = await api.get(API.SUPER_ADMIN.WA_CAMPAIGN_CONVERSIONS(id), {
      params: limit ? { limit } : {},
    });
    return res.data;
  },
  /** Omit `days` for lifetime totals; pass it to scope the count + value sum. */
  async getConversionSummary(days?: number): Promise<ApiResponse<WaConversionSummary>> {
    const res = await api.get(API.SUPER_ADMIN.WA_ANALYTICS_CONVERSIONS, { params: { days } });
    return res.data;
  },

  // ── Contact platform context (cross-references HireAdda user data) ──
  async getPlatformContext(id: string): Promise<ApiResponse<WaPlatformContext>> {
    const res = await api.get(API.SUPER_ADMIN.WA_PLATFORM_CONTEXT(id));
    return res.data;
  },
};

/**
 * User-facing self-serve WhatsApp marketing opt-in toggle. Targets the
 * non-super-admin path `/whatsapp-optin` (authenticated end-user).
 */
export async function selfServeWhatsappOptIn(optIn: boolean): Promise<ApiResponse<unknown>> {
  const res = await api.post(API.WHATSAPP.OPTIN, { optIn });
  return res.data;
}

/**
 * The signed-in user's own WhatsApp choice, for the number messages would go
 * to. NOT_SET sends like OPTED_IN once WhatsApp is verified; only OPTED_OUT
 * stops it (backend services/whatsapp-optin.service.ts).
 */
export interface SelfServeWhatsappOptIn {
  status: 'OPTED_IN' | 'OPTED_OUT' | 'NOT_SET';
  /** The WhatsApp number, else the mobile number; null with neither */
  number: string | null;
}

export async function getSelfServeWhatsappOptIn(): Promise<ApiResponse<SelfServeWhatsappOptIn>> {
  const res = await api.get(API.WHATSAPP.OPTIN);
  return res.data;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
