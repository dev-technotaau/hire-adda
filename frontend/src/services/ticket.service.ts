import api from '@/lib/api';
import { API } from '@/constants/api';
import { buildQueryString } from '@/lib/utils';
import { blobFromResponse } from '@/lib/open-document';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type {
  SupportTicket,
  TicketAgent,
  TicketMessage,
  CreateTicketRequest,
  CreateGuestTicketRequest,
  GuestTicketCreated,
  TicketStats,
  TicketAnalytics,
  TicketStatus,
  TicketPriority,
  TicketCategory,
  TicketSatisfaction,
  TicketListFilters,
  PendingAttachment,
  PublicTicket,
  TicketInsights,
  ReplyAssist,
  TicketMacro,
  MacroPlaceholder,
  TicketAutomationRule,
  SupportSettings,
} from '@/types/ticket';

/**
 * Help desk API. Tickets and replies go as multipart forms, so screenshots
 * and files ride along and an agent's formatting survives (the API's JSON
 * sanitiser strips every tag from JSON bodies). Canned replies, rules and
 * other rich text go as one JSON field in a multipart form for the same
 * reason. Attachments come back as blobs, never storage links.
 */

const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };

/** Fields (objects as JSON) plus attachments in upload order. */
function ticketForm(
  fields: Record<string, unknown>,
  attachments?: PendingAttachment[],
  turnstileToken?: string,
): FormData {
  const fd = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === '') continue;
    fd.append(key, typeof value === 'object' ? JSON.stringify(value) : String(value));
  }
  if (attachments?.length) {
    for (const a of attachments) fd.append('attachments', a.file, a.file.name);
    fd.append('attachmentKinds', JSON.stringify(attachments.map((a) => a.kind)));
  }
  if (turnstileToken) fd.append('cf-turnstile-response', turnstileToken);
  return fd;
}

/** A JSON body carried as one multipart field (see backend middleware/multipart-json). */
export function payloadForm(payload: unknown): FormData {
  const fd = new FormData();
  fd.append('payload', JSON.stringify(payload));
  return fd;
}

function newTicketFields(data: CreateTicketRequest) {
  return {
    subject: data.subject,
    description: data.description,
    category: data.category,
    priority: data.priority,
    phone: data.phone,
    preferredContact: data.preferredContact,
    callbackWindow: data.callbackWindow,
    context: data.context,
    website: data.website,
  };
}

async function blob(url: string): Promise<Blob> {
  const res = await api.get(url, { responseType: 'blob', validateStatus: () => true });
  return blobFromResponse(res, "The file couldn't be opened");
}

