export type WaDirection = 'INBOUND' | 'OUTBOUND';
export type WaMessageStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
export type WaMessageType =
  | 'TEXT'
  | 'IMAGE'
  | 'VIDEO'
  | 'AUDIO'
  | 'DOCUMENT'
  | 'STICKER'
  | 'LOCATION'
  | 'CONTACTS'
  | 'INTERACTIVE'
  | 'BUTTON'
  | 'REACTION'
  | 'TEMPLATE'
  | 'SYSTEM'
  /** A cart submitted from a catalog / product message. */
  | 'ORDER'
  | 'UNSUPPORTED';
export type WaConversationStatus = 'OPEN' | 'PENDING' | 'RESOLVED';
export type WaOptInStatus = 'UNKNOWN' | 'OPTED_IN' | 'OPTED_OUT';

export interface WaContactLite {
  id: string;
  /**
   * The customer's number. Null only when Meta withholds it (a customer with a
   * WhatsApp username): they are then known by `waUsername` / `waUserId`.
   */
  phone: string | null;
  /** Meta's business-scoped user ID, e.g. US.13491208655302741918 */
  waUserId?: string | null;
  /** The customer's WhatsApp username, without the @ */
  waUsername?: string | null;
  /** Operator-given name. Written only by updateContact — never by an inbound. */
  name: string | null;
  userId: string | null;
  /** The customer's own WhatsApp display name, refreshed on every inbound. */
  profileName?: string | null;
  optInStatus: WaOptInStatus;
  isBlocked: boolean;
  /** Null = this contact has never messaged us. */
  lastInboundAt?: string | null;
  /** Set when Meta deliberately refused a marketing message to this contact. */
  marketingRefusedAt?: string | null;
  /**
   * On the do-not-contact list. Every outbound is refused for this contact, so
   * the composer must say so BEFORE the operator types a reply that cannot land.
   */
  suppressedAt?: string | null;
  /**
   * Linked Hire Adda account's avatar — present only for on-platform contacts.
   * (The WhatsApp Cloud API does not expose customers' WhatsApp profile photos,
   * so this is the only real photo we can show; others fall back to initials.)
   */
  user?: { avatar: string | null } | null;
}

export interface WaConversation {
  id: string;
  channelId: string;
  contactId: string;
  status: WaConversationStatus;
  assignedTo: string | null;
  windowExpiresAt: string | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  /** Which way the last message went — drives the "You:" prefix on the row. */
  lastMessageDirection?: WaDirection | null;
  lastReadAt: string | null;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  /**
   * When the customer started waiting on US — stamped on an inbound with no
   * agent reply after it, cleared when one is sent. Null = nobody is waiting.
   */
  awaitingReplySince?: string | null;
  /** The customer's language, for routing: en, hi, ta... */
  language?: string | null;
  /** What the chat is about and the customer's mood (the free assistant's word lists) */
  intent?: string | null;
  sentiment?: 'positive' | 'neutral' | 'negative' | null;
  sentimentScore?: number | null;
  /** WhatsApp could not deliver our last message: when, and why */
  followUpAt?: string | null;
  followUpReason?: string | null;
  /** Given to its assignee by routing rather than a person */
  autoAssigned?: boolean;
  assignedAt?: string | null;
  /** The SLA alerts sent for the current wait for a reply */
  slaWarnedAt?: string | null;
  slaBreachedAt?: string | null;
  /** Seconds of the current wait counted in business hours (when only those count) */
  slaElapsedSeconds?: number;
  /** Reopened after being resolved: the next wait is a first reply again */
  reopenedAt?: string | null;
  /** Pinned to the top of the inbox; null when not pinned. */
  pinnedAt?: string | null;
  /**
   * Notifications silenced until this instant; null when not muted.
   *
   * Distinct from a snooze: a mute changes nothing about placement, unread count
   * or status — it only stops the alert.
   */
  mutedUntil?: string | null;
  snoozedUntil: string | null;
  /** Automated replies are suppressed on this thread until this time. */
  botPausedUntil?: string | null;
  /** The bot flow running on this thread: its flow and the step it waits on. */
  flowState?: { flowId: string; stepKey: string; startedAt?: string } | null;
  /** When the running flow last moved (it has waited for an answer since). */
  flowStateUpdatedAt?: string | null;
  /**
   * Meta reported that this customer's WhatsApp identity changed (a re-registered
   * device / new phone) and no agent has acknowledged it yet. It is the same
   * number and thread, and possibly a different person on the other end.
   */
  identityChangedAt?: string | null;
  labels: string[];
  archivedAt: string | null;
  csatRequestedAt: string | null;
  csatScore: number | null;
  /** The customer's free-text follow-up to their rating — the "why" behind a 1/5. */
  csatComment?: string | null;
  createdAt: string;
  updatedAt: string;
  contact: WaContactLite;
  /**
   * Set only by a message-body search (`searchMessages`): the newest message in
   * this conversation that matched, so the inbox can open the thread ON the hit
   * instead of at the bottom of a thread it may be thousands of messages above.
   */
  matchMessageId?: string;
  /** ~120 chars of that message centred on the search term. */
  matchSnippet?: string;
  matchCreatedAt?: string;
  /**
   * How many messages in this thread matched.
   *
   * The row showed the newest hit and nothing else, so a thread with forty
   * matches looked identical to one with a single stray mention.
   */
  matchCount?: number;
}

/**
 * One media message as the gallery lists it — a deliberate subset of WaMessage
 * (never the `payload` jsonb, which on a media row carries the whole Meta
 * callback) returned by GET /conversations/:id/media.
 */
export interface WaConversationMedia {
  id: string;
  type: WaMessageType;
  mediaId: string | null;
  mediaMime: string | null;
  /** PENDING | OK | SKIPPED | FAILED — see WaMessage.mediaArchiveStatus. */
  mediaArchiveStatus?: string | null;
  text: string | null;
  direction: WaDirection;
  createdAt: string;
}

/**
 * A single reaction on a message. `side: 'out'` is our (business) reaction,
 * `side: 'in'` is the customer's. Each message holds at most one per side, so
 * both can be shown together. `byName` is the display label of who reacted.
 */
export interface WaReaction {
  emoji: string;
  side: 'in' | 'out';
  from?: string;
  byName?: string;
  at?: string;
}

export interface WaMessage {
  id: string;
  wamid: string | null;
  conversationId: string;
  contactId: string;
  direction: WaDirection;
  type: WaMessageType;
  status: WaMessageStatus;
  text: string | null;
  payload?: unknown;
  mediaId: string | null;
  mediaUrl: string | null;
  /** R2 key of the small WebP derivative, when one was generated (images only). */
  mediaThumbUrl?: string | null;
  mediaMime: string | null;
  /**
   * Durable-archive state: PENDING | OK | SKIPPED | FAILED, null for a message
   * with no media. FAILED means the original is gone once Meta's own ~30-day
   * copy expires, which the bubble says out loud instead of showing the same
   * "couldn't load" placeholder a slow network produces.
   */
  mediaArchiveStatus?: string | null;
  templateName: string | null;
  contextWamid: string | null;
  /** Flagged by an operator for later reference; null when not starred. */
  starredAt?: string | null;
  /**
   * The rest of Meta's inbound `context` object (`id` lives in `contextWamid`).
   *
   * Carries the forwarded flags and, on a catalogue enquiry, the exact product
   * the customer's question is about.
   */
  contextData?: {
    forwarded?: boolean;
    frequently_forwarded?: boolean;
    referred_product?: { catalog_id?: string; product_retailer_id?: string };
    from?: string;
  } | null;
  errorCode: string | null;
  errorTitle: string | null;
  /**
   * Meta's `error_data.details` — why THIS send failed.
   *
   * `errorTitle` is the headline shared by every instance of a code; this is the
   * sentence that says whether anything can be done about it.
   */
  errorDetails?: string | null;
  sentByUserId: string | null;
  campaignId: string | null;
  sentAt: string | null;
  /** When the customer first played this voice note (Meta's `played` status) */
  playedAt?: string | null;
  /** The endpoint it went through: CLOUD_API or MARKETING_MESSAGES */
  sentVia?: 'CLOUD_API' | 'MARKETING_MESSAGES' | null;
  deliveredAt: string | null;
  readAt: string | null;
  costPaise: number | null;
  billable: boolean | null;
  templateLanguage: string | null;
  referral?: unknown;
  reactions?: unknown;
  /**
   * Edited by its author on WhatsApp: `text` is the current wording and
   * `editHistory` the earlier ones, oldest first.
   */
  editedAt?: string | null;
  editHistory?: Array<{ text: string | null; at: string; eventId?: string }> | null;
  /** Deleted by its author on WhatsApp. Staff still see the content. */
  revokedAt?: string | null;
  /**
   * `business_app`: sent from the WhatsApp Business app on a number shared with
   * it. `history`: imported from that app's chat history.
   */
  origin?: 'business_app' | 'history' | null;
  createdAt: string;
}

/** One target's outcome from a forward. Partial success is the normal case. */
export interface WaForwardResult {
  conversationId: string;
  /** The SOURCE message this result is about. */
  messageId: string;
  ok: boolean;
  sentMessageId?: string;
  errorCode?: string;
  error?: string;
}

/** One matching message inside a conversation, from the in-thread search. */
export interface WaThreadHit {
  id: string;
  createdAt: string;
  direction: WaDirection;
  type: string;
  /** ~120 chars centred on the match. */
  snippet: string;
}

export interface WaThreadSearchResult {
  items: WaThreadHit[];
  /** Every match, not just this page — so the UI can say "3 of 41". */
  total: number;
  hasMore: boolean;
  nextCursor?: { createdAt: string; id: string } | null;
  /** Shortest query the server will run; below it the result is empty by design. */
  minLength: number;
}

export interface WaConversationsPage {
  items: WaConversation[];
  /**
   * Pinned threads, newest pin first — page 1 only, and NOT included in `items`.
   *
   * A separate array rather than prepended rows: the keyset cursor describes a
   * position in the sorted list, and a pinned row inside `items` would make the
   * next page start from that row's timestamp instead of the list's.
   */
  pinned?: WaConversation[];
  /** -1 when paging by cursor: the count is only computed for the first page. */
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasMore: boolean;
  /** Feed back as `cursor` to fetch the next page. Null when this page is empty. */
  nextCursor?: string | null;
  /** The ordering this page was built under; the cursor is only valid for it. */
  sort?: 'recent' | 'oldest' | 'waiting';
}

export interface WaChannel {
  id: string;
  phoneNumberId: string;
  wabaId: string;
  displayPhone: string;
  displayName: string | null;
  /** This number's own WhatsApp username, and Meta's status for it */
  username?: string | null;
  usernameStatus?: 'approved' | 'reserved' | 'deleted' | string | null;
  usernameCheckedAt?: string | null;
  isActive: boolean;
  isDefault: boolean;
  messagingTier: string | null;
  qualityRating: string;
  /**
   * Whether this number has its OWN access token. The token itself is never
   * returned — false means it sends with META_WHATSAPP_TOKEN.
   */
  hasToken: boolean;
  tokenUpdatedAt: string | null;
  /**
   * What Meta's `debug_token` says about the credential, refreshed by the
   * channel-health cron and by Test connections. `tokenExpiresAt` null with
   * `tokenValid` true is a never-expiring system-user token — the only kind that
   * should be in production. Anything with a date is a user token that will
   * silently stop every send on the day it lapses.
   */
  tokenExpiresAt?: string | null;
  tokenScopes?: string[];
  tokenValid?: boolean | null;
  tokenCheckedAt?: string | null;
  /** When the number was last registered with Meta, and its PIN last rotated. */
  registeredAt?: string | null;
  pinUpdatedAt?: string | null;
  /** Catalog bound to this number — required to send a product message. */
  catalogId?: string | null;
  /**
   * Meta's own send eligibility (`health_status`): AVAILABLE | LIMITED | BLOCKED.
   * Independent of the quality rating — Meta answers GREEN right up until it
   * refuses the send.
   */
  healthStatus?: string | null;
  healthEntities?: WaHealthEntity[] | null;
  healthCheckedAt?: string | null;
  /** The business portfolio's messaging limit: TIER_250 … TIER_UNLIMITED */
  messagingLimit?: string | null;
  /** Display name review state, and a requested change under review */
  nameStatus?: string | null;
  newDisplayName?: string | null;
  newNameStatus?: string | null;
  nameRejectionReason?: string | null;
  nameDecisionAt?: string | null;
  /** Official Business Account (blue tick) request status */
  obaStatus?: string | null;
  obaCheckedAt?: string | null;
  /** What Meta holds for the Flows encryption key (see WaFlowKeyHealth) */
  flowKeyStatus?: string | null;
  flowKeyCheckedAt?: string | null;
  /** Marketing Messages API onboarding, and marketing blocked on the ordinary endpoint */
  mmOnboardingStatus?: string | null;
  mmCloudApiMarketingDisabled?: boolean | null;
  mmCheckedAt?: string | null;
}

