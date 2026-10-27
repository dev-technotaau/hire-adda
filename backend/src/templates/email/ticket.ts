import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  greeting,
  signature,
  button,
  buttonRow,
  infoBox,
  successBox,
  warningBox,
  dangerBox,
  iconCircle,
  smallText,
  BRAND,
} from './_layout';

// ===============================
// Support Ticket Email Templates
// ===============================
//
// Every value that came from a person is escaped here; message bodies are
// the stored, already-sanitised HTML (utils/rich-text). Mail to requesters
// carries the ticket number in [brackets] in the subject and a marker line
// at the top: a reply is matched to its ticket by the number and cut at the
// marker (ticket.service ingestEmailReply).

const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The quoted-reply cut line the inbound parser looks for. */
export const REPLY_MARKER = '##- Reply above this line to add to your ticket -##';

const marker = () =>
  `<p style="margin:0 0 20px 0;font-size:12px;color:${BRAND.textMuted};line-height:1.4;">${REPLY_MARKER}</p>`;

/**
 * "[TKT-000123] Your subject" (the token threads email replies). Not
 * exported: the template viewer's registry test counts every exported
 * function here as a template.
 */
const ticketSubject = (ticketNumber: string, text: string) => `[${ticketNumber}] ${text}`;

const messageBlock = (html: string, accent: string = BRAND.primary) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:16px 0;">
  <tr>
    <td style="padding:16px 20px;background-color:${BRAND.bgMuted};border-radius:10px;border-left:3px solid ${accent};font-size:14px;color:${BRAND.text};line-height:1.7;">${html}</td>
  </tr>
</table>`;

const attachmentNote = (names: string[] | undefined) =>
  names && names.length
    ? smallText(
        `&#128206; ${names.length === 1 ? '1 attachment' : `${names.length} attachments`}: ${names
          .slice(0, 5)
          .map(esc)
          .join(
            ', '
          )}${names.length > 5 ? '…' : ''}. Open the ticket to view ${names.length === 1 ? 'it' : 'them'}.`
      )
    : '';

const toText = (html: string) =>
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;|&#34;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();

// ── To the requester ────────────────────────────────────────────────────

/** "We've got your request": sent when a ticket is opened. */
export const ticketConfirmation = (args: {
  name: string | null;
  ticketNumber: string;
  subject: string;
  categoryLabel: string;
  ticketUrl: string;
  /** "within 24 hours" */
  responseTime: string;
  callbackRequested?: boolean;
  phone?: string | null;
  attachmentNames?: string[];
  /** An auto-reply posted when the ticket opened (already sanitised HTML) */
  noteHtml?: string | null;
}): EmailTemplate => ({
  subject: ticketSubject(args.ticketNumber, `We've received your request: ${args.subject}`),
  html: emailLayout(
    `
      ${marker()}
      ${iconCircle('&#127915;', '#eef2ff')}
      ${heading("We've received your request")}
      ${subtitle(`Ticket ${esc(args.ticketNumber)} is with our support team.`)}
      ${greeting(esc(args.name || 'there'))}
      ${paragraph('Thank you for getting in touch with Hire Adda. Your request is logged and our team will look at it shortly.')}
      ${infoBox([
        { label: 'Ticket number', value: esc(args.ticketNumber) },
        { label: 'Subject', value: esc(args.subject) },
        { label: 'Topic', value: esc(args.categoryLabel) },
        { label: 'First reply', value: esc(args.responseTime) },
      ])}
      ${
        args.callbackRequested && args.phone
          ? successBox(`You asked for a call back. We'll ring <strong>${esc(args.phone)}</strong>.`)
          : ''
      }
      ${args.noteHtml ? `${paragraph('<strong>A note from our team</strong>')}${messageBlock(args.noteHtml, BRAND.success)}` : ''}
      ${attachmentNote(args.attachmentNames)}
      ${paragraph('To add details, reply to this email or use the button below. Keep the ticket number in the subject so it reaches the same ticket.')}
      ${button('View your ticket', args.ticketUrl)}
      ${signature()}
    `,
    `Ticket ${esc(args.ticketNumber)} received. We'll reply ${esc(args.responseTime)}.`
  ),
  text: `${REPLY_MARKER}\n\nHi ${args.name || 'there'},\n\nWe've received your request.\n\nTicket: ${args.ticketNumber}\nSubject: ${args.subject}\nTopic: ${args.categoryLabel}\nFirst reply: ${args.responseTime}\n${args.callbackRequested && args.phone ? `\nWe'll call you back on ${args.phone}.\n` : ''}${args.noteHtml ? `\nA note from our team:\n${toText(args.noteHtml)}\n` : ''}\nReply to this email to add details, or view your ticket: ${args.ticketUrl}\n\nThe Hire Adda Team`,
});