export const ticketService = {
  // ── Requesters ──

  /** A ticket on the signed-in account (help centre, contact page, modal). */
  async createTicket(data: CreateTicketRequest): Promise<ApiResponse<SupportTicket>> {
    const res = await api.post(
      API.TICKETS.CREATE,
      ticketForm(newTicketFields(data), data.attachments),
      MULTIPART,
    );
    return res.data;
  },

  /** A ticket from someone signed out; the reply carries their ticket link. */
  async createGuestTicket(
    data: CreateGuestTicketRequest,
  ): Promise<ApiResponse<GuestTicketCreated>> {
    const res = await api.post(
      API.TICKETS.GUEST_CREATE,
      ticketForm(
        { ...newTicketFields(data), name: data.name, email: data.email },
        data.attachments,
        data.turnstileToken,
      ),
      MULTIPART,
    );
    return res.data;
  },

  async getTicket(id: string): Promise<ApiResponse<SupportTicket>> {
    const res = await api.get(API.TICKETS.DETAIL(id));
    return res.data;
  },

  async getTicketByNumber(ticketNumber: string): Promise<ApiResponse<SupportTicket>> {
    const res = await api.get(API.TICKETS.BY_NUMBER(ticketNumber));
    return res.data;
  },

  async getMyTickets(
    page?: number,
    limit?: number,
    status?: TicketStatus,
  ): Promise<PaginatedResponse<SupportTicket>> {
    const qs = buildQueryString({ page, limit, status } as Record<string, string | undefined>);
    const res = await api.get(`${API.TICKETS.MY_TICKETS}${qs}`);
    return res.data;
  },

  /**
   * Add a message. Staff may pass `isInternal`, a `subject`, the canned reply
   * they started from and the status to leave the ticket in.
   */
  async addMessage(
    ticketId: string,
    body: string,
    isInternal = false,
    subject?: string,
    extras: {
      attachments?: PendingAttachment[];
      macroId?: string;
      statusAfter?: TicketStatus;
    } = {},
  ): Promise<ApiResponse<TicketMessage>> {
    const res = await api.post(
      API.TICKETS.MESSAGES(ticketId),
      ticketForm(
        {
          body,
          isInternal: isInternal ? 'true' : 'false',
          subject,
          macroId: extras.macroId,
          statusAfter: extras.statusAfter,
        },
        extras.attachments,
      ),
      MULTIPART,
    );
    return res.data;
  },

  /** An attachment's bytes (or a small preview of an image). */
  async getAttachmentBlob(ticketId: string, attachmentId: string, thumb = false): Promise<Blob> {
    return blob(
      `${API.TICKETS.ATTACHMENT(ticketId, attachmentId)}${thumb ? '?variant=thumb' : ''}`,
    );
  },

  async closeTicket(ticketId: string): Promise<ApiResponse<SupportTicket>> {
    const res = await api.post(API.TICKETS.CLOSE(ticketId));
    return res.data;
  },

  async reopenTicket(ticketId: string): Promise<ApiResponse<SupportTicket>> {
    const res = await api.post(API.TICKETS.REOPEN(ticketId));
    return res.data;
  },

  async submitSatisfaction(
    ticketId: string,
    satisfaction: TicketSatisfaction,
    comment?: string,
  ): Promise<ApiResponse<SupportTicket>> {
    const res = await api.post(API.TICKETS.SATISFACTION(ticketId), { satisfaction, comment });
    return res.data;
  },

  // ── The emailed link (no account) ──

  async getPublicTicket(ticketNumber: string, token: string): Promise<ApiResponse<PublicTicket>> {
    const res = await api.get(`${API.TICKETS.PUBLIC(ticketNumber)}?t=${encodeURIComponent(token)}`);
    return res.data;
  },

  async addPublicMessage(
    ticketNumber: string,
    token: string,
    body: string,
    attachments?: PendingAttachment[],
  ): Promise<ApiResponse<TicketMessage>> {
    const res = await api.post(
      `${API.TICKETS.PUBLIC_MESSAGES(ticketNumber)}?t=${encodeURIComponent(token)}`,
      ticketForm({ body }, attachments),
      MULTIPART,
    );
    return res.data;
  },

  async reopenPublicTicket(
    ticketNumber: string,
    token: string,
  ): Promise<ApiResponse<PublicTicket>> {
    const res = await api.post(
      `${API.TICKETS.PUBLIC_REOPEN(ticketNumber)}?t=${encodeURIComponent(token)}`,
    );
    return res.data;
  },

  async ratePublicTicket(
    ticketNumber: string,
    token: string,
    satisfaction: TicketSatisfaction,
    comment?: string,
    fromSurvey = false,
  ): Promise<ApiResponse<PublicTicket>> {
    const res = await api.post(
      `${API.TICKETS.PUBLIC_SATISFACTION(ticketNumber)}?t=${encodeURIComponent(token)}`,
      { satisfaction, comment: comment || undefined, fromSurvey },
    );
    return res.data;
  },

  async getPublicAttachmentBlob(
    ticketNumber: string,
    token: string,
    attachmentId: string,
    thumb = false,
  ): Promise<Blob> {
    return blob(
      `${API.TICKETS.PUBLIC_ATTACHMENT(ticketNumber, attachmentId)}?t=${encodeURIComponent(token)}${thumb ? '&variant=thumb' : ''}`,
    );
  },

  // ── Agents ──

  async getAllTickets(filters?: TicketListFilters): Promise<PaginatedResponse<SupportTicket>> {
    const qs = buildQueryString((filters ?? {}) as Record<string, string | undefined>);
    const res = await api.get(`${API.TICKETS.ALL}${qs}`);
    return res.data;
  },

  /**
   * Admins a ticket can be assigned to.
   *
   * Purpose-built endpoint rather than /admin/users?role=ADMIN — that route
   * deliberately refuses to enumerate admin accounts, which left the assignee
   * picker permanently empty.
   */
  async listAgents(): Promise<ApiResponse<TicketAgent[]>> {
    const res = await api.get(API.TICKETS.AGENTS);
    return res.data;
  },

  async assignTicket(
    ticketId: string,
    assignedToId: string | null,
  ): Promise<ApiResponse<SupportTicket>> {
    const res = await api.patch(API.TICKETS.ASSIGN(ticketId), {
      assignedToId: assignedToId || null,
    });
    return res.data;
  },

  async updateStatus(
    ticketId: string,
    status: TicketStatus,
    note?: string,
  ): Promise<ApiResponse<SupportTicket>> {
    const res = await api.patch(API.TICKETS.STATUS(ticketId), { status, note });
    return res.data;
  },

  async triageTicket(
    ticketId: string,
    patch: {
      priority?: TicketPriority;
      category?: TicketCategory;
      tags?: string[];
      subject?: string;
    },
  ): Promise<ApiResponse<SupportTicket>> {
    const res = await api.patch(API.TICKETS.TRIAGE(ticketId), patch);
    return res.data;
  },

  async mergeTicket(ticketId: string, target: string): Promise<ApiResponse<SupportTicket>> {
    const res = await api.post(API.TICKETS.MERGE(ticketId), { target });
    return res.data;
  },

  async setSpam(ticketId: string, spam: boolean): Promise<ApiResponse<SupportTicket>> {
    const res = await api.post(API.TICKETS.SPAM(ticketId), { spam });
    return res.data;
  },

  async convertToEnquiry(
    ticketId: string,
  ): Promise<
    ApiResponse<{ ticket: SupportTicket; enquiry: { id: string; enquiryNumber: string } }>
  > {
    const res = await api.post(API.TICKETS.CONVERT_ENQUIRY(ticketId));
    return res.data;
  },

  async bulkUpdate(
    ids: string[],
    action:
      | { type: 'assign'; assignedToId: string | null }
      | { type: 'status'; status: TicketStatus }
      | { type: 'priority'; priority: TicketPriority }
      | { type: 'category'; category: TicketCategory }
      | { type: 'spam' }
      | { type: 'notSpam' },
  ): Promise<ApiResponse<{ updated: number; skipped: Array<{ id: string; reason: string }> }>> {
    const res = await api.post(API.TICKETS.BULK, { ids, action });
    return res.data;
  },

  /** An agent opens a ticket for a caller or an emailer. */
  async createStaffTicket(data: {
    requesterEmail: string;
    requesterName?: string;
    subject: string;
    description: string;
    category?: TicketCategory;
    priority?: TicketPriority;
    phone?: string;
    internalNote?: string;
    notifyRequester: boolean;
    attachments?: PendingAttachment[];
  }): Promise<ApiResponse<SupportTicket>> {
    const { attachments, ...fields } = data;
    const res = await api.post(
      API.TICKETS.STAFF_CREATE,
      ticketForm(
        { ...fields, notifyRequester: data.notifyRequester ? 'true' : 'false' },
        attachments,
      ),
      MULTIPART,
    );
    return res.data;
  },

  async getInsights(ticketId: string): Promise<ApiResponse<TicketInsights>> {
    const res = await api.get(API.TICKETS.INSIGHTS(ticketId));
    return res.data;
  },

  async getReplyAssist(ticketId: string): Promise<ApiResponse<ReplyAssist>> {
    const res = await api.get(API.TICKETS.REPLY_ASSIST(ticketId));
    return res.data;
  },

  async getStats(): Promise<ApiResponse<TicketStats>> {
    const res = await api.get(API.TICKETS.STATS);
    return res.data;
  },

  async getAnalytics(startDate?: string, endDate?: string): Promise<ApiResponse<TicketAnalytics>> {
    const qs = buildQueryString({ startDate, endDate } as Record<string, string | undefined>);
    const res = await api.get(`${API.TICKETS.ANALYTICS}${qs}`);
    return res.data;
  },

  // ── Canned replies ──

  async listMacros(
    search?: string,
  ): Promise<ApiResponse<{ items: TicketMacro[]; placeholders: MacroPlaceholder[] }>> {
    const qs = buildQueryString({ search } as Record<string, string | undefined>);
    const res = await api.get(`${API.TICKETS.MACROS}${qs}`);
    return res.data;
  },

  async createMacro(data: Partial<TicketMacro>): Promise<ApiResponse<TicketMacro>> {
    const res = await api.post(API.TICKETS.MACROS, payloadForm(data), MULTIPART);
    return res.data;
  },

  async updateMacro(id: string, data: Partial<TicketMacro>): Promise<ApiResponse<TicketMacro>> {
    const res = await api.patch(API.TICKETS.MACRO(id), payloadForm(data), MULTIPART);
    return res.data;
  },

  async deleteMacro(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.TICKETS.MACRO(id));
    return res.data;
  },

  // ── Auto-reply rules ──

  async listRules(): Promise<
    ApiResponse<{ items: TicketAutomationRule[]; placeholders: MacroPlaceholder[] }>
  > {
    const res = await api.get(API.TICKETS.RULES);
    return res.data;
  },

  async createRule(
    data: Partial<TicketAutomationRule>,
  ): Promise<ApiResponse<TicketAutomationRule>> {
    const res = await api.post(API.TICKETS.RULES, payloadForm(data), MULTIPART);
    return res.data;
  },

  async updateRule(
    id: string,
    data: Partial<TicketAutomationRule>,
  ): Promise<ApiResponse<TicketAutomationRule>> {
    const res = await api.patch(API.TICKETS.RULE(id), payloadForm(data), MULTIPART);
    return res.data;
  },

  async deleteRule(id: string): Promise<ApiResponse<null>> {
    const res = await api.delete(API.TICKETS.RULE(id));
    return res.data;
  },

  // ── Settings ──

  async getSettings(): Promise<
    ApiResponse<{
      settings: SupportSettings;
      categories: Array<{ value: TicketCategory; label: string; defaultPriority: TicketPriority }>;
    }>
  > {
    const res = await api.get(API.TICKETS.SETTINGS);
    return res.data;
  },

  async updateSettings(
    patch: Partial<SupportSettings>,
  ): Promise<ApiResponse<{ settings: SupportSettings }>> {
    const res = await api.patch(API.TICKETS.SETTINGS, patch);
    return res.data;
  },
};