/** One entity in Meta's send-eligibility tree (the number, its WABA, the business). */
export interface WaHealthEntity {
  /** PHONE_NUMBER | WABA | BUSINESS | MESSAGE_TEMPLATE. */
  type: string;
  id: string | null;
  /** AVAILABLE | LIMITED | BLOCKED. */
  canSend: string;
  errors: Array<{ code: number | null; description: string; solution: string | null }>;
}

export interface WaHealthStatus {
  /** Did Meta answer at all — false means the CHECK failed, not that sending is blocked. */
  available: boolean;
  canSend: string | null;
  entities: WaHealthEntity[];
  checkedAt: string | null;
  error?: string;
}

export interface WaTokenHealth {
  /** Did `debug_token` answer at all. */
  ok: boolean;
  /** Meta's own verdict. False means every send is already failing with OAuth 190. */
  valid: boolean;
  /** Null for a never-expiring system-user token. */
  expiresAt: string | null;
  daysRemaining: number | null;
  scopes: string[];
  checkedAt: string | null;
  error?: string;
}

/**
 * Meta's customer-facing profile for a connected number — everything a customer
 * sees when they tap the business name in WhatsApp.
 */
/** The number's own WhatsApp username, as Meta last reported it */
export interface WaBusinessUsername {
  channelId: string;
  /** Without the @ */
  username: string | null;
  /** approved: live. reserved: held for the number until its display name is approved. */
  status: 'approved' | 'reserved' | 'deleted' | string | null;
  checkedAt: string | null;
}

export interface WaBusinessProfile {
  about: string | null;
  address: string | null;
  description: string | null;
  email: string | null;
  profilePictureUrl: string | null;
  websites: string[];
  vertical: string | null;
}

/** Meta's fixed industry list for the profile category. */
export const WA_PROFILE_VERTICALS = [
  'UNDEFINED',
  'OTHER',
  'AUTO',
  'BEAUTY',
  'APPAREL',
  'EDU',
  'ENTERTAIN',
  'EVENT_PLAN',
  'FINANCE',
  'GROCERY',
  'GOVT',
  'HOTEL',
  'HEALTH',
  'NONPROFIT',
  'PROF_SERVICES',
  'RETAIL',
  'TRAVEL',
  'RESTAURANT',
  'NOT_A_BIZ',
] as const;

/** Cart / catalog state for a number, plus the catalogs it can be bound to. */
/**
 * Meta's native conversational components for the number.
 *
 * `enableWelcomeMessage` asks Meta to notify us the moment a customer opens the
 * thread; `prompts` are the ice breakers shown on an empty chat; `commands` are
 * the slash-commands the composer offers. All three are what the customer sees
 * BEFORE they have written anything, which is the gap the in-thread greeting and
 * FAQ menu cannot fill.
 */
export interface WaConversationalAutomation {
  enableWelcomeMessage: boolean;
  prompts: string[];
  commands: Array<{ name: string; description: string }>;
}

/** Meta's own caps on the conversational-automation edge. */
export const WA_ICE_BREAKER_MAX = 4;
export const WA_ICE_BREAKER_TEXT_MAX = 80;
export const WA_COMMAND_MAX = 30;
export const WA_COMMAND_NAME_MAX = 32;
export const WA_COMMAND_DESCRIPTION_MAX = 256;

export interface WaCommerceSettings {
  isCartEnabled: boolean;
  isCatalogVisible: boolean;
  catalogId: string | null;
  catalogs: Array<{ id: string; name: string }>;
}

/** Result of a per-channel connection test against Meta. */
export interface WaChannelTestResult {
  ok: boolean;
  /** True when the test ran with META_WHATSAPP_TOKEN rather than a per-channel one. */
  usingEnvToken: boolean;
  displayPhone?: string;
  displayName?: string | null;
  qualityRating?: string;
  /**
   * A number that answers today is not a number that will still be sending next
   * week, so the test reports the credential's expiry and Meta's eligibility
   * verdict alongside the reachability it was originally asked about.
   */
  token?: WaTokenHealth;
  health?: WaHealthStatus;
  error?: string;
}

export type WaTemplateCategory = 'MARKETING' | 'UTILITY' | 'AUTHENTICATION';
export type WaTemplateStatus =
  | 'LOCAL'
  | 'DRAFT'
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'PAUSED'
  | 'DISABLED'
  | 'IN_APPEAL';
export type WaTemplateQuality = 'GREEN' | 'YELLOW' | 'RED' | 'UNKNOWN';

/** The Templates page's two lists: what Hire Adda sends itself, and everything else */
export type WaTemplateKind = 'platform' | 'other';

export interface WaTemplate {
  id: string;
  metaId: string | null;
  name: string;
  language: string;
  category: WaTemplateCategory;
  status: WaTemplateStatus;
  quality: WaTemplateQuality;
  components: unknown;
  variableSample?: unknown;
  rejectionReason: string | null;
  lastSyncedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /**
   * Hire Adda sends this one itself (a code, an alert, an account notice). It can
   * be looked at and copied; the server refuses to edit or delete it.
   */
  platform?: boolean;
}

/**
 * One entry of Meta's pre-approved template library.
 *
 * A template created from one of these is approved instantly, so it is the
 * fastest route to a working template on a fresh WABA. The content is Meta's;
 * only the name, the language and the button inputs are ours.
 */
export interface WaLibraryTemplate {
  id?: string;
  name: string;
  language?: string;
  category?: string;
  header?: string;
  body?: string;
  footer?: string;
  buttons?: Array<{ type?: string; text?: string; url?: string; phone_number?: string }>;
  body_params?: string[];
  topic?: string;
  usecase?: string;
  industry?: string[];
}