/** An agent (or an auto-reply rule) answered. */
export const ticketReplyUser = (args: {
  name: string | null;
  ticketNumber: string;
  subject: string;
  replySubject?: string | null;
  messageHtml: string;
  agentName: string | null;
  ticketUrl: string;
  automated?: boolean;
  attachmentNames?: string[];
}): EmailTemplate => {
  const line = args.replySubject?.trim() || `Re: ${args.subject}`;
  return {
    subject: ticketSubject(args.ticketNumber, line),
    html: emailLayout(
      `
      ${marker()}
      ${iconCircle('&#128172;', '#ecfdf5')}
      ${heading(args.automated ? 'An update on your ticket' : 'Our team replied')}
      ${subtitle(`${esc(line)} · ${esc(args.ticketNumber)}`)}
      ${greeting(esc(args.name || 'there'))}
      ${messageBlock(args.messageHtml, BRAND.success)}
      ${
        args.automated
          ? smallText('This message was sent automatically. A member of our team will follow up.')
          : args.agentName
            ? smallText(`From ${esc(args.agentName)}, Hire Adda Support`)
            : ''
      }
      ${attachmentNote(args.attachmentNames)}
      ${paragraph('Reply to this email, or open the ticket, to answer.')}
      ${button('View the conversation', args.ticketUrl)}
      ${signature()}
    `,
      `Support replied on ticket ${esc(args.ticketNumber)}`
    ),
    text: `${REPLY_MARKER}\n\nHi ${args.name || 'there'},\n\n${toText(args.messageHtml)}\n\n${args.automated ? '(Sent automatically. Our team will follow up.)' : args.agentName ? `${args.agentName}, Hire Adda Support` : ''}\n\nReply to this email or view the conversation: ${args.ticketUrl}`,
  };
};

/** The same reply for a guest: the link opens the ticket without an account. */
export const ticketReplyGuest = (args: Parameters<typeof ticketReplyUser>[0]): EmailTemplate =>
  ticketReplyUser(args);

/** The ticket moved to another status (resolved, closed, reopened…). */
export const ticketStatusChange = (args: {
  name: string | null;
  ticketNumber: string;
  subject: string;
  statusLabel: string;
  ticketUrl: string;
  note?: string | null;
}): EmailTemplate => {
  const resolved = /resolved/i.test(args.statusLabel);
  return {
    subject: ticketSubject(args.ticketNumber, `${args.statusLabel}: ${args.subject}`),
    html: emailLayout(
      `
      ${marker()}
      ${iconCircle(resolved ? '&#9989;' : '&#128196;', resolved ? BRAND.successLight : '#eef2ff')}
      ${heading(`Ticket ${esc(args.statusLabel.toLowerCase())}`)}
      ${subtitle(esc(args.subject))}
      ${greeting(esc(args.name || 'there'))}
      ${paragraph(`Your ticket <strong>${esc(args.ticketNumber)}</strong> is now <strong>${esc(args.statusLabel.toLowerCase())}</strong>.`)}
      ${args.note ? paragraph(esc(args.note)) : ''}
      ${paragraph(resolved ? "If anything still isn't right, reply to this email and the ticket reopens." : 'Reply to this email if you need anything else on this ticket.')}
      ${button('View your ticket', args.ticketUrl)}
      ${signature()}
    `,
      `Ticket ${esc(args.ticketNumber)} is now ${esc(args.statusLabel.toLowerCase())}`
    ),
    text: `${REPLY_MARKER}\n\nHi ${args.name || 'there'},\n\nYour ticket ${args.ticketNumber} ("${args.subject}") is now ${args.statusLabel.toLowerCase()}.${args.note ? `\n\n${args.note}` : ''}\n\nView it: ${args.ticketUrl}`,
  };
};

/** Waiting on the requester: the ticket closes soon unless they reply. */
export const ticketAwaitingReminder = (args: {
  name: string | null;
  ticketNumber: string;
  subject: string;
  ticketUrl: string;
  closeInDays: number;
}): EmailTemplate => ({
  subject: ticketSubject(args.ticketNumber, `We're waiting for your reply: ${args.subject}`),
  html: emailLayout(
    `
      ${marker()}
      ${iconCircle('&#9203;', BRAND.warningLight)}
      ${heading("We're waiting for your reply")}
      ${subtitle(esc(args.subject))}
      ${greeting(esc(args.name || 'there'))}
      ${paragraph(`We replied on ticket <strong>${esc(args.ticketNumber)}</strong> and need a little more from you to carry on.`)}
      ${warningBox(`If we don't hear back in ${args.closeInDays} day${args.closeInDays === 1 ? '' : 's'}, we'll close the ticket. You can always reply later to reopen it.`)}
      ${button('Reply on your ticket', args.ticketUrl)}
      ${signature()}
    `,
    `Ticket ${esc(args.ticketNumber)} needs your reply`
  ),
  text: `${REPLY_MARKER}\n\nHi ${args.name || 'there'},\n\nWe're waiting for your reply on ticket ${args.ticketNumber} ("${args.subject}"). If we don't hear back in ${args.closeInDays} day(s), we'll close it; reply any time to reopen it.\n\n${args.ticketUrl}`,
});

type SurveyGroup = 'fix' | 'billing' | 'access' | 'idea' | 'safety' | 'general';

const SURVEY_COPY: Record<
  SurveyGroup,
  { heading: string; question: string; yes: string; partly: string; no: string }
> = {
  fix: {
    heading: 'Is everything working now?',
    question: 'Did we fix the problem you reported?',
    yes: "Yes, it's fixed",
    partly: 'Partly',
    no: 'No, not yet',
  },
  billing: {
    heading: 'Was your billing question sorted?',
    question: 'Did we sort out your payment or billing question?',
    yes: 'Yes, sorted',
    partly: 'Partly',
    no: 'No, not sorted',
  },
  access: {
    heading: 'Can you get into your account?',
    question: 'Did we get your account working the way you need?',
    yes: "Yes, I'm in",
    partly: 'Partly',
    no: 'No, still stuck',
  },
  idea: {
    heading: 'Thanks for sharing your idea',
    question: 'How was your experience talking to us?',
    yes: 'Great',
    partly: 'Okay',
    no: 'Not good',
  },
  safety: {
    heading: 'Thank you for reporting it',
    question: 'Did we handle your report well?',
    yes: 'Yes',
    partly: 'Partly',
    no: 'No',
  },
  general: {
    heading: 'How did we do?',
    question: 'Did we answer your question?',
    yes: 'Yes, thanks',
    partly: 'Partly',
    no: 'No',
  },
};