export interface WaTemplatesPage {
  items: WaTemplate[];
  total: number;
  /** How many match the filters in each list, whichever one is open */
  counts?: Record<WaTemplateKind, number>;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * Where a contact's consent came from, as the writers actually store it.
 *
 * Encrypted at rest and decrypted on every backend read path, so the drawer gets
 * the original object. Modelled rather than left as `unknown` because it is the
 * evidence an operator has to be able to read out during a Meta quality review
 * or a DPDP grievance — `at` and `source` are the answer to "when, and by what
 * route?".
 */
/**
 * One entry in a contact's consent history.
 *
 * Distinct from the consent COLUMNS on the contact, which are a mutable
 * projection — a re-opt-in nulls the opt-out date. Only the log can answer
 * "have they asked us to stop before?".
 */
export interface WaConsentEvent {
  id: string;
  contactId: string;
  type: string;
  source: string | null;
  campaignId: string | null;
  /** Provenance, decrypted server-side. */
  evidence?: WaConsentEvidence | null;
  createdAt: string;
}

export type WaConsentEvidence =
  | {
      /** Click-to-WhatsApp: the customer arrived from an ad or post. */
      source: 'ctwa';
      at?: string;
      referral?: unknown;
      [key: string]: unknown;
    }
  | {
      source: 'import' | 'reply' | 'manual' | 'bulk' | 'api' | 'form' | 'meta_preference';
      at?: string;
      ip?: string;
      [key: string]: unknown;
    }
  | { source?: undefined; [key: string]: unknown };

export interface WaContact {
  id: string;
  /** Null only when Meta withholds it: see WaContactLite */
  phone: string | null;
  waUserId?: string | null;
  waParentUserId?: string | null;
  waUsername?: string | null;
  waId: string | null;
  name: string | null;
  userId: string | null;
  optInStatus: WaOptInStatus;
  optInAt: string | null;
  optInSource: string | null;
  optOutAt: string | null;
  /** reply | meta_preference | manual | bulk — kept apart from optInSource. */
  optOutSource?: string | null;
  tags: string[];
  attributes?: Record<string, unknown> | null;
  /** Lead score: the points scoring rules (and people) gave */
  score?: number;
  scoreUpdatedAt?: string | null;
  lastInboundAt: string | null;
  lastOutboundAt: string | null;
  lastMarketingAt: string | null;
  /** When Meta last refused a marketing message to this contact, and why. */
  marketingRefusedAt?: string | null;
  marketingRefusedCode?: string | null;
  consentEvidence?: WaConsentEvidence | null;
  isBlocked: boolean;
  /**
   * When Meta CONFIRMED the block, and what it said if it refused.
   *
   * `isBlocked` on its own only ever stopped our own outbound. These two say
   * whether Meta is also refusing the contact's INBOUND messages — the half that
   * actually stops a spammer or harasser reaching the inbox.
   */
  blockSyncedAt?: string | null;
  blockSyncError?: string | null;
  /**
   * On the global do-not-contact list.
   *
   * Suppression lives in its own table keyed by phone, so the contact row said
   * nothing about it: a suppressed person still showed a green OPTED IN badge
   * while every send to them came back FAILED with 131050. Resolved per page
   * from the suppression table itself, so it cannot lag behind.
   */
  suppressed?: boolean;
  /** Mirror of the same fact on the row; `suppressed` is the authoritative one. */
  suppressedAt?: string | null;
  /** Set on the losing row of a merge — it points at the surviving contact. */
  mergedIntoId?: string | null;
  mergedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** One contact inside a possible-duplicate group. */
export interface WaDuplicateContact {
  id: string;
  phone: string | null;
  waUserId?: string | null;
  waUsername?: string | null;
  name: string | null;
  optInStatus: WaOptInStatus;
  tags: string[];
  lastInboundAt: string | null;
  createdAt: string;
  /** Messages held by this row — the cue for which copy to keep. */
  messageCount: number;
}

/**
 * Contacts that are probably the same person, keyed on their last nine digits.
 *
 * Phone is the sole identity, so a number stored before country-code prefixing
 * existed (or an inbound wa_id that differs from the stored phone) produces two
 * rows, each with its own conversation history and its own consent state.
 */
export interface WaDuplicateGroup {
  key: string;
  contacts: WaDuplicateContact[];
}

/** What a merge moved. */
export interface WaMergeResult {
  survivorId: string;
  mergedId: string;
  conversationsMoved: number;
  conversationsFolded: number;
  messagesMoved: number;
  campaignRecipientsMoved: number;
  campaignRecipientsDropped: number;
  /** True when the survivor came out OPTED_OUT because the merged row was. */
  consentTightened: boolean;
}

export type WaImportJobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';

/**
 * One bulk contact import. The endpoint answers with this rather than the
 * outcome: the work runs on a queue, and the modal polls this row for progress.
 */
export interface WaImportJob {
  id: string;
  status: WaImportJobStatus;
  total: number;
  processed: number;
  created: number;
  updated: number;
  /** Rows dropped for an unusable phone number. */
  skipped: number;
  /** Rows matching a contact who had explicitly opted out. Consent preserved. */
  skippedOptedOut: number;
  /** Rows naming a phone number already seen earlier in the same file. */
  duplicates: number;
  optIn: boolean;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
}

export interface WaContactsPage {
  items: WaContact[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * A platform User account reachable on WhatsApp. `resolvedNumber` prioritises
 * the profile WhatsApp number, falling back to the account mobile number
 * (`numberSource` says which). `contactId`/`conversationId` are set when a
 * WhatsApp contact/conversation already exists for this user.
 */
export interface WaPlatformUser {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  role: 'CANDIDATE' | 'EMPLOYER' | 'ADMIN' | 'SUPER_ADMIN';
  mobileNumber: string | null;
  whatsappNumber: string | null;
  isWhatsappVerified: boolean;
  resolvedNumber: string;
  numberSource: 'whatsapp' | 'mobile';
  contactId: string | null;
  conversationId: string | null;
}

export interface WaPlatformUsersPage {
  items: WaPlatformUser[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export type WaCampaignStatus =
  | 'DRAFT'
  | 'SCHEDULED'
  | 'QUEUED'
  | 'RUNNING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';
export type WaCampaignRecipientStatus =
  | 'PENDING'
  | 'SENT'
  | 'DELIVERED'
  | 'READ'
  | 'FAILED'
  | 'SKIPPED'
  /** In the campaign's control group: never sent (lift) */
  | 'HELD_OUT';

/** A reusable campaign blueprint (template + audience + settings). */
export interface WaCampaignTemplate {
  id: string;
  name: string;
  description: string | null;
  templateId: string;
  audienceType: string | null;
  type: string;
  isAbTest: boolean;
  recurrenceDays: number | null;
  createdAt: string;
}

export interface WaCampaign {
  id: string;
  name: string;
  description: string | null;
  channelId: string;
  templateId: string;
  status: WaCampaignStatus;
  audienceType: string;
  audienceFilter?: unknown;
  /** The saved segment the audience came from, when it came from one. */
  segmentId?: string | null;
  variableMapping?: unknown;
  scheduledAt: string | null;
  /** Hold sends (and drip steps) outside the configured business hours. */
  respectBusinessHours?: boolean;
  /** A plain broadcast: the share held back as a control group, and each person at their best hour */
  holdoutPercent?: number | null;
  sendTimeOptimization?: boolean;
  /** Approval of a large broadcast */
  approvalStatus?: 'pending' | 'approved' | 'rejected' | null;
  approvalRequestedBy?: string | null;
  approvalRequestedAt?: string | null;
  approvalAudience?: number | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  approvalNote?: string | null;
  batchSize: number;
  throttlePerSec: number;
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  skippedCount: number;
  estimatedCostPaise: number | null;
  type: 'BROADCAST' | 'SEQUENCE';
  repliedCount: number;
  convertedCount: number;
  actualCostPaise: number | null;
  /** How many of its sends went through each endpoint (the campaign page only) */
  sentVia?: { marketingMessages: number; cloudApi: number };
  isAbTest?: boolean;
  /** Launch to this % of the audience only, holding the rest back for the winner. */
  abTestSamplePct?: number | null;
  /** The rate the winner is judged on: 'delivered' | 'read' | 'replied'. */
  abTestMetric?: WaAbMetric | null;
  winnerVariantId?: string | null;
  abTestDecidedAt?: string | null;
  /** Soft-archived campaigns are hidden from the default list. */
  archivedAt?: string | null;
  recurrenceDays?: number | null;
  nextRunAt?: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  template?: { name: string; language?: string; category: string; status?: string };
  /**
   * The campaign-wide send parameters. Returned by GET /campaigns/:id and
   * declared here so the editor can read them back — without it, opening a
   * campaign for editing started from blank header media, coupon code, offer
   * expiry and product SKUs, and saving would then wipe what was there.
   */
  templateParams?: WaCampaignTemplateParams | null;
}

export interface WaCampaignsPage {
  items: WaCampaign[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface WaCampaignRecipient {
  id: string;
  status: WaCampaignRecipientStatus;
  wamid: string | null;
  errorCode: string | null;
  sentAt: string | null;
  /** First time this recipient opened a tracked link from the campaign. */
  clickedAt: string | null;
  createdAt: string;
  contact: { phone: string; name: string | null };
}

export interface WaRecipientsPage {
  items: WaCampaignRecipient[];
  /**
   * Only sent when it was cheap to answer — the campaign's own counter when the
   * list is unfiltered, one count for the first page when it is filtered. null
   * on a follow-on page means "unchanged", not "zero": counting a filtered
   * half-million-row campaign per page is the scan this paging exists to avoid.
   */
  total: number | null;
  limit: number;
  /** Pass back as `cursor` for the next page; null when this is the last one. */
  nextCursor: string | null;
}

export interface WaAnalyticsOverview {
  contacts: { total: number; optedIn: number; optedOut: number; blocked: number };
  conversations: { total: number; open: number };
  messages: {
    inbound: number;
    outbound: number;
    delivered: number;
    read: number;
    failed: number;
    deliveryRate: number;
    readRate: number;
    failRate: number;
  };
  templates: Array<{ status: string; count: number }>;
  campaigns: Array<{ status: string; count: number }>;
  channel: {
    displayPhone: string;
    qualityRating: string;
    messagingTier: string | null;
    isActive: boolean;
  } | null;
  bridge: { enabled: boolean };
  /**
   * The same five counts over the immediately preceding window, for the
   * period-over-period delta. null when no window was requested — a lifetime
   * total has nothing to compare against.
   */
  previousMessages: {
    inbound: number;
    outbound: number;
    delivered: number;
    read: number;
    failed: number;
  } | null;
  /** Echoes the window actually applied; `days: null` means lifetime. */
  window: { days: number | null; since: string | null };
  /** IANA zone every daily/hourly bucket on this dashboard is cut in. */
  tz: string;
}

export interface WaTimeSeriesPoint {
  date: string;
  inbound: number;
  outbound: number;
  delivered: number;
  read: number;
  failed: number;
}

export interface WaSlaMetrics {
  avgFirstResponseMins: number | null;
  avgResolutionMins: number | null;
  openCount: number;
  resolvedCount: number;
}

export interface WaAgentProductivity {
  userId: string;
  name: string;
  messagesSent: number;
  conversationsAssigned: number;
  /** Conversations this agent moved to RESOLVED inside the selected window. */
  conversationsResolved: number;
  /** Mean minutes to an agent reply, over every response on this agent's threads. */
  avgResponseMins: number | null;
  /** Median response time, in minutes. */
  p50ResponseMins: number | null;
  /** 90th-percentile response time, in minutes — the tail an SLA is written against. */
  p90ResponseMins: number | null;
  /** Mean minutes from the start of the current episode to resolution. */
  avgResolutionMins: number | null;
  /** Mean CSAT score (1-5) over this agent's rated conversations. */
  csatAvg: number | null;
  /** How many were rated — an average over two ratings is not a number. */
  csatCount: number;
}

export interface WaMetaRateRow {
  category: string;
  volume: number;
  costMinor: number;
  /** Meta's own cost ÷ volume, in minor units. null when volume is 0. */
  observedRateMinor: number | null;
  /** What the WHATSAPP_PRICE_*_PAISE constant claims for the same category. */
  estimatedRatePaise: number;
  /** (observed − estimated) / estimated, as a percentage. null when unknown. */
  variancePct: number | null;
}

/** Meta's authoritative billed figures, and how far our estimate is from them. */
export interface WaMetaCostReconciliation {
  available: boolean;
  currency: string | null;
  /** false when Meta bills this WABA in a currency our ₹ estimates cannot be compared with. */
  estimateComparable: boolean;
  lastSyncedAt: string | null;
  totalCostMinor: number;
  totalVolume: number;
  conversationCount: number;
  conversationCostMinor: number;
  byCategory: WaMetaRateRow[];
}

export interface WaCostSummary {
  /**
   * Meta's per-message amounts rounded to whole minor units. null when Meta
   * never reported a price on the status webhook (the usual case).
   *
   * Meta quotes 4-6 decimals (0.0383), so this rounds to 4 and is several
   * percent out per message — `totalActualCostAmount` is the exact figure.
   */
  totalActualCostPaise: number | null;
  /** The same total from the exact per-message decimals. */
  totalActualCostAmount?: string | null;
  /**
   * The currency Meta billed in, or 'MIXED' when the window spans more than
   * one. null when nothing reported a currency.
   */
  actualCurrency?: string | null;
  /**
   * Whether the actual figure is in the same currency as the ₹ estimate. false
   * means the two are different units and must not be compared or shown under
   * one symbol.
   */
  actualComparable?: boolean;
  totalEstimatedCostPaise: number;
  campaignCount: number;
  byCategory: Array<{ category: string; costPaise: number }>;
  meta: WaMetaCostReconciliation;
}

export interface WaOptOutPoint {
  date: string;
  /** Opt-OUT events on this day. */
  count: number;
  /** Opt-IN events the same day, so churn can be read against recovery. */
  optIns: number;
}

export interface WaOptOutCampaignRow {
  campaignId: string;
  name: string;
  optOuts: number;
  delivered: number;
  /** Opt-outs per 1,000 delivered messages. */
  ratePer1000: number;
}

export interface WaOptOutSummary {
  optOuts: number;
  optIns: number;
  delivered: number;
  ratePer1000: number;
  byCampaign: WaOptOutCampaignRow[];
  unattributed: number;
}

export interface WaClickPoint {
  date: string;
  clicks: number;
  uniqueClickers: number;
}

/** One click-to-WhatsApp ad source and what it produced. */
export interface WaCtwaRow {
  sourceId: string | null;
  sourceType: string | null;
  headline: string | null;
  contacts: number;
  conversations: number;
  /** Wrote again after the message the ad opened with */
  chatted?: number;
  /** Submitted a WhatsApp Flow form */
  forms?: number;
  /** Bought: a recorded conversion or an order in the chat */
  buyers?: number;
  conversions: number;
  conversionValuePaise: number;
}

export interface WaCtwaReport {
  totalContacts: number;
  rows: WaCtwaRow[];
}

/**
 * One saved segment's performance, as `/analytics/segments` returns it.
 *
 * Membership is resolved as of NOW through the same predicate the campaign
 * audience resolver uses, so `contacts` is the audience a launch would reach —
 * not a frozen cohort. Churn is attributed through the campaigns sent to the
 * segment, because opting out is what removes somebody from one.
 */
export interface WaSegmentPerformanceRow {
  segmentId: string;
  name: string;
  contacts: number;
  inbound: number;
  outbound: number;
  /** DELIVERED ∪ READ — already includes every read message. */
  delivered: number;
  read: number;
  failed: number;
  deliveryRate: number;
  readRate: number;
  failRate: number;
  costPaise: number;
  conversions: number;
  conversionValuePaise: number;
  campaigns: number;
  campaignDelivered: number;
  optOuts: number;
  optOutsPer1000: number;
}

/** Campaign outcomes grouped by how the audience was chosen. */
export interface WaAudienceTypeRow {
  audienceType: string;
  campaigns: number;
  recipients: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  deliveryRate: number;
  readRate: number;
  failRate: number;
}

export interface WaSegmentPerformance {
  window: { days: number | null };
  rows: WaSegmentPerformanceRow[];
  totalSegments: number;
  /** true when more segments exist than the report compares. */
  truncated: boolean;
  byAudienceType: WaAudienceTypeRow[];
}

/** One acquisition month followed through the funnel (`/analytics/cohorts`). */
export interface WaCohortRow {
  /** First day of the month, YYYY-MM-DD in the reporting timezone. */
  month: string;
  contacts: number;
  optedIn: number;
  optedOut: number;
  replied: number;
  activeLast30: number;
  inbound: number;
  outbound: number;
  conversions: number;
  conversionValuePaise: number;
  replyRate: number;
  retentionRate: number;
  churnRate: number;
}

export interface WaCohortReport {
  months: number;
  tz: string;
  rows: WaCohortRow[];
}

/** One of our files an automatic reply sends (uploaded under its editor's path). */
export interface WaStoredFile {
  key: string;
  mime: string;
  filename: string;
  size: number;
}

export type WaReplyMediaKind = 'image' | 'video' | 'audio' | 'document' | 'sticker';

/** An interactive message as an automatic reply keeps it (its media may be our files). */
export interface WaStoredInteractive {
  kind:
    | 'button'
    | 'list'
    | 'cta_url'
    | 'flow'
    | 'product'
    | 'product_list'
    | 'location_request_message'
    | 'address_message'
    | 'carousel'
    | 'product_carousel'
    | 'catalog_message';
  bodyText: string;
  header?: {
    type: 'text' | 'image' | 'video' | 'document';
    text?: string;
    link?: string;
    id?: string;
    filename?: string;
    file?: WaStoredFile;
  };
  footerText?: string;
  cards?: Array<{
    header: { type: 'image' | 'video'; link?: string; id?: string; file?: WaStoredFile };
    body?: string;
    buttons?: Array<{ id: string; title: string }>;
    cta?: { text: string; url: string };
  }>;
  carouselProductIds?: string[];
  thumbnailRetailerId?: string;
  addressCountry?: 'IN' | 'SG';
  buttons?: Array<{ id: string; title: string }>;
  listButton?: string;
  sections?: Array<{
    title?: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }>;
  ctaText?: string;
  ctaUrl?: string;
  flowId?: string;
  flowCta?: string;
  flowAction?: 'navigate' | 'data_exchange';
  flowScreen?: string;
  catalogId?: string;
  productRetailerId?: string;
  productSections?: Array<{ title?: string; productRetailerIds: string[] }>;
  headerText?: string;
}

/**
 * Any WhatsApp message, as an automatic reply holds it: the welcome and away
 * messages, FAQ answers, saved replies, keyword rule replies and bot steps.
 */
export type WaReplyContent =
  | { type: 'text'; text: string }
  | {
      type: 'media';
      kind: WaReplyMediaKind;
      file?: WaStoredFile;
      link?: string;
      caption?: string;
      filename?: string;
    }
  | { type: 'interactive'; interactive: WaStoredInteractive }
  | { type: 'location'; latitude: number; longitude: number; name?: string; address?: string }
  | { type: 'contacts'; contacts: Array<Record<string, unknown>> }
  | { type: 'template'; templateId: string; variables?: string[] };

/** Where an automatic reply's file is uploaded: under its own editor's path. */
export type WaAutoMediaArea =
  | 'settings'
  | 'faqs'
  | 'canned-replies'
  | 'keyword-rules'
  | 'bot-flows'
  | 'automations'
  | 'media-library';

export interface WaCannedReply {
  id: string;
  title: string;
  text: string;
  /** The whole message when it is more than text (a photo, buttons...) */
  content?: WaReplyContent | null;
  /** Typed after "/" in the composer to pick it ("thanks" for /thanks) */
  shortcut?: string | null;
  createdAt: string;
}

export interface WaFaq {
  id: string;
  question: string;
  answer: string;
  /** The whole answer when it is more than text */
  answerContent?: WaReplyContent | null;
  order: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A header above an interactive prompt: a title, or an image / video / document. */
export interface WaInteractiveHeader {
  type: 'text' | 'image' | 'video' | 'document';
  text?: string;
  /** Public URL for a media header — or `id` for something already uploaded. */
  link?: string;
  id?: string;
  filename?: string;
}

/** One card of a media carousel */
export interface WaCarouselCardInput {
  header: { type: 'image' | 'video'; link?: string; id?: string };
  /** Caption under the photo, at most 160 characters */
  body?: string;
  /** Quick-reply buttons (at most 2, the same number on every card) ... */
  buttons?: Array<{ id: string; title: string }>;
  /** ... or one link button on every card */
  cta?: { text: string; url: string };
}

export interface WaInteractiveInput {
  kind:
    | 'button'
    | 'list'
    | 'cta_url'
    | 'flow'
    | 'product'
    | 'product_list'
    // Meta's two collection prompts. The first gets a customer's location with
    // one tap; the second collects a structured India/Singapore delivery address
    // instead of free text an agent has to re-key.
    | 'location_request_message'
    | 'address_message'
    // Swipeable cards, each a photo or video with a caption and buttons
    | 'carousel'
    // Swipeable cards of catalogue products
    | 'product_carousel'
    // The whole catalogue behind one "View catalog" button
    | 'catalog_message';
  bodyText: string;
  /** Media carousel cards (kind === 'carousel'): 2 to 10, the same buttons on each */
  cards?: WaCarouselCardInput[];
  /** Product carousel (kind === 'product_carousel'): 2 to 10 retailer ids */
  carouselProductIds?: string[];
  /** Catalog message (kind === 'catalog_message'): the product whose image fronts it */
  thumbnailRetailerId?: string;
  /**
   * Header above the prompt. Meta forbids one on the collection prompts and on a
   * single-product message, and allows only a text header on a list.
   */
  header?: WaInteractiveHeader;
  /** ISO country for an address_message; Meta supports IN and SG only. */
  addressCountry?: 'IN' | 'SG';
  buttons?: Array<{ id: string; title: string }>;
  listButton?: string;
  sections?: Array<{
    title?: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }>;
  ctaText?: string;
  ctaUrl?: string;
  // WhatsApp Flows (kind === 'flow'). The send path has always accepted these
  // (whatsapp-send.service.ts InteractiveInput) — the type stopped short of
  // 'flow', so the composer could not reach Meta's own form mechanism at all.
  /** Meta flow id (WaFlow.metaId), NOT our row id. */
  flowId?: string;
  /** Label on the button that opens the flow. */
  flowCta?: string;
  /** Correlates the submission back to this send; generated per message. */
  flowToken?: string;
  /** 'navigate' (static flow) | 'data_exchange' (endpoint-backed flow). */
  flowAction?: 'navigate' | 'data_exchange';
  /** Initial screen id — only meaningful for 'navigate'. */
  flowScreen?: string;
  /** Data handed to the initial screen. */
  flowActionPayload?: Record<string, unknown>;
  // Commerce (kind === 'product' | 'product_list'). `catalogId` is optional —
  // omitted, the backend uses the catalog bound to the sending number.
  catalogId?: string;
  /** Single-product message: the item's retailer id from the catalog. */
  productRetailerId?: string;
  /** Multi-product message: up to 30 items across up to 10 sections. */
  productSections?: Array<{ title?: string; productRetailerIds: string[] }>;
  /** Header text — Meta requires one on a multi-product message. */
  headerText?: string;
  footerText?: string;
  /** WAMID this prompt quotes, when sent from the reply banner. */
  contextWamid?: string;
}

export interface WaTemplateAnalytics {
  /** null = all time. Echoed back so the UI can label the window it is showing. */
  days?: number | null;
  language?: string;
  template: {
    id: string;
    name: string;
    language: string;
    category: WaTemplateCategory;
    status: WaTemplateStatus;
    quality: WaTemplateQuality;
    rejectionReason: string | null;
  };
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  deliveryRate: number;
  readRate: number;
}

/** One mapped {{n}} that resolves to nothing for part of the audience. */
export interface WaBlankVariable {
  /** 1-based placeholder position, i.e. `{{index}}` in the template body. */
  index: number;
  token: string;
  blankCount: number;
}

export interface WaAudiencePreview {
  count: number;
  estimatedCostPaise: number;
  /** Meta daily unique-recipient cap; null when the tier imposes none we can read. */
  tierLimit?: number | null;
  uniqueSentLast24h?: number;
  exceedsTier?: boolean;
  /**
   * Pre-launch personalisation check. Meta rejects an empty template parameter
   * and fails the WHOLE message, so a `{{name}}` mapping over an audience of
   * mostly nameless imported contacts hard-fails most of the send — this says so
   * before the money is spent.
   */
  blankVariables?: WaBlankVariable[];
}

/**
 * Meta's own answer to 'may this campaign send at all?', asked before Launch.
 *
 * An ineligible number and a paused template both report a perfectly normal
 * quality rating right up to the moment the send is refused, so without this the
 * first sign of either was a materialized audience and a screen of FAILED
 * recipients.
 */
export interface WaCampaignPreflight {
  /** AVAILABLE | LIMITED | BLOCKED, or null when neither check could be made. */
  canSend: string | null;
  /** True when at least one of the two checks answered. */
  checked: boolean;
  /** Only the entities that are NOT free to send — the actionable part. */
  blockers: WaHealthEntity[];
  errors: string[];
}

export interface WaSettings {
  id: string;
  businessHours: unknown;
  awayMessage: string | null;
  welcomeMessage: string | null;
  /** The whole message when it is more than text */
  awayContent?: WaReplyContent | null;
  welcomeContent?: WaReplyContent | null;
  autoReplyEnabled: boolean;
  awayMode: boolean;
  marketingCapPer24h: number;
  retentionDays: number | null;
  optOutKeywords: string[];
  optInKeywords?: string[];
  /**
   * Minutes one away auto-reply silences the next on the same thread. Was a
   * hardcoded 30 in the engine — invisible and untunable, which is far too long
   * for a busy desk and far too short for a number staffed once a week.
   */
  awayDebounceMinutes?: number;
  /** Sent to a customer whose message opted them out; blank sends nothing. */
  optOutConfirmationMessage?: string | null;
  /** The whole confirmation when it is more than text: any message but a template */
  optOutConfirmationContent?: WaReplyContent | null;
  faqMenuEnabled: boolean;
  faqTriggerKeywords: string[];
  /** Sent when a customer taps an FAQ row that has since been retired. */
  faqFallbackMessage?: string | null;
  /** The whole retired-topic reply when it is more than text */
  faqFallbackContent?: WaReplyContent | null;
  /** Routing: chats nobody handles go to an agent */
  autoAssignEnabled?: boolean;
  /** new_chat: every new chat; needs_human: when nothing automatic answered, or a hand-off */
  autoAssignTrigger?: 'new_chat' | 'needs_human';
  autoAssignOnlineOnly?: boolean;
  /** SLA targets in minutes (null = none) */
  slaFirstResponseMinutes?: number | null;
  slaNextResponseMinutes?: number | null;
  slaWarnPercent?: number;
  slaBusinessHoursOnly?: boolean;
  slaReassignOnBreach?: boolean;
  /** A rating at or under this (1-5) alerts the managers; null = off */
  csatAlertMax?: number | null;
  /** Lead score: points older than this many days stop counting (null = never) */
  scoreWindowDays?: number | null;
  /** The free assistant: answer with a clearly matching FAQ, at this confidence (percent) */
  assistFaqAnswer?: boolean;
  assistFaqMinConfidence?: number;
  /** Tag contacts `intent:<key>` with what they ask about */
  assistAutoTag?: boolean;
  /** A summary note when the bot hands a chat to a person */
  assistHandoffNote?: boolean;
  /** The assistant hands a chat to a person: never, when asked, or also when no FAQ answers */
  assistHandoff?: 'off' | 'asked' | 'unanswered';
  /** What the customer is told when handed over (none = nothing) */
  assistHandoffReply?: string | null;
  /** The operator's own topics, and words added to the built-in ones */
  assistIntents?: Array<{ key: string; label?: string; keywords: string[] }> | null;
  /** Campaigns reaching more people than this need someone else's approval (null = off) */
  campaignApprovalAbove?: number | null;
  /** Email a Hire Adda user the message WhatsApp could not deliver */
  fallbackEmailEnabled?: boolean;
  updatedAt: string;
}

/**
 * How a rule's keyword is compared against an inbound message. `substring` and
 * `regex` were implemented by the engine and documented on the model all along,
 * but were missing from the API enum and from this union, so the console could
 * neither offer nor display them.
 *
 * `contains` is word-boundary aware ("no" does not fire on "notes");
 * `substring` is the older permissive behaviour, kept as an explicit choice.
 */
export type WaMatchType = 'exact' | 'contains' | 'starts' | 'substring' | 'regex';

export interface WaKeywordRule {
  id: string;
  name: string;
  match: string;
  matchType: WaMatchType;
  replyText: string | null;
  /** The whole reply when it is more than text (a photo, buttons, a location...) */
  replyContent?: WaReplyContent | null;
  replyTemplateId: string | null;
  /** {{n}} values for replyTemplateId; replies used to send none. */
  replyVariables?: string[] | null;
  /**
   * What a match DOES. 'reply' answers the customer; 'handoff' routes the thread
   * to a human — a rule could only ever say something, so "talk to a human" got a
   * canned sentence and escalated to nobody.
   */
  action?: 'reply' | 'handoff';
  /** The admin user (id) the thread is assigned to on handoff. */
  handoffAssignee?: string | null;
  /** Triage label to apply on handoff. */
  handoffLabel?: string | null;
  /** Status to move the conversation into on handoff. */
  handoffStatus?: 'OPEN' | 'PENDING' | null;
  isActive: boolean;
  priority: number;
  createdAt: string;
}

export interface WaNote {
  id: string;
  conversationId: string;
  /** The contact this note is about; null on rows written before the column. */
  contactId?: string | null;
  authorId: string | null;
  body: string;
  /** The admins (user ids) named with @handle in the body, resolved against the staff roster. */
  mentions?: string[];
  createdAt: string;
}

export interface WaSequenceStep {
  id?: string;
  stepOrder: number;
  templateId: string;
  delayHours: number;
  /** `clicked` / `no_click`: one of the campaign's tracked links, so far */
  condition: 'any' | 'no_reply' | 'replied' | 'clicked' | 'no_click';
  /** Per-step {{n}} mapping, resolved per recipient at send time. */
  variableMapping?: string[];
}

export interface WaCampaignVariant {
  id?: string;
  campaignId?: string;
  label: string;
  templateId: string;
  weight: number;
  sentCount?: number;
  deliveredCount?: number;
  readCount?: number;
  repliedCount?: number;
}

/** The rate an A/B test can be decided on. */
export type WaAbMetric = 'delivered' | 'read' | 'replied';

/** One variant's measured performance, as the A/B panel renders it. */
export interface WaAbVariantStat {
  id: string;
  label: string;
  templateId: string;
  weight: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  repliedCount: number;
  /** The decision metric over this variant's sends, 0-1; null when nothing sent. */
  rate: number | null;
  /** Percentage-point difference against the best OTHER variant. */
  liftPct: number | null;
  /** Two-proportion z against the best other variant. */
  z: number | null;
  /** True when the gap clears 95% two-sided — i.e. it is not just noise. */
  significant: boolean;
  isWinner: boolean;
}

/** Everything the A/B panel needs to decide a test and act on it. */
export interface WaAbTestReport {
  metric: WaAbMetric;
  samplePct: number | null;
  winnerVariantId: string | null;
  decidedAt: string | null;
  /** Best measured rate with any data — the suggested winner. */
  leaderVariantId: string | null;
  significant: boolean;
  /** Eligible contacts with no recipient row yet: what a remainder send adds. */
  remainingAudience: number;
  variants: WaAbVariantStat[];
}

/** Clicks attributed to one A/B variant (joined through the recipient rows). */
export interface WaVariantClickStat {
  variantId: string;
  clicks: number;
  uniqueClickers: number;
}

/** Campaign click-through: totals, the daily series and the per-variant split. */
export interface WaCampaignClickStats {
  totalClicks: number;
  uniqueClickers: number;
  delivered: number;
  /** uniqueClickers / delivered, as a percentage. */
  ctr: number;
  series: WaClickPoint[];
  variants: WaVariantClickStat[];
}

/** What a campaign's clickers went on to buy (campaign analytics). */
export interface WaCampaignClickConversions {
  uniqueClickers: number;
  /** Clickers who converted within the 7-day click-attribution window. */
  convertedClickers: number;
  /** convertedClickers / uniqueClickers, as a percentage. */
  clickToConversionRate: number;
}

/**
 * Template parameters that are constant across a campaign's audience.
 *
 * Body variables are per-recipient (variableMapping); these are not. A template
 * with a media header, a variable text header or a dynamic URL button needs
 * them at SEND time, and Meta rejects the whole send with (#131008) without.
 */
export interface WaCampaignTemplateParams {
  headerText?: string;
  /**
   * An uploaded Meta media id — the alternative to `headerMediaUrl`, produced by
   * the campaign form's Upload mode.
   *
   * Staged under the campaign's own channel, because a media id is scoped to the
   * number that uploaded it, and dropped by Meta after ~30 days — so a URL is
   * the better choice for a campaign scheduled further out than that.
   */
  headerMediaId?: string;
  headerMediaUrl?: string;
  headerMediaType?: 'image' | 'video' | 'document';
  /**
   * DOCUMENT header: the filename the attachment shows on the handset.
   *
   * Campaign-wide like the URL itself. Without it every recipient's PDF is named
   * after the URL's last path segment rather than "Invoice-October.pdf".
   */
  headerMediaFilename?: string;
  /**
   * LOCATION header pin — one place for the whole audience, like the media above.
   *
   * A LOCATION-header template used to pass every check the wizard and the API
   * make and then be refused by Meta with (#131008) for every recipient, because
   * nothing on the campaign path carried the pin.
   */
  headerLocation?: { latitude: number; longitude: number; name?: string; address?: string };
  /** Value for the FIRST dynamic URL button — the single-button shorthand. */
  buttonUrlParam?: string;
  /**
   * One value per dynamic URL button, in authored order.
   *
   * Meta allows two URL buttons and either may be dynamic. One scalar filled only
   * the first, so a two-link template launched clean and was then refused for the
   * whole audience with (#131008) for the button nothing addressed.
   */
  buttonUrlParams?: string[];
  /** COPY_CODE button value — one coupon shared by the whole audience. */
  couponCode?: string;
  /** LIMITED_TIME_OFFER countdown expiry, epoch ms. */
  ltoExpirationMs?: number;
  /** Tap target: the whole message opens this page, under this title. */
  tapTarget?: WaTapTarget;
  /**
   * Catalogue products, campaign-wide like the header media.
   *
   * The thumbnail SKU heads a CATALOG or MPM card (optional for CATALOG — Meta
   * falls back to the catalog's first item), the sections are a multi-product
   * template's product list, and the retailer id fills a single-product
   * template's PRODUCT header. All three are chosen per send: they exist nowhere
   * in the approved template.
   */
  catalogThumbnailProductId?: string;
  productSections?: WaTemplateProductSection[];
  productRetailerId?: string;
  /**
   * CAROUSEL cards, in card order — one entry per card the template carries.
   * Campaign-wide, like the header media above: the whole audience gets the same
   * card images and card text, and only the bubble's body is personalised.
   */
  carouselCards?: WaCarouselCardParams[];
}

/**
 * One carousel card's send values. Structurally the same shape the inbox composer
 * sends (`TemplateCarouselCardValues` in lib/whatsapp-template-vars) and the same
 * the API stores, because both end up in the one `carousel` component Meta takes.
 */
export interface WaCarouselCardParams {
  /** A media id already staged at Meta (preferred over a re-fetched link). */
  headerMediaId?: string;
  headerMediaUrl?: string;
  headerMediaType?: 'image' | 'video';
  /** Positional values for this card's own {{n}} placeholders. */
  bodyParams?: string[];
  /** Value for this card's FIRST dynamic {{n}} URL-button suffix. */
  buttonUrlParam?: string;
  /** One value per dynamic URL button on this card, in authored order. */
  buttonUrlParams?: string[];
  /** A product card's catalogue item, by its retailer id (SKU) */
  productRetailerId?: string;
}

/** One section of a multi-product (MPM) template's product list. */
export interface WaTemplateProductSection {
  /** Section heading. Meta caps it at 24 characters. */
  title: string;
  /** The SKUs in this section, as they appear in the bound catalog. */
  productRetailerIds: string[];
}

export interface WaShortLink {
  id: string;
  code: string;
  targetUrl: string;
  /** A label ("Diwali landing page") */
  name?: string | null;
  /** The campaign it reports under; none until a campaign that uses it is saved */
  campaignId?: string | null;
  campaign?: { id: string; name: string } | null;
  clickCount: number;
  /** Distinct contacts that clicked (only clicks carrying a recipient token). */
  uniqueClickers: number;
  /** uniqueClickers / campaign deliveredCount, as a percentage (a campaign's links only). */
  ctr?: number;
  /** Switched off: the address answers "no longer active" and counts nothing */
  disabledAt?: string | null;
  lastClickAt?: string | null;
  createdAt: string;
  updatedAt?: string;
  /**
   * Absolute, shareable URL resolved by the API.
   *
   * Optional only because older cached responses predate it. Never rebuild this
   * client-side from window.location.origin: the /l/:code redirect is served by
   * the API, which on a split deploy is a different origin from this app.
   */
  url?: string;
}

export type WaScheduledMessageStatus = 'PENDING' | 'SENT' | 'CANCELLED' | 'FAILED';

/** One carousel card of a scheduled template. */
export interface WaScheduledCarouselCard {
  headerMediaUrl?: string;
  headerMediaType?: 'image' | 'video';
  bodyParams?: string[];
  buttonUrlParam?: string;
  buttonUrlParams?: string[];
  productRetailerId?: string;
  /** The card's file, held in our own storage until the message goes out. */
  file?: { mime: string; filename: string };
}

/**
 * Everything a scheduled TEMPLATE carries beyond its body values: what an
 * immediate send takes, less two things. No WhatsApp media ids: they expire
 * after 30 days, so a header or card FILE is held in our own storage and
 * uploaded when the message goes out. And no one-time code: an authentication
 * template cannot be sent later.
 */
export interface WaScheduledTemplateParams {
  bodyNamedParams?: Array<{ name: string; text: string }>;
  headerText?: string;
  headerMediaUrl?: string;
  headerMediaType?: 'image' | 'video' | 'document';
  headerMediaFilename?: string;
  headerLocation?: { latitude: number; longitude: number; name?: string; address?: string };
  buttonUrlParam?: string;
  buttonUrlParams?: string[];
  couponCode?: string;
  ltoExpirationMs?: number;
  tapTarget?: { url: string; title: string };
  catalogThumbnailProductId?: string;
  productSections?: Array<{ title: string; productRetailerIds: string[] }>;
  productRetailerId?: string;
  carouselCards?: WaScheduledCarouselCard[];
}

/** A scheduled template's values as a form sends them: its files travel beside them. */
export type WaScheduledTemplateParamsInput = Omit<WaScheduledTemplateParams, 'carouselCards'> & {
  carouselCards?: Array<Omit<WaScheduledCarouselCard, 'file'>>;
};

export interface WaScheduledMessage {
  id: string;
  conversationId: string;
  kind: 'text' | 'template' | 'media';
  text: string | null;
  templateId: string | null;
  /** Template rows: the template, by name, so a list can say which one. */
  template?: { name: string; language: string } | null;
  bodyParams?: string[] | null;
  /** Template rows: every value beyond the body. */
  templateParams?: WaScheduledTemplateParams | null;
  /**
   * A media row's file, or a template's header file. The bytes live in our own
   * storage until the dispatch tick uploads them to Meta — a Meta media id taken
   * at schedule time expires after 30 days, so anything scheduled further out
   * would have failed silently.
   */
  mediaMime?: string | null;
  mediaFilename?: string | null;
  caption?: string | null;
  sendAt: string;
  status: WaScheduledMessageStatus;
  createdAt: string;
}

/** A row of the global scheduled queue: the message plus who it goes to. */
export interface WaScheduledMessageWithContact extends WaScheduledMessage {
  sentAt: string | null;
  error: string | null;
  contact: { id: string; phone: string; name: string | null } | null;
}

export interface WaHeatmapPoint {
  dow: number;
  hour: number;
  count: number;
}

export interface WaKeywordCount {
  word: string;
  count: number;
}

export interface WaHealthSnapshot {
  date: string;
  quality: string;
  tier: string | null;
}

export interface WaCsatSummary {
  // Named to match what the API actually returns. These were `average`/`count`,
  // which the backend has never sent, so the panel read undefined and rendered
  // blank for every deployment.
  averageScore: number | null;
  ratedCount: number;
  /** 1–5 rating buckets (every bucket present), as returned by the backend. */
  distribution: Array<{ score: number; count: number }>;
}

export interface WaAgent {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  /** The @handle a note mentions them by: their email's local part, lowercased. */
  handle: string;
}

export interface WaSuppression {
  id: string;
  phone: string;
  reason: string | null;
  createdAt: string;
  /**
   * The contact this number belongs to, when we hold one. Null for a number
   * loaded from a supplied DNC list that has never messaged us.
   */
  contactId?: string | null;
  contactName?: string | null;
}

export interface WaSuppressionsPage {
  items: WaSuppression[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ── Official Meta Graph analytics (templates / conversations / pricing) ──
export interface WaMetaTemplateRow {
  templateId: string;
  name: string;
  /** Through both endpoints */
  sent: number;
  delivered: number;
  read: number;
  /** Clicks (not counting Meta's separate unique-clicker figure) */
  clicked: number;
  /** Of `sent`, how many went through the Marketing Messages API */
  marketingMessagesSent?: number;
}
export interface WaMetaConversationRow {
  category: string;
  conversations: number;
  cost: number;
}
export interface WaMetaPricingRow {
  category: string;
  type: string;
  volume: number;
  cost: number;
}
/** A campaign's links with their click-through, as returned by /campaigns/:id/links. */
export interface WaCampaignLinkStats {
  totalClicks: number;
  uniqueClickers: number;
  /** The denominator the CTRs are computed against (campaign deliveredCount). */
  delivered: number;
  ctr: number;
  links: WaShortLink[];
}

/** A tracked link as a picker offers it (the switched-on ones). */
export interface WaLinkOption {
  id: string;
  code: string;
  name: string | null;
  targetUrl: string;
  url: string;
  campaign: { id: string; name: string } | null;
}

/**
 * A key a website or CRM reports conversions with. The key itself is never
 * shown again after it is made; `prefix` is how it is recognised.
 */
export interface WaConversionKey {
  id: string;
  name: string;
  prefix: string;
  /** Addresses it may be used from (none = any) */
  allowedIps: string[];
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
  revokedAt: string | null;
  revokedBy: string | null;
  /** Conversions it has reported */
  conversions: number;
  /** What it may do: report conversions, send messages */
  scopes?: Array<'conversions' | 'send'>;
  /** Sends a minute it may make (null: 60) */
  sendPerMinute?: number | null;
  /** Only in the answer to making it */
  key?: string;
}

export interface WaConversionKeys {
  items: WaConversionKey[];
  /** Where a website or CRM posts conversions */
  endpoint: string;
  /** The header the key goes in (or a Bearer token) */
  header: string;
  /** The original single key in the server's environment is still set (and accepted) */
  environmentKey: boolean;
}

export interface WaMetaAnalytics {
  configured: boolean;
  range: { start: number; end: number; days: number };
  /** ISO 4217 billing currency of the WABA; null when Meta will not say. */
  currency: string | null;
  templates: { available: boolean; data: WaMetaTemplateRow[]; error?: string };
  /**
   * How many synced templates the template block covers, out of how many exist.
   * Meta caps `template_analytics` at 10 ids per call; the backend batches, but a
   * partial answer still has to declare itself rather than look complete.
   */
  templatesCovered: number;
  templatesTotal: number;
  /**
   * Whether the template figures include the Marketing Messages API's. Meta may
   * refuse them for an account it has not onboarded; the table then shows Cloud
   * API sends only.
   */
  templatesMarketingMessages?: { available: boolean; error?: string };
  conversations: {
    available: boolean;
    data: WaMetaConversationRow[];
    totalConversations: number;
    totalCost: number;
    error?: string;
  };
  pricing: {
    available: boolean;
    data: WaMetaPricingRow[];
    totalVolume: number;
    totalCost: number;
    error?: string;
  };
  /** Meta's own per-day messaging volume — the ground truth our counts drift from. */
  volume: {
    available: boolean;
    data: WaMetaVolumeRow[];
    totalSent: number;
    totalDelivered: number;
    error?: string;
  };
}

/** One day of Meta's own messaging volume for the WABA. */
export interface WaMetaVolumeRow {
  /** YYYY-MM-DD (UTC). */
  date: string;
  sent: number;
  delivered: number;
}

/**
 * One condition inside an audience filter.
 *
 * `field` is a contact column (`tags`, `optInStatus`, `optInSource`,
 * `lastInboundAt` / `lastOutboundAt` / `lastMarketingAt`), an imported column as
 * `attr.<key>`, or the literal `campaign` whose value is a campaign id.
 */
export interface WaSegmentRule {
  field: string;
  operator: string;
  value?: string | number | string[];
}

/**
 * The stored audience predicate. `tags` / `optInStatus` / `attributes` are the
 * original flat keys (every segment saved before the rule grammar still carries
 * them); `rules` adds tag AND/NOT, recency windows and campaign engagement.
 */
export interface WaSegmentFilter {
  tags?: string[];
  optInStatus?: string;
  /** Contacts with (true) or without (false) a Hire Adda account */
  onPlatform?: boolean;
  /** That account's role (CANDIDATE, EMPLOYER, …) */
  role?: string;
  attributes?: Record<string, string>;
  op?: 'and' | 'or';
  rules?: WaSegmentRule[];
  /** Upload/manual campaigns only — never on a saved segment. */
  phones?: string[];
  /**
   * The same uploaded audience with the columns the file carried.
   *
   * `phones` can only hold numbers, so a one-off blast to a supplied list could
   * not be personalised at all — an order id or an appointment slot had nowhere
   * to live. `vars` is merged over the contact's own attributes for the length
   * of the send, so `{{attr.order_id}}` in the mapping resolves exactly as it
   * does for a segment audience. `phones` stays for campaigns created before it.
   */
  recipients?: Array<{ phone: string; name?: string; vars?: Record<string, string> }>;
}

export interface WaSegment {
  id: string;
  name: string;
  description: string | null;
  filter: WaSegmentFilter;
  createdAt: string;
}

export interface WaConversion {
  id: string;
  /** Idempotency key from the server-to-server ingest route; null for manual entries. */
  externalId: string | null;
  campaignId: string | null;
  contactId: string | null;
  valuePaise: number | null;
  note: string | null;
  /** When it happened, as reported — distinct from when we recorded it. */
  occurredAt: string | null;
  /** 'manual' (operator form) | 'api' (postback). */
  source: string;
  /** What Meta's Conversions API was told, and how that went */
  metaEventName?: string | null;
  metaStatus?: WaCapiDeliveryStatus | null;
  metaSentAt?: string | null;
  metaAttempts?: number;
  metaError?: string | null;
  /** The key a website or CRM reported it with */
  apiKey?: { id: string; name: string; prefix: string } | null;
  createdAt: string;
}

export interface WaConversionSummary {
  count: number;
  totalValuePaise: number;
  /**
   * Top campaigns by conversion count, richest first in the server's ordering.
   *
   * This declared only `{ campaignId, count }` while the endpoint had been
   * returning value and now returns the campaign name too, so the leaderboard
   * could not be rendered without the compiler objecting to fields that were
   * sitting in the response the whole time.
   */
  byCampaign: Array<{
    campaignId: string;
    name: string;
    count: number;
    valuePaise: number;
    /** Recipients the campaign was sent to — the denominator below. */
    sent: number;
    /** valuePaise / sent, rounded; 0 when the campaign has sent to nobody. */
    valuePerRecipientPaise: number;
  }>;
}

/**
 * A conversational bot flow — the stateful half of the automation tier.
 *
 * Keyword rules answer one message with one canned line; a flow holds a
 * multi-step conversation, so "ask for a name, then an email, then raise a
 * ticket" and menus that branch on the previous answer become possible at all.
 */
/** The flows an admin can start on a conversation, and the one running there. */
export interface WaConversationBotFlows {
  running: {
    flowId: string;
    /** Null when the flow has since been deleted. */
    name: string | null;
    stepKey: string;
    startedAt: string;
    updatedAt: string | null;
  } | null;
  flows: Array<{
    id: string;
    name: string;
    description: string | null;
    /**
     * 'keyword' also starts on its trigger words, 'any' on any message, 'manual'
     * only from a conversation.
     */
    triggerType: string;
    triggerKeywords: string[];
  }>;
}

export interface WaBotFlow {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  /**
   * 'keyword' starts on a matching message; 'any' on any message no keyword
   * rule answers (photos and voice notes too); 'manual' never by itself.
   */
  triggerType: string;
  triggerKeywords: string[];
  triggerMatchType: WaMatchType;
  /** Step the flow enters on; null means its lowest-ordered step. */
  entryStepKey: string | null;
  /** Minutes of silence after which an unfinished session is abandoned. */
  timeoutMinutes: number;
  /** Anything the customer can type to leave; a flow with no exit is a trap. */
  escapeKeywords: string[];
  /** Typed mid-flow, these go back to the main menu (read before the exit words). */
  menuKeywords: string[];
  /** The step the menu words go back to; null means where the flow starts. */
  menuStepKey: string | null;
  cancelMessage: string | null;
  /** The whole cancel message when it is more than text (a photo, buttons...) */
  cancelContent?: WaReplyContent | null;
  hitCount: number;
  completedCount: number;
  lastHitAt: string | null;
  createdAt: string;
  updatedAt: string;
  steps: WaBotStep[];
  /** The published version customers get; null = live as edited (never published) */
  liveVersionId?: string | null;
  publishedAt?: string | null;
  /** Later than publishedAt: changes not live yet */
  draftUpdatedAt?: string | null;
}

export interface WaPlatformContext {
  user: { id: string; name: string; email: string; role: string } | null;
  applications?: Array<{ id: string; jobTitle: string; status: string; appliedAt: string }>;
  plan?: { name: string; status: string; currentEnd: string | null } | null;
  profileCompleteness?: number | null;
  /** A candidate: what their profile says */
  candidate?: {
    headline: string | null;
    currentRole: string | null;
    currentCompany: string | null;
    experienceYears: number | null;
    location: string | null;
    skills: string[];
    hasResume: boolean;
    openToWork: string | null;
    applicationsTotal: number;
  } | null;
  savedJobs?: Array<{
    jobId: string;
    title: string;
    company: string | null;
    status: string;
    savedAt: string;
  }>;
  /** An employer (owner or team member): the company and its jobs on Hire Adda */
  employer?: {
    companyId: string;
    companyName: string;
    verified: boolean;
    teamRole: string;
    jobs: { open: number; draft: number; closed: number };
    recentJobs: Array<{
      id: string;
      title: string;
      status: string;
      applications: number;
      publishedAt: string | null;
    }>;
  } | null;
}
/**
 * One option on a `choice` step's menu: up to 3 go out as reply buttons, 4 to
 * 10 as a list.
 */
export interface WaBotChoice {
  label: string;
  /** Saved to the slot when chosen; defaults to the label. */
  value?: string;
  /** Step to jump to; falls back to the step's nextStepKey. */
  next?: string;
  /** Shown under the option when the menu is a list. */
  description?: string;
}

export type WaBotStepKind =
  | 'message'
  | 'ask'
  | 'choice'
  | 'set_attribute'
  | 'send_template'
  | 'handoff'
  | 'end'
  /** Ask for the customer's location (one tap) and wait for it */
  | 'ask_location'
  /** Send a WhatsApp Flow (a form) and wait for it to be submitted */
  | 'ask_flow'
  /** Go one way or another on answers, fields, tags, score, business hours */
  | 'condition'
  /** Pause, then carry on */
  | 'wait'
  /** Call an outside API and keep parts of its answer */
  | 'api_call'
  /** Add or remove a conversation label */
  | 'label'
  /** Add or remove a contact tag */
  | 'tag'
  /** Carry on in another flow */
  | 'go_to_flow';

export interface WaBotBranchRule {
  /** slot:<answer>, attr:<field>, tag, label, score, stage, business_hours, time ("09:00-18:00"), weekday ("sat,sun") */
  subject: string;
  operator: string;
  value?: string;
}

export interface WaBotBranch {
  label?: string;
  op?: 'and' | 'or';
  rules: WaBotBranchRule[];
  next: string;
}

export interface WaBotApiConfig {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  url: string;
  headers?: Array<{ name: string; value: string }>;
  body?: string;
  map?: Array<{ path: string; slot: string }>;
  timeoutMs?: number;
}

export interface WaBotStep {
  id: string;
  flowId: string;
  /** Stable key referenced by nextStepKey, choices[].next and live sessions. */
  key: string;
  kind: WaBotStepKind;
  prompt: string | null;
  /** Slot the answer is stored under, reusable later as {{slot}}. */
  saveAs: string | null;
  validation: 'text' | 'number' | 'email' | 'phone';
  choices: WaBotChoice[] | null;
  /** A menu sent as a list: the button that opens it (null = "Choose"). */
  listButtonText: string | null;
  retryMessage: string | null;
  /** The whole "answer not accepted" message when it is more than text */
  retryContent?: WaReplyContent | null;
  value: string | null;
  /** message / handoff / end: the whole message; ask_flow: the Flow it sends */
  content?: WaReplyContent | null;
  /** choice: a header above the menu (text; or a photo, video or document on buttons) */
  menuHeader?: WaStoredInteractive['header'] | null;
  /** choice: small print under the menu */
  menuFooter?: string | null;
  templateId: string | null;
  templateVariables: string[] | null;
  /** The admin user (id) the thread is assigned to on handoff. */
  handoffAssignee: string | null;
  handoffLabel: string | null;
  handoffStatus: 'OPEN' | 'PENDING' | null;
  nextStepKey: string | null;
  order: number;
  /** condition: the ways out, the first whose rules hold */
  branches?: WaBotBranch[] | null;
  /** api_call: the request and what of the answer it keeps */
  apiConfig?: WaBotApiConfig | null;
  /** api_call: where to go when the call fails */
  failStepKey?: string | null;
  /** wait: minutes */
  waitMinutes?: number | null;
  /** go_to_flow */
  targetFlowId?: string | null;
  /** label / tag: add | remove */
  action?: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * An inbound file whose durable archive gave up.
 *
 * The failure used to be a log line and nothing else, so nobody found out
 * archiving had broken until a customer's photo was asked for weeks later and
 * Meta's own copy had expired too.
 */
export interface WaFailedMediaArchive {
  id: string;
  conversationId: string;
  mediaId: string | null;
  mediaMime: string | null;
  type: WaMessageType;
  createdAt: string;
  contact: { id: string; phone: string; name: string | null } | null;
  /** False once Meta's ~30-day window has passed — retrying cannot help then. */
  recoverable: boolean;
}

/** Event names an outbound webhook can subscribe to. */
export const WA_WEBHOOK_EVENTS = [
  'whatsapp.message.inbound',
  // Delivery state. A subscriber could learn that a customer had written in but
  // not what happened to the message it had just triggered, so any CRM that
  // needed "delivered / read / failed" had to poll the API for it.
  'whatsapp.message.outbound',
  'whatsapp.message.status',
  'whatsapp.contact.created',
  'whatsapp.contact.opted_out',
  'whatsapp.contact.opted_in',
  'whatsapp.channel.quality_degraded',
  'whatsapp.template.status_changed',
  'whatsapp.campaign.started',
  'whatsapp.campaign.completed',
  // Backend already accepted this event, but this list is the ONLY source of
  // the subscription chips on the webhooks page and there is no free-text
  // field -- so nothing could subscribe, the subscriber count was always 0,
  // and the Monday 06:00 digest cron returned immediately forever.
  'whatsapp.report.weekly',
] as const;
export type WaWebhookEvent = (typeof WA_WEBHOOK_EVENTS)[number];

export interface WaWebhookEndpoint {
  id: string;
  url: string;
  events: string[];
  description: string | null;
  isActive: boolean;
  failureCount: number;
  lastTriggeredAt: string | null;
  createdAt: string;
  /** Returned ONLY on create — a subscriber cannot verify signatures without it. */
  secret?: string;
}

export interface WaWebhookDelivery {
  id: string;
  event: string;
  statusCode: number | null;
  success: boolean;
  attempt: number;
  error: string | null;
  createdAt: string;
}

/**
 * Health of the INBOUND webhook (Meta → us).
 *
 * Nothing to do with `WaWebhookEndpoint` above, which is the outbound subscriber
 * CRUD. Meta disables a subscription after sustained delivery failures and never
 * says so — the only symptom is an inbox that goes quiet — so this is what turns
 * that silence into something the console can show.
 */
/**
 * A notice from Meta about the account (WA_ACCOUNT_ALERT: policy warnings,
 * restrictions, capability changes) or a template Meta re-classified
 * (WA_TEMPLATE_RECATEGORIZED): audit-trail rows, shown as the console banner.
 */
export interface WaAccountAlert {
  id: string;
  action: 'WA_ACCOUNT_ALERT' | 'WA_TEMPLATE_RECATEGORIZED' | 'WA_DISPLAY_NAME_REJECTED';
  createdAt: string;
  details: Record<string, unknown> | null;
}

export interface WaInboundWebhookHealth {
  lastEventAt: string | null;
  /** Minutes since the last accepted event; null when none has ever arrived. */
  ageMinutes: number | null;
  staleAfterMinutes: number;
  /** No event ever, or none past the threshold while a sent message awaits its callbacks. */
  stale: boolean;
  /** Silent past the threshold with nothing owed: nothing was sent since the last event. */
  quiet: boolean;
  /** Persisted but never processed, and older than 5 minutes. */
  unprocessed: number;
  signatureFailures24h: number;
  lastSignatureFailureAt: string | null;
  /** null = the question could not be asked (no WABA id/token, or Meta unreachable). */
  subscribed: boolean | null;
}

/** One raw event Meta delivered. `payload` is only present on the detail route. */
export interface WaInboundWebhookEvent {
  id: string;
  eventType: string;
  wamid: string | null;
  signatureOk: boolean;
  processedAt: string | null;
  /**
   * Given up on after exhausting the replay budget — terminal, never retried.
   * Distinct from `processedAt`, which the retirement path used to stamp, making
   * a permanently-failed event indistinguishable from a successful one.
   */
  abandonedAt?: string | null;
  abandonReason?: string | null;
  deferAttempts: number;
  lastAttemptAt: string | null;
  createdAt: string;
  payload?: unknown;
}

/** Meta’s Flow categories. */
export const WA_FLOW_CATEGORIES = [
  'SIGN_UP',
  'SIGN_IN',
  'APPOINTMENT_BOOKING',
  'LEAD_GENERATION',
  'CONTACT_US',
  'CUSTOMER_SUPPORT',
  'SURVEY',
  'OTHER',
] as const;

export interface WaFlow {
  id: string;
  metaId: string;
  name: string;
  /** DRAFT | PUBLISHED | DEPRECATED | BLOCKED | THROTTLED */
  status: string;
  categories: string[];
  /** Set only for endpoint-backed (dynamic) flows. */
  endpointUri: string | null;
  /**
   * The ready-made form this flow is (WaFlowDataSource.key), whose screens Hire
   * Adda answers live. Null for a flow Hire Adda only sends.
   */
  dataSource?: string | null;
  previewUrl: string | null;
  validationErrors?: unknown;
  lastSyncedAt: string | null;
  updatedAt: string;
  /** Submissions received from it */
  responseCount?: number;
  /** Meta's verdict on whether it can be sent, as of `healthCheckedAt` */
  healthStatus?: WaFlowHealth | null;
  healthCheckedAt?: string | null;
  /** Last 30 days: sends that went out, how many came back submitted, all submissions */
  last30Days?: { sent: number; completed: number; submissions: number };
}

/**
 * Whether a flow can be sent, as Meta reports it (health_status): overall, and
 * for each entity that decides it (the flow, the WABA, the business, the app),
 * with Meta's reason and suggested fix.
 */
export interface WaFlowHealth {
  /** AVAILABLE | LIMITED | BLOCKED, or null when Meta said nothing */
  canSend: string | null;
  entities: Array<{
    type: string;
    id: string;
    canSend: string | null;
    errors: Array<{ code: number | null; description: string; solution: string | null }>;
  }>;
}

/** How a flow is doing over a window (the Flows page's analytics). */
export interface WaFlowAnalytics {
  flowId: string;
  days: number;
  since: string;
  /** When messages began recording the Flow they open: sends before it aren't counted */
  trackingSince: string | null;
  /** Went out (sent, delivered or read) */
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  /** Sends that came back submitted (matched by their token) */
  completed: number;
  /** Every submission in the window, matched to a send or not */
  submissions: number;
  /** completed / sent, 0 to 1; null before anything was sent */
  completionRate: number | null;
  daily: Array<{ day: string; sent: number; submissions: number }>;
  health: WaFlowHealth | null;
  healthCheckedAt: string | null;
  /**
   * A ready-made form: what Hire Adda's endpoint did for it (Meta retired its own
   * endpoint metrics in April 2026)
   */
  endpoint?: {
    requests: number;
    answered: number;
    failed: number;
    expired: number;
    clientErrors: number;
    averageMs: number | null;
  } | null;
}

/** A flow's design, as the editor opens it. */
export interface WaFlowDesign {
  id: string;
  name: string;
  status: string;
  endpointUri: string | null;
  dataSource?: string | null;
  flowJson: unknown;
  validationErrors: unknown;
  /** False for a published flow and for a ready-made form: its design can't change here */
  editable: boolean;
}

/** A ready-made (dynamic) form the Flows page can create. */
export interface WaFlowDataSource {
  key: string;
  label: string;
  /** What the form does, in a line */
  description: string;
  /** The flow's name unless the admin types one */
  defaultName: string;
  categories: string[];
}

export interface WaFlowDataSources {
  sources: WaFlowDataSource[];
  /** Where Meta calls for these forms; null when the API's public address isn't set */
  endpointUri: string | null;
}

/** One answer in a Flow submission, as the form labelled it (backend whatsapp-flow-answers). */
export interface WaFlowAnswerField {
  key: string;
  label: string;
  /** Option titles, "Yes"/"No", a file's name; "—" when left blank */
  value: string;
  /** Photos and documents sent in the form */
  files?: Array<{ id: string; name: string; mime: string | null }>;
}

/** A completed Flow, readable: who sent it, from which flow, and every answer. */
export interface WaFlowSubmission {
  id: string;
  submittedAt: string;
  /** The thread it arrived in (open it with ROUTES.SUPER_ADMIN.WHATSAPP_CONVERSATION) */
  conversationId: string;
  /** Null when no flow could be matched to it */
  flow: { id: string; name: string; status: string } | null;
  /** `phone` is null for an erased contact */
  contact: { id: string; name: string | null; phone: string | null } | null;
  fields: WaFlowAnswerField[];
  /** The answers exactly as sent */
  answers: Record<string, unknown>;
}

export interface WaFlowSubmissionFilters {
  /** A flow's id, or 'none' for submissions no flow could be matched to */
  flow?: string;
  /** ISO timestamps */
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

/* ── Account tools beside messaging ───────────────────────────────────────── */

/** A send-time tap target: the page the whole message opens, and its title */
export interface WaTapTarget {
  url: string;
  title: string;
}

/** A number's display name and blue-tick state */
export interface WaNumberIdentity {
  channelId: string;
  displayPhone: string;
  verifiedName: string | null;
  nameStatus: string | null;
  newDisplayName: string | null;
  newNameStatus: string | null;
  rejectionReason: string | null;
  rejectionText: string | null;
  decisionAt: string | null;
  /** After an approved change: re-register the number by this date */
  reRegisterBy: string | null;
  obaStatus: string | null;
  obaCheckedAt: string | null;
  available: boolean;
  error?: string;
}

export interface WaObaRequestInput {
  businessWebsiteUrl: string;
  primaryCountryOfOperation: string;
  primaryLanguage: string;
  parentBusinessOrBrand?: string;
  supportingLinks: string[];
  additionalSupportingInformation?: string;
}

/** A QR code / short chat link (Meta stores the prefilled message) */
export interface WaQrCode {
  code: string;
  prefilledMessage: string;
  deepLinkUrl: string;
}

export interface WaQrCodeList {
  channelId: string;
  displayPhone: string;
  /** A plain wa.me link to the number, with no message */
  chatLink: string;
  codes: WaQrCode[];
}

/** A click-to-WhatsApp ad's welcome message sequence */
export interface WaWelcomeSequence {
  sequenceId: string;
  name: string;
  text: string;
  autofillMessage: string | null;
  iceBreakers: string[];
  /** Attached to a running ad: cannot be changed or deleted until detached */
  isUsedInAd: boolean;
}

export interface WaWelcomeSequenceInput {
  name: string;
  text: string;
  autofillMessage?: string | null;
  iceBreakers?: string[];
}

export interface WaTemplateGroupTemplate {
  metaId: string;
  id: string | null;
  name: string;
  language: string | null;
  category: string | null;
  status: string | null;
}

export interface WaTemplateGroup {
  id: string;
  name: string;
  description: string | null;
  templates: WaTemplateGroupTemplate[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface WaTemplateGroupDay {
  groupId: string;
  date: string;
  sent: number;
  delivered: number;
  read: number;
  clicked: number;
  uniqueClicked: number;
  spend: number;
}

export interface WaTemplateGroupAnalytics {
  days: number;
  currency: string | null;
  totals: Array<Omit<WaTemplateGroupDay, 'date'> & { name: string }>;
  daily: WaTemplateGroupDay[];
}

export const WA_CREATIVE_FEATURES = [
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
export type WaCreativeFeature = (typeof WA_CREATIVE_FEATURES)[number];
export type WaCreativeFeatures = Partial<Record<WaCreativeFeature, 'OPT_IN' | 'OPT_OUT'>>;
export type WaMmProductPolicy = 'CLOUD_API_FALLBACK' | 'STRICT';

export interface WaMarketingMessagesStatus {
  wabaId: string;
  available: boolean;
  error?: string;
  onboardingStatus: string | null;
  termsStatus: string | null;
  termsAt: string | null;
  businessId: string | null;
  businessName: string | null;
  cloudApiMarketingDisabled: boolean | null;
  creativeFeatures: WaCreativeFeatures;
  routeMarketing: boolean;
  productPolicy: WaMmProductPolicy;
  activitySharing: boolean | null;
  checkedAt: string;
}

export interface WaTemplateOptimization {
  templateId: string;
  category: string;
  creativeFeatures: WaCreativeFeatures;
  /** Per 1,000 deliveries, in the account currency's smallest unit (paise) */
  maxPrice: { bidAmountMinor: number; countryMultipliers: Record<string, number> } | null;
  ttlSeconds: number | null;
  currency: string | null;
}

export interface WaMaxPriceAgreement {
  available: boolean;
  error?: string;
  businessId: string | null;
  /** none | pending | accepted */
  status: string | null;
  signerName: string | null;
  signerEmail: string | null;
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

export interface WaMarketingTemplateMetrics {
  templateId: string;
  name: string;
  sent: number;
  delivered: number;
  read: number;
  clicked: number;
  spend: number;
  conversions: Record<string, number>;
}

export interface WaMarketingMessagesMetrics {
  days: number;
  events: {
    clicks: number;
    landingPageViews: number;
    byComponent: Record<string, number>;
    daily: Array<{ date: string; clicks: number; landingPageViews: number }>;
  };
  sends: { total: number; delivered: number; read: number; failed: number };
  meta: {
    available: boolean;
    error?: string;
    currency: string | null;
    templates: WaMarketingTemplateMetrics[];
    covered: number;
    total: number;
  };
}

export const WA_CAPI_EVENTS = [
  'Purchase',
  'LeadSubmitted',
  'InitiateCheckout',
  'AddToCart',
  'ViewContent',
  'OrderCreated',
  'OrderShipped',
  'OrderDelivered',
  'OrderCanceled',
  'OrderReturned',
  'CartAbandoned',
  'QualifiedLead',
  'RatingProvided',
  'ReviewProvided',
] as const;
export type WaCapiEvent = (typeof WA_CAPI_EVENTS)[number];
export type WaCapiDeliveryStatus = 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'SKIPPED';

export interface WaCapiStatus {
  enabled: boolean;
  datasetId: string | null;
  pageId: string | null;
  defaultEvent: WaCapiEvent;
  currency: string;
  counts: Record<WaCapiDeliveryStatus, number>;
  lastSentAt: string | null;
  lastError: string | null;
}

export type WaFlowKeyHealth =
  | 'VALID'
  | 'VALID_ENV'
  | 'MISMATCH'
  | 'UNKNOWN_KEY'
  | 'MISSING'
  | 'ERROR';

export interface WaFlowKeyInfo {
  id: string;
  fingerprint: string;
  status: 'PENDING' | 'ACTIVE' | 'PREVIOUS' | 'RETIRED';
  createdBy: string | null;
  createdAt: string;
  activatedAt: string | null;
  retireAt: string | null;
}

export interface WaFlowKeyState {
  channelId: string;
  health: WaFlowKeyHealth | null;
  checkedAt: string | null;
  metaFingerprint: string | null;
  envKeyConfigured: boolean;
  keys: WaFlowKeyInfo[];
  error?: string;
}

/* ── Agents, routing and SLAs ── */

export type WaAgentStatus = 'ONLINE' | 'AWAY' | 'OFFLINE';

/** Someone chats can be assigned to; `key` is what a conversation's assignedTo holds. */
export interface WaRoutingAgent {
  id: string;
  key: string;
  name: string;
  status: WaAgentStatus;
  statusAt: string;
  maxOpenChats: number;
  languages: string[];
  skills: string[];
  isManager: boolean;
  isActive: boolean;
  lastAssignedAt: string | null;
  /** Open chats they hold now */
  openChats?: number;
}

export type WaRoutingStrategy = 'round_robin' | 'least_busy';

export interface WaAssignmentRule {
  id: string;
  name: string;
  priority: number;
  isActive: boolean;
  matchLabels: string[];
  matchLanguages: string[];
  matchChannelIds: string[];
  strategy: WaRoutingStrategy;
  agentIds: string[];
  createdAt: string;
  updatedAt: string;
}

export type WaSlaState = 'ok' | 'warn' | 'breach';

/** The queue as it stands: who waits, for how long, who is free. */
/** The reply targets and whether their clock runs now (GET /routing/sla-clock) */
export interface WaSlaClock {
  firstMinutes: number | null;
  nextMinutes: number | null;
  warnPercent: number;
  /** The clock runs only in business hours */
  businessHoursOnly: boolean;
  /** Whether business hours are open now */
  openNow: boolean;
  /** The server's time when this was read */
  at: string;
}

export interface WaWallboard {
  at: string;
  waitingUnassigned: number;
  waitingAssigned: number;
  longestWaitSeconds: number;
  slaAtRisk: number;
  slaBreached: number;
  openChats: number;
  last24h: {
    resolved: number;
    inbound: number;
    replies: number;
    avgResponseSeconds: number | null;
  };
  agents: Array<{
    id: string;
    name: string;
    status: WaAgentStatus;
    statusAt: string;
    openChats: number;
    maxOpenChats: number;
    isManager: boolean;
    isActive: boolean;
  }>;
  oldest: Array<{
    conversationId: string;
    contactName: string;
    waitingSeconds: number;
    assignee: string | null;
    sla: WaSlaState;
  }>;
}

/* ── Contact fields and lead scoring ── */

export type WaFieldType =
  | 'TEXT'
  | 'NUMBER'
  | 'DATE'
  | 'BOOLEAN'
  | 'SELECT'
  | 'EMAIL'
  | 'URL'
  | 'PHONE';

/** A typed contact field; its values live in the contact's attributes under `key` */
export interface WaContactField {
  id: string;
  key: string;
  label: string;
  type: WaFieldType;
  options: string[];
  description: string | null;
  position: number;
  createdAt: string;
  updatedAt: string;
  /** How many contacts hold a value (when asked for) */
  usage?: number;
}

export type WaScoreEventName =
  | 'message_received'
  | 'order_placed'
  | 'campaign_replied'
  | 'link_clicked'
  | 'flow_submitted'
  | 'tag_added'
  | 'field_changed'
  | 'lifecycle_changed'
  | 'conversion'
  | 'rated'
  | 'opted_out';

export interface WaScoreMatch {
  text?: string;
  linkId?: string;
  flowId?: string;
  campaignId?: string;
  tag?: string;
  key?: string;
  value?: string;
  stage?: string;
  maxScore?: number;
  minScore?: number;
}

export type WaScoreLimit = 'each' | 'once' | 'daily';

export interface WaScoreRule {
  id: string;
  name: string;
  event: WaScoreEventName;
  match: WaScoreMatch | null;
  points: number;
  limit: WaScoreLimit;
  isActive: boolean;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export interface WaScoreHistory {
  score: number;
  events: Array<{
    id: string;
    points: number;
    reason: string;
    ruleId: string | null;
    createdAt: string;
  }>;
}

/* ── Automations ── */

export type WaAutomationActionType =
  | 'send_message'
  | 'add_tag'
  | 'remove_tag'
  | 'set_field'
  | 'set_stage'
  | 'add_score'
  | 'add_label'
  | 'remove_label'
  | 'assign'
  | 'start_bot'
  | 'enroll_sequence'
  | 'notify'
  | 'webhook'
  | 'resolve'
  | 'wait';

/** One step of an automation */
export interface WaAutomationAction {
  type: WaAutomationActionType;
  content?: WaReplyContent | null;
  tag?: string;
  key?: string;
  value?: string;
  stage?: string;
  points?: number;
  label?: string;
  /** assign: an agent's key, or "auto" for routing */
  to?: string;
  flowId?: string;
  campaignId?: string;
  /** notify: assignee, managers, or an agent's key */
  notify?: string;
  message?: string;
  url?: string;
  minutes?: number;
}

export interface WaAutomation {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  /** A contact event, or no_reply | quiet | field_date */
  trigger: string;
  triggerConfig: Record<string, unknown> | null;
  conditions: { op?: 'and' | 'or'; rules?: WaSegmentRule[] } | null;
  actions: WaAutomationAction[];
  oncePerContact: boolean;
  cooldownMinutes: number | null;
  runCount: number;
  lastRunAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type WaAutomationRunStatus =
  | 'running'
  | 'waiting'
  | 'done'
  | 'failed'
  | 'skipped'
  | 'cancelled';

export interface WaAutomationRun {
  id: string;
  automationId: string;
  contactId: string;
  conversationId: string | null;
  status: WaAutomationRunStatus;
  step: number;
  resumeAt: string | null;
  log: Array<{ step: number; type: string; ok: boolean; note?: string; at: string }> | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
  contact: { id: string; name: string | null; profileName: string | null; phone: string | null };
}

/* ── Bot flow versions, drop-off and the test ── */

export interface WaBotFlowVersion {
  id: string;
  number: number;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
  steps: number;
  live: boolean;
}

export interface WaBotFlowVersions {
  versions: WaBotFlowVersion[];
  liveVersionId: string | null;
  publishedAt: string | null;
  draftUpdatedAt: string | null;
  unpublished: boolean;
}

export interface WaBotStepReportRow {
  stepKey: string;
  reached: number;
  dropped: number;
  dropRate: number;
}

export interface WaBotSimMessage {
  from: 'bot' | 'note';
  text: string;
  options?: string[];
}

export interface WaBotSimState {
  stepKey: string | null;
  slots: Record<string, string>;
  retries: number;
}

/** A list of choices a Flow reads from our endpoint, kept up to date */
export interface WaFlowChoiceList {
  id: string;
  key: string;
  name: string;
  items: Array<{ id: string; title: string; description?: string }>;
  createdAt: string;
  updatedAt: string;
}

// ── Groups (Meta's Groups API) ──

/** creating: asked of WhatsApp, not confirmed yet; failed: WhatsApp refused it */
export type WaGroupStatus = 'creating' | 'active' | 'failed' | 'deleted';
export type WaGroupJoinMode = 'auto_approve' | 'approval_required';

/** Someone in a group: their number (when WhatsApp shares it), BSUID, username */
export interface WaGroupParticipant {
  waId: string | null;
  userId: string | null;
  username: string | null;
  /** Our contact's name, when they are one (a single group's view) */
  name?: string | null;
  contactId?: string | null;
}

export interface WaGroup {
  id: string;
  channelId: string;
  metaGroupId: string | null;
  subject: string;
  description: string | null;
  joinApprovalMode: WaGroupJoinMode;
  /** The link itself comes from its own route */
  hasInviteLink: boolean;
  participants: WaGroupParticipant[];
  participantCount: number;
  pendingJoinRequests: number;
  suspended: boolean;
  status: WaGroupStatus;
  error: string | null;
  createdBy: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
  refreshedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WaGroupsList {
  groups: WaGroup[];
  /** The number's Official Business Account request (APPROVED = the blue tick) */
  obaStatus: string | null;
  limits: {
    participants: number;
    subject: number;
    description: number;
    text: number;
    caption: number;
  };
}

export interface WaGroupMessage {
  id: string;
  groupId: string;
  direction: 'in' | 'out';
  type: string;
  text: string | null;
  mediaId: string | null;
  mime: string | null;
  fileName: string | null;
  fromPhone: string | null;
  fromUserId: string | null;
  fromName: string | null;
  fromUsername: string | null;
  replyToWamid: string | null;
  status: 'received' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  error: string | null;
  sentBy: string | null;
  pinnedUntil: string | null;
  createdAt: string;
}

export interface WaGroupJoinRequest extends WaGroupParticipant {
  id: string;
  name: string | null;
  contactId: string | null;
  requestedAt: string | null;
}

export interface WaGroupSyncResult {
  listed: number;
  added: number;
  confirmed: number;
  revived: number;
  gone: number;
  failed: number;
  complete: boolean;
}

// ── The free assistant ──

export interface WaAssistSuggestion {
  kind: 'faq' | 'canned';
  id: string;
  title: string;
  text: string;
  /** More than text (a file, buttons): this puts in its text only */
  rich: boolean;
  confidence: number;
}

export interface WaConversationAssist {
  intent: { key: string; label: string } | null;
  sentiment: { label: 'positive' | 'neutral' | 'negative'; score: number } | null;
  language: { code: string; name: string } | null;
  /** What the customer wrote since our last reply */
  customerTurn: string;
  /** The recent chat as plain lines, for Chrome's summary */
  transcript: string;
  suggestions: WaAssistSuggestion[];
  summary: string[];
}

export interface WaAssistIntent {
  key: string;
  label: string;
  keywords: string[];
}

// ── Campaign experiments ──

export interface WaLiftMetric {
  key: 'replied' | 'formed' | 'converted';
  label: string;
  treatment: { count: number; rate: number };
  control: { count: number; rate: number };
  upliftPoints: number;
  liftPercent: number | null;
  z: number | null;
  verdict: 'up' | 'down' | 'unclear';
}

export interface WaCampaignExperiment {
  holdoutPercent: number | null;
  sendTimeOptimization: boolean;
  heldOut: number;
  waitingForBestHour: number;
  nextSendAt: string | null;
  lift: {
    from: string;
    to: string;
    days: number;
    open: boolean;
    treatment: { size: number; valuePaise: number };
    control: { size: number; valuePaise: number };
    metrics: WaLiftMetric[];
  } | null;
}

export interface WaBestSendTimes {
  timeZone: string;
  days: number;
  hours: number[];
  bestHours: number[];
  topSlots: Array<{ dow: number; hour: number; count: number }>;
}

// ── Media library, approval ──

/** A file saved to send again and again */
export interface WaMediaLibraryItem {
  id: string;
  title: string;
  kind: WaReplyMediaKind;
  file: WaStoredFile;
  caption: string | null;
  tags: string[];
  useCount: number;
  lastUsedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Whether a campaign needs approval before it may launch, and the numbers behind it */
export interface WaCampaignApprovalNeed {
  needed: boolean;
  audience: number | null;
  threshold: number | null;
}