/** After resolution: one question, three buttons, worded for the ticket's category. */
export const ticketSurvey = (args: {
  name: string | null;
  ticketNumber: string;
  subject: string;
  categoryLabel: string;
  surveyGroup: SurveyGroup;
  agentName: string | null;
  resolutionExcerpt: string | null;
  satisfiedUrl: string;
  neutralUrl: string;
  notSatisfiedUrl: string;
  ticketUrl: string;
}): EmailTemplate => {
  const copy = SURVEY_COPY[args.surveyGroup] ?? SURVEY_COPY.general;
  return {
    subject: ticketSubject(args.ticketNumber, copy.heading),
    html: emailLayout(
      `
      ${iconCircle('&#11088;', BRAND.successLight)}
      ${heading(copy.heading)}
      ${subtitle(`${esc(args.subject)} · ${esc(args.ticketNumber)}`)}
      ${greeting(esc(args.name || 'there'))}
      ${paragraph(`We've marked your <strong>${esc(args.categoryLabel.toLowerCase())}</strong> ticket as resolved${args.agentName ? `. ${esc(args.agentName)} looked after it` : ''}.`)}
      ${args.resolutionExcerpt ? messageBlock(esc(args.resolutionExcerpt), BRAND.success) : ''}
      ${paragraph(`<strong>${esc(copy.question)}</strong> One click tells us.`)}
      ${buttonRow([
        { text: `&#128578; ${esc(copy.yes)}`, href: args.satisfiedUrl, color: BRAND.success },
        {
          text: `&#128528; ${esc(copy.partly)}`,
          href: args.neutralUrl,
          color: '#d97706',
          variant: 'outline',
        },
        {
          text: `&#128577; ${esc(copy.no)}`,
          href: args.notSatisfiedUrl,
          color: BRAND.error,
          variant: 'outline',
        },
      ])}
      ${smallText('You can add a comment on the next page. Choosing "No" reopens the ticket and brings in a senior member of the team.')}
      ${paragraph(`Something else? <a href="${args.ticketUrl}" style="color:${BRAND.primary};">Open your ticket</a>.`)}
      ${signature()}
    `,
      `${copy.question} One click tells us.`
    ),
    text: `Hi ${args.name || 'there'},\n\nWe've marked your ticket ${args.ticketNumber} ("${args.subject}") as resolved.\n\n${copy.question}\n${copy.yes}: ${args.satisfiedUrl}\n${copy.partly}: ${args.neutralUrl}\n${copy.no}: ${args.notSatisfiedUrl}\n\nYour ticket: ${args.ticketUrl}`,
  };
};

// ── To staff ────────────────────────────────────────────────────────────

/** A new ticket in the queue. */
export const ticketNewAdmin = (args: {
  ticketNumber: string;
  subject: string;
  requesterName: string;
  requesterKind: string;
  email: string | null;
  categoryLabel: string;
  priority: string;
  sourceLabel: string;
  pageUrl: string | null;
  excerpt: string;
  attachmentCount: number;
  ticketId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/admin/tickets/${args.ticketId}`;
  return {
    subject: `[New ticket] ${args.ticketNumber}: ${args.subject}`,
    html: emailLayout(
      `
      ${iconCircle('&#128232;', '#eef2ff')}
      ${heading('New support ticket')}
      ${subtitle(`${esc(args.requesterName)} (${esc(args.requesterKind)}) needs help.`)}
      ${infoBox([
        { label: 'Ticket', value: esc(args.ticketNumber) },
        { label: 'Subject', value: esc(args.subject) },
        { label: 'Topic · priority', value: `${esc(args.categoryLabel)} · ${esc(args.priority)}` },
        {
          label: 'From',
          value: `${esc(args.requesterName)}${args.email ? ` &lt;${esc(args.email)}&gt;` : ''}`,
        },
        { label: 'Sent from', value: esc(args.sourceLabel) },
        ...(args.pageUrl ? [{ label: 'Page', value: esc(args.pageUrl) }] : []),
        ...(args.attachmentCount
          ? [{ label: 'Attachments', value: String(args.attachmentCount) }]
          : []),
      ])}
      ${messageBlock(esc(args.excerpt))}
      ${button('Open the ticket', url)}
      ${signature()}
    `,
      `New ticket ${esc(args.ticketNumber)} from ${esc(args.requesterName)}`
    ),
    text: `New ticket ${args.ticketNumber} from ${args.requesterName} (${args.requesterKind})\nSubject: ${args.subject}\nTopic: ${args.categoryLabel} · ${args.priority}\nSent from: ${args.sourceLabel}${args.pageUrl ? `\nPage: ${args.pageUrl}` : ''}\n\n${args.excerpt}\n\n${url}`,
  };
};

/** The requester replied (on the site or by email). */
export const ticketReplyAdmin = (args: {
  ticketNumber: string;
  subject: string;
  senderName: string;
  excerpt: string;
  viaEmail: boolean;
  attachmentCount: number;
  ticketId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/admin/tickets/${args.ticketId}`;
  return {
    subject: `[Reply] ${args.ticketNumber}: ${args.subject}`,
    html: emailLayout(
      `
      ${iconCircle('&#128172;', '#eef2ff')}
      ${heading(`New reply on ${esc(args.ticketNumber)}`)}
      ${subtitle(`${esc(args.senderName)} replied${args.viaEmail ? ' by email' : ''}.`)}
      ${messageBlock(esc(args.excerpt))}
      ${args.attachmentCount ? smallText(`&#128206; ${args.attachmentCount} attachment${args.attachmentCount === 1 ? '' : 's'}`) : ''}
      ${button('Open the ticket', url)}
      ${signature()}
    `,
      `${esc(args.senderName)} replied on ${esc(args.ticketNumber)}`
    ),
    text: `${args.senderName} replied on ${args.ticketNumber} (${args.subject})${args.viaEmail ? ' by email' : ''}:\n\n${args.excerpt}\n\n${url}`,
  };
};

/** A ticket was assigned to this agent. */
export const ticketAssignedAgent = (args: {
  agentName: string | null;
  ticketNumber: string;
  subject: string;
  requesterName: string;
  categoryLabel: string;
  priority: string;
  dueLabel: string | null;
  assignedBy: string | null;
  ticketId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/admin/tickets/${args.ticketId}`;
  return {
    subject: `[Assigned to you] ${args.ticketNumber}: ${args.subject}`,
    html: emailLayout(
      `
      ${iconCircle('&#128100;', '#eef2ff')}
      ${heading('A ticket is yours')}
      ${subtitle(args.assignedBy ? `${esc(args.assignedBy)} assigned it to you.` : 'It was assigned to you automatically.')}
      ${greeting(esc(args.agentName || 'there'))}
      ${infoBox([
        { label: 'Ticket', value: esc(args.ticketNumber) },
        { label: 'Subject', value: esc(args.subject) },
        { label: 'Requester', value: esc(args.requesterName) },
        { label: 'Topic · priority', value: `${esc(args.categoryLabel)} · ${esc(args.priority)}` },
        ...(args.dueLabel ? [{ label: 'Reply due', value: esc(args.dueLabel) }] : []),
      ])}
      ${button('Open the ticket', url)}
      ${signature()}
    `,
      `${esc(args.ticketNumber)} is assigned to you`
    ),
    text: `Ticket ${args.ticketNumber} ("${args.subject}") from ${args.requesterName} is assigned to you${args.assignedBy ? ` by ${args.assignedBy}` : ''}.${args.dueLabel ? ` Reply due: ${args.dueLabel}.` : ''}\n\n${url}`,
  };
};

/** A service-level target was missed. */
export const ticketSlaBreached = (args: {
  ticketNumber: string;
  subject: string;
  kind: 'first_response' | 'resolution';
  dueLabel: string;
  priority: string;
  assigneeName: string | null;
  ticketId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/admin/tickets/${args.ticketId}`;
  const what = args.kind === 'first_response' ? 'first reply' : 'resolution';
  return {
    subject: `[SLA missed] ${args.ticketNumber}: ${what} overdue`,
    html: emailLayout(
      `
      ${iconCircle('&#9200;', BRAND.errorLight)}
      ${heading(`The ${what} target was missed`)}
      ${subtitle(esc(args.subject))}
      ${dangerBox(`Ticket <strong>${esc(args.ticketNumber)}</strong> (${esc(args.priority)} priority) was due a ${what} by <strong>${esc(args.dueLabel)}</strong>.`)}
      ${infoBox([
        { label: 'Ticket', value: esc(args.ticketNumber) },
        { label: 'Assigned to', value: esc(args.assigneeName || 'Nobody yet') },
      ])}
      ${button('Open the ticket', url, BRAND.error)}
      ${signature()}
    `,
      `${esc(args.ticketNumber)}: ${what} overdue`
    ),
    text: `Ticket ${args.ticketNumber} ("${args.subject}", ${args.priority}) missed its ${what} target (due ${args.dueLabel}). Assigned to: ${args.assigneeName || 'nobody yet'}.\n\n${url}`,
  };
};

/** "Not satisfied": the ticket reopened and needs a senior look. */
export const ticketEscalation = (args: {
  ticketNumber: string;
  subject: string;
  categoryLabel: string;
  agentName: string | null;
  comment: string | null;
  ticketId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/admin/tickets/${args.ticketId}`;
  return {
    subject: `[Escalation] ${args.ticketNumber}: not satisfied`,
    html: emailLayout(
      `
      ${iconCircle('&#9888;', BRAND.errorLight)}
      ${heading('A requester is not satisfied')}
      ${subtitle(esc(args.subject))}
      ${dangerBox(`Ticket <strong>${esc(args.ticketNumber)}</strong> was rated <strong>not satisfied</strong>. It has been reopened and needs a review.`)}
      ${infoBox([
        { label: 'Ticket', value: esc(args.ticketNumber) },
        { label: 'Topic', value: esc(args.categoryLabel) },
        { label: 'Handled by', value: esc(args.agentName || 'Unassigned') },
      ])}
      ${args.comment ? messageBlock(esc(args.comment), BRAND.error) : ''}
      ${button('Review the ticket', url, BRAND.error)}
      ${signature()}
    `,
      `${esc(args.ticketNumber)} rated not satisfied`
    ),
    text: `Ticket ${args.ticketNumber} ("${args.subject}") was rated not satisfied and has been reopened.${args.comment ? `\n\nComment: ${args.comment}` : ''}\n\n${url}`,
  };
};

/** A review arrived (all, or only negative ones, per the help desk settings). */
export const ticketFeedbackAdmin = (args: {
  ticketNumber: string;
  subject: string;
  rating: 'SATISFIED' | 'NEUTRAL' | 'NOT_SATISFIED';
  comment: string | null;
  categoryLabel: string;
  agentName: string | null;
  requesterName: string;
  ticketId: string;
}): EmailTemplate => {
  const url = `${BRAND.url}/admin/tickets/${args.ticketId}`;
  const label =
    args.rating === 'SATISFIED'
      ? 'Satisfied'
      : args.rating === 'NEUTRAL'
        ? 'Neutral'
        : 'Not satisfied';
  const emoji =
    args.rating === 'SATISFIED'
      ? '&#128578;'
      : args.rating === 'NEUTRAL'
        ? '&#128528;'
        : '&#128577;';
  return {
    subject: `[Review: ${label}] ${args.ticketNumber}: ${args.subject}`,
    html: emailLayout(
      `
      ${iconCircle(emoji, args.rating === 'NOT_SATISFIED' ? BRAND.errorLight : BRAND.successLight)}
      ${heading(`New review: ${label.toLowerCase()}`)}
      ${subtitle(`${esc(args.requesterName)} rated ticket ${esc(args.ticketNumber)}.`)}
      ${infoBox([
        { label: 'Rating', value: `${emoji} ${label}` },
        { label: 'Ticket', value: `${esc(args.ticketNumber)}: ${esc(args.subject)}` },
        { label: 'Topic', value: esc(args.categoryLabel) },
        { label: 'Handled by', value: esc(args.agentName || 'Unassigned') },
      ])}
      ${args.comment ? messageBlock(esc(args.comment)) : smallText('No comment was left.')}
      ${button('Open the ticket', url)}
      ${signature()}
    `,
      `${esc(args.ticketNumber)} rated ${label.toLowerCase()}`
    ),
    text: `${args.requesterName} rated ticket ${args.ticketNumber} ("${args.subject}") ${label}.${args.comment ? `\n\nComment: ${args.comment}` : ''}\nTopic: ${args.categoryLabel}. Handled by: ${args.agentName || 'unassigned'}.\n\n${url}`,
  };
};
