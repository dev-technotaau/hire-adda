import type { EmailTemplate } from '../../types/notification-templates';
import {
  emailLayout,
  heading,
  subtitle,
  paragraph,
  greeting,
  signature,
  button,
  smallText,
  iconCircle,
  infoBox,
  successBox,
  warningBox,
  dangerBox,
} from './_layout';

/**
 * Employer team emails (services/team.service.ts): the invitation and what
 * the invitee did with it, a member's access changing (role and
 * permissions, suspension, removal), someone leaving, and the company
 * changing hands. Everything a person typed is escaped.
 */

const esc = (s: string | null | undefined) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const multiline = (s: string) => esc(s).replace(/\r?\n/g, '<br>');

/** "23 October 2026" in India time. */
const longDate = (d: Date) =>
  d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

const ROLE_LABEL: Record<string, string> = {
  OWNER: 'Owner',
  ADMIN: 'Admin',
  RECRUITER: 'Recruiter',
  HIRING_MANAGER: 'Hiring Manager',
  BILLING_MANAGER: 'Billing Manager',
  VIEWER: 'Viewer',
};

const roleLabel = (role: string) => ROLE_LABEL[role] ?? role;
const withArticle = (role: string) => {
  const label = roleLabel(role);
  return `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`;
};

/** "Post and edit jobs, See applicants, …" (at most six, then "and N more"). */
const permissionList = (labels: string[]) =>
  labels.length > 6
    ? `${labels.slice(0, 6).join(', ')} and ${labels.length - 6} more`
    : labels.join(', ');

// ── The invitation ──────────────────────────────────────────────────────

/**
 * Sent when a company invites someone to its team. The button opens the
 * invitation page, where they see what they're asked to do and accept or
 * decline (signing in or creating an account first).
 */
export const teamInviteEmail = (args: {
  recipientName?: string;
  companyName: string;
  inviterName?: string;
  role: string;
  acceptUrl: string;
  expiresInDays: number;
  /** Their job title at the company, if the inviter gave one */
  title?: string | null;
  /** The inviter's note */
  message?: string | null;
  /** What the role lets them do, in words */
  permissionLabels?: string[];
}): EmailTemplate => {
  const from = args.inviterName
    ? `<strong>${esc(args.inviterName)}</strong> from <strong>${esc(args.companyName)}</strong> invited you`
    : `<strong>${esc(args.companyName)}</strong> invited you`;
  const can = args.permissionLabels?.length
    ? `You'll be able to: ${esc(permissionList(args.permissionLabels))}.`
    : '';
  return {
    subject: `Join ${args.companyName} on Hire Adda`,
    html: emailLayout(
      `
      ${iconCircle('&#128101;', '#eff6ff')}
      ${heading(`Join ${esc(args.companyName)} on Hire Adda`)}
      ${subtitle(`You're invited as ${esc(withArticle(args.role))}.`)}
      ${greeting(esc(args.recipientName ?? 'there'))}
      ${paragraph(`${from} to hire with them on Hire Adda: one shared workspace for their jobs, applicants and plan.`)}
      ${infoBox([
        { label: 'Company', value: esc(args.companyName) },
        { label: 'Role', value: esc(roleLabel(args.role)) },
        ...(args.title ? [{ label: 'Title', value: esc(args.title) }] : []),
      ])}
      ${args.message ? paragraph(`<em>“${multiline(args.message)}”</em>`) : ''}
      ${can ? paragraph(can) : ''}
      ${button('See the invitation', args.acceptUrl)}
      ${smallText(`The invitation is open for ${args.expiresInDays} days. Sign in with this email address (or create an account with it) to accept. If you don't know ${esc(args.companyName)}, ignore this email or decline it.`)}
      ${signature()}
    `,
      `${args.companyName} invited you to its team on Hire Adda.`
    ),
    text: `${args.inviterName ? `${args.inviterName} from ` : ''}${args.companyName} invited you to its team on Hire Adda as ${withArticle(args.role)}.${args.title ? ` Title: ${args.title}.` : ''}${args.message ? `\n\n"${args.message}"` : ''}${args.permissionLabels?.length ? `\n\nYou'll be able to: ${permissionList(args.permissionLabels)}.` : ''}\n\nSee the invitation (open for ${args.expiresInDays} days): ${args.acceptUrl}`,
  };
};

/** To the inviter: the invitee accepted and is on the team. */
export const teamInviteAcceptedEmail = (args: {
  name: string;
  companyName: string;
  memberName: string;
  memberEmail: string;
  role: string;
  teamUrl: string;
}): EmailTemplate => ({
  subject: `${args.memberName} joined ${args.companyName} on Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#127881;', '#ecfdf5')}
    ${heading('Your invitation was accepted')}
    ${subtitle(`${esc(args.memberName)} is on the team.`)}
    ${greeting(esc(args.name))}
    ${successBox(`<strong>${esc(args.memberName)}</strong> (${esc(args.memberEmail)}) joined ${esc(args.companyName)} as ${esc(withArticle(args.role))}.`)}
    ${button('See the team', args.teamUrl)}
    ${signature()}
  `,
    `${args.memberName} joined ${args.companyName}.`
  ),
  text: `${args.memberName} (${args.memberEmail}) accepted your invitation and joined ${args.companyName} as ${withArticle(args.role)}. See the team: ${args.teamUrl}`,
});

/** To the inviter: the invitee declined. */
export const teamInviteDeclinedEmail = (args: {
  name: string;
  companyName: string;
  inviteeEmail: string;
  reason?: string | null;
  requestsUrl: string;
}): EmailTemplate => ({
  subject: `${args.inviteeEmail} declined the invitation to ${args.companyName}`,
  html: emailLayout(
    `
    ${iconCircle('&#128172;', '#f3f4f6')}
    ${heading('Invitation declined')}
    ${subtitle(`${esc(args.inviteeEmail)} won't be joining the team.`)}
    ${greeting(esc(args.name))}
    ${paragraph(`${esc(args.inviteeEmail)} declined the invitation to join ${esc(args.companyName)} on Hire Adda.`)}
    ${args.reason ? infoBox([{ label: 'Their note', value: multiline(args.reason) }]) : ''}
    ${button('See invitations', args.requestsUrl)}
    ${signature()}
  `,
    `${args.inviteeEmail} declined the invitation.`
  ),
  text: `${args.inviteeEmail} declined the invitation to join ${args.companyName} on Hire Adda.${args.reason ? `\n\nTheir note: ${args.reason}` : ''}\n\n${args.requestsUrl}`,
});

/** To the invitee: the company withdrew the invitation. */
export const teamInviteRevokedEmail = (args: { companyName: string }): EmailTemplate => ({
  subject: `Your invitation to ${args.companyName} was withdrawn`,
  html: emailLayout(
    `
    ${iconCircle('&#128172;', '#f3f4f6')}
    ${heading('Invitation withdrawn')}
    ${subtitle(`${esc(args.companyName)} withdrew its invitation.`)}
    ${paragraph(`The invitation to join ${esc(args.companyName)}'s team on Hire Adda no longer works. If you think that's a mistake, ask the person who invited you to send a new one.`)}
    ${signature()}
  `,
    `${args.companyName} withdrew its invitation.`
  ),
  text: `${args.companyName} withdrew its invitation to join its team on Hire Adda. If you think that's a mistake, ask the person who invited you to send a new one.`,
});

// ── A member's access ───────────────────────────────────────────────────

/** To a member: their role or permissions changed. */
export const teamAccessChangedEmail = (args: {
  name: string;
  companyName: string;
  changedBy: string;
  previousRole: string;
  role: string;
  permissionLabels: string[];
  dashboardUrl: string;
}): EmailTemplate => {
  const roleChanged = args.previousRole !== args.role;
  return {
    subject: `Your access to ${args.companyName} changed`,
    html: emailLayout(
      `
      ${iconCircle('&#128273;', '#eef2ff')}
      ${heading('Your access changed')}
      ${subtitle(`${esc(args.changedBy)} updated what you can do at ${esc(args.companyName)}.`)}
      ${greeting(esc(args.name))}
      ${infoBox([
        {
          label: 'Role',
          value: roleChanged
            ? `${esc(roleLabel(args.previousRole))} → <strong>${esc(roleLabel(args.role))}</strong>`
            : esc(roleLabel(args.role)),
        },
        {
          label: 'You can',
          value: args.permissionLabels.length
            ? esc(permissionList(args.permissionLabels))
            : 'See the workspace',
        },
      ])}
      ${button('Open your dashboard', args.dashboardUrl)}
      ${smallText("If this looks wrong, speak to your company's owner or an admin.")}
      ${signature()}
    `,
      `Your access to ${args.companyName} changed.`
    ),
    text: `${args.changedBy} updated your access to ${args.companyName} on Hire Adda. Role: ${roleChanged ? `${roleLabel(args.previousRole)} → ${roleLabel(args.role)}` : roleLabel(args.role)}. You can: ${args.permissionLabels.length ? permissionList(args.permissionLabels) : 'see the workspace'}. ${args.dashboardUrl}`,
  };
};

/** To a member: their seat was suspended (by the company, or by Hire Adda's support team). */
export const teamMemberSuspendedEmail = (args: {
  name: string;
  companyName: string;
  reason?: string | null;
  byPlatform?: boolean;
}): EmailTemplate => ({
  subject: `Your access to ${args.companyName} is suspended`,
  html: emailLayout(
    `
    ${iconCircle('&#9208;&#65039;', '#fff7ed')}
    ${heading('Access suspended')}
    ${subtitle(args.byPlatform ? `Hire Adda's support team suspended your seat on ${esc(args.companyName)}'s team.` : `${esc(args.companyName)} suspended your seat on its team.`)}
    ${greeting(esc(args.name))}
    ${warningBox(`You can't work in ${esc(args.companyName)}'s jobs, applicants or plan until your access is reactivated. Your Hire Adda account itself is unaffected.`)}
    ${args.reason ? infoBox([{ label: 'Reason', value: multiline(args.reason) }]) : ''}
    ${smallText(args.byPlatform ? 'Questions? Write to support@hireadda.in.' : "Questions? Speak to your company's owner or an admin.")}
    ${signature()}
  `,
    `Your access to ${args.companyName} is suspended.`
  ),
  text: `${args.byPlatform ? `Hire Adda's support team suspended your seat on ${args.companyName}'s team` : `${args.companyName} suspended your seat on its Hire Adda team`}: you can't work in its jobs, applicants or plan until your access is reactivated.${args.reason ? `\n\nReason: ${args.reason}` : ''}`,
});

/** To a member: their seat is active again. */
export const teamMemberReactivatedEmail = (args: {
  name: string;
  companyName: string;
  dashboardUrl: string;
  byPlatform?: boolean;
}): EmailTemplate => ({
  subject: `Your access to ${args.companyName} is back`,
  html: emailLayout(
    `
    ${iconCircle('&#9989;', '#ecfdf5')}
    ${heading('Access restored')}
    ${subtitle(args.byPlatform ? `Hire Adda's support team reactivated your seat on ${esc(args.companyName)}'s team.` : `${esc(args.companyName)} reactivated your seat.`)}
    ${greeting(esc(args.name))}
    ${successBox(`You can work in ${esc(args.companyName)}'s workspace again.`)}
    ${button('Open your dashboard', args.dashboardUrl)}
    ${signature()}
  `,
    `Your access to ${args.companyName} is back.`
  ),
  text: `${args.byPlatform ? `Hire Adda's support team reactivated your seat on ${args.companyName}'s team` : `${args.companyName} reactivated your seat`}: you can work in its workspace on Hire Adda again. ${args.dashboardUrl}`,
});

/** To a member: they were removed from the team. */
export const teamMemberRemovedEmail = (args: {
  name: string;
  companyName: string;
  reason?: string | null;
  dashboardUrl: string;
  byPlatform?: boolean;
  /** Hire Adda's support team keeps them off this company's team */
  keptOff?: boolean;
}): EmailTemplate => ({
  subject: `You were removed from ${args.companyName}'s team`,
  html: emailLayout(
    `
    ${iconCircle('&#128075;', '#f3f4f6')}
    ${heading('Removed from the team')}
    ${subtitle(`You're no longer on ${esc(args.companyName)}'s team.`)}
    ${greeting(esc(args.name))}
    ${paragraph(`${args.byPlatform ? `Hire Adda's support team removed you from ${esc(args.companyName)}'s team` : `${esc(args.companyName)} removed you from its team on Hire Adda`}, so you no longer have access to its jobs, applicants or plan. Your Hire Adda account stays yours: you can join another company or set up your own.`)}
    ${args.reason ? infoBox([{ label: 'Reason', value: multiline(args.reason) }]) : ''}
    ${args.keptOff ? paragraph(`You can't join ${esc(args.companyName)}'s team again. If you think this is a mistake, write to support@hireadda.in.`) : ''}
    ${button('Open Hire Adda', args.dashboardUrl)}
    ${signature()}
  `,
    `You were removed from ${args.companyName}'s team.`
  ),
  text: `${args.byPlatform ? `Hire Adda's support team removed you from ${args.companyName}'s team` : `${args.companyName} removed you from its team on Hire Adda`}: you no longer have access to its jobs, applicants or plan. Your account stays yours.${args.reason ? `\n\nReason: ${args.reason}` : ''}${args.keptOff ? `\n\nYou can't join ${args.companyName}'s team again. If you think this is a mistake, write to support@hireadda.in.` : ''}\n\n${args.dashboardUrl}`,
});

/** To the owner and admins: a member left the team. */
export const teamMemberLeftEmail = (args: {
  name: string;
  companyName: string;
  memberName: string;
  memberEmail: string;
  reason?: string | null;
  teamUrl: string;
}): EmailTemplate => ({
  subject: `${args.memberName} left ${args.companyName}'s team`,
  html: emailLayout(
    `
    ${iconCircle('&#128075;', '#f3f4f6')}
    ${heading('A member left the team')}
    ${subtitle(`${esc(args.memberName)} is no longer on the team.`)}
    ${greeting(esc(args.name))}
    ${paragraph(`<strong>${esc(args.memberName)}</strong> (${esc(args.memberEmail)}) left ${esc(args.companyName)}'s team on Hire Adda. The jobs they posted stay with the company.`)}
    ${args.reason ? infoBox([{ label: 'Their note', value: multiline(args.reason) }]) : ''}
    ${button('See the team', args.teamUrl)}
    ${signature()}
  `,
    `${args.memberName} left the team.`
  ),
  text: `${args.memberName} (${args.memberEmail}) left ${args.companyName}'s team on Hire Adda. The jobs they posted stay with the company.${args.reason ? `\n\nTheir note: ${args.reason}` : ''}\n\n${args.teamUrl}`,
});

// ── The company changing hands ──────────────────────────────────────────

/**
 * To the new owner: the company was handed to them. The plan, credits,
 * billing history and billing details moved with it.
 */
export const teamOwnershipTransferredEmail = (args: {
  recipientName?: string;
  companyName: string;
  previousOwnerName?: string;
  dashboardUrl: string;
  /** Autopay was on the previous owner's payment method and was switched off */
  autopayStopped?: boolean;
  /** Hire Adda's support team made the change (at the company's request) */
  byPlatform?: boolean;
  /** The previous owner stays on the team as an Admin (the default) */
  previousOwnerKept?: boolean;
}): EmailTemplate => ({
  subject: `You're now the owner of ${args.companyName} on Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#128081;', '#fef3c7')}
    ${heading(`You now own ${esc(args.companyName)}`)}
    ${subtitle('The company was handed over to your account.')}
    ${greeting(esc(args.recipientName ?? 'there'))}
    ${paragraph(
      args.byPlatform
        ? `Hire Adda's support team made you the owner of <strong>${esc(args.companyName)}</strong>. You now hold every permission, including the team, billing and handing the company on.`
        : args.previousOwnerName
          ? `<strong>${esc(args.previousOwnerName)}</strong> handed <strong>${esc(args.companyName)}</strong> over to you. You now hold every permission, including the team, billing and handing the company on.`
          : `<strong>${esc(args.companyName)}</strong> was handed over to you. You now hold every permission, including the team, billing and handing the company on.`
    )}
    ${paragraph(`The company's plan, credits, orders, invoices and billing details are now on your account. ${args.previousOwnerKept === false ? 'The previous owner is no longer on the team.' : 'The previous owner stays on the team as an Admin; you can change that from the team page.'}`)}
    ${args.autopayStopped ? warningBox("Autopay for the company's plan was on the previous owner's payment method, so it was switched off. Renew from Billing, or set up autopay with your own payment method.") : ''}
    ${button('Open your dashboard', args.dashboardUrl)}
    ${smallText("If you didn't expect this, contact our support team straight away.")}
    ${signature()}
  `,
    `You're now the owner of ${args.companyName}.`
  ),
  text: `${args.byPlatform ? `Hire Adda's support team made you the owner of ${args.companyName}` : `${args.previousOwnerName ? `${args.previousOwnerName} handed` : 'Ownership of'} ${args.companyName} ${args.previousOwnerName ? 'over to you' : 'was handed over to you'}`} on Hire Adda. The plan, credits, orders, invoices and billing details are now on your account.${args.autopayStopped ? " Autopay was on the previous owner's payment method and was switched off: renew from Billing or set up your own." : ''} ${args.dashboardUrl}`,
});

/** To the previous owner: confirmation of the handover. */
export const teamOwnershipHandedOverEmail = (args: {
  name: string;
  companyName: string;
  newOwnerName: string;
  newOwnerEmail: string;
  at: Date;
  dashboardUrl: string;
}): EmailTemplate => ({
  subject: `You handed ${args.companyName} over to ${args.newOwnerName}`,
  html: emailLayout(
    `
    ${iconCircle('&#128273;', '#eef2ff')}
    ${heading('Company handed over')}
    ${subtitle(`${esc(args.newOwnerName)} now owns ${esc(args.companyName)}.`)}
    ${greeting(esc(args.name))}
    ${infoBox([
      { label: 'New owner', value: `${esc(args.newOwnerName)} (${esc(args.newOwnerEmail)})` },
      { label: 'When', value: esc(longDate(args.at)) },
    ])}
    ${paragraph("You stay on the team as an Admin. The company's plan, credits and billing moved to the new owner; your saved payment methods stay yours.")}
    ${dangerBox("If you didn't do this, contact our support team straight away and change your password.")}
    ${button('Open your dashboard', args.dashboardUrl)}
    ${signature()}
  `,
    `You handed ${args.companyName} over.`
  ),
  text: `You handed ${args.companyName} over to ${args.newOwnerName} (${args.newOwnerEmail}) on ${longDate(args.at)}. You stay on the team as an Admin; the plan, credits and billing moved to the new owner. If you didn't do this, contact support straight away. ${args.dashboardUrl}`,
});

/**
 * To the previous owner: Hire Adda's support team moved the company to
 * another member (the owner had left, or couldn't be reached, and the
 * company asked).
 */
export const teamOwnershipReassignedEmail = (args: {
  name: string;
  companyName: string;
  newOwnerName: string;
  newOwnerEmail: string;
  reason: string;
  at: Date;
  /** They stay on the team as an Admin */
  kept: boolean;
  dashboardUrl: string;
}): EmailTemplate => ({
  subject: `${args.companyName} has a new owner on Hire Adda`,
  html: emailLayout(
    `
    ${iconCircle('&#128273;', '#eef2ff')}
    ${heading('The company has a new owner')}
    ${subtitle(`Hire Adda's support team moved ${esc(args.companyName)} to ${esc(args.newOwnerName)}.`)}
    ${greeting(esc(args.name))}
    ${infoBox([
      { label: 'New owner', value: `${esc(args.newOwnerName)} (${esc(args.newOwnerEmail)})` },
      { label: 'When', value: esc(longDate(args.at)) },
      { label: 'Reason', value: multiline(args.reason) },
    ])}
    ${paragraph(
      args.kept
        ? "You stay on the team as an Admin. The company's plan, credits and billing moved to the new owner; your saved payment methods stay yours."
        : "You're no longer on the company's team. Its plan, credits and billing moved to the new owner; your saved payment methods and your Hire Adda account stay yours."
    )}
    ${dangerBox('If you think this is a mistake, write to support@hireadda.in straight away.')}
    ${button('Open Hire Adda', args.dashboardUrl)}
    ${signature()}
  `,
    `${args.companyName} has a new owner.`
  ),
  text: `Hire Adda's support team moved ${args.companyName} to ${args.newOwnerName} (${args.newOwnerEmail}) on ${longDate(args.at)}.\n\nReason: ${args.reason}\n\n${args.kept ? 'You stay on the team as an Admin.' : "You're no longer on the company's team."} The plan, credits and billing moved to the new owner. If you think this is a mistake, write to support@hireadda.in. ${args.dashboardUrl}`,
});

/**
 * To the company's owner: Hire Adda's support team changed something on
 * their team (a member's access, a suspension, a removal, an invitation).
 */
export const teamPlatformChangeEmail = (args: {
  name: string;
  companyName: string;
  /** "suspended Priya Verma (priya@acme.in)" */
  summary: string;
  reason?: string | null;
  /** What it means for the company, when that isn't obvious */
  note?: string | null;
  teamUrl: string;
}): EmailTemplate => ({
  subject: `Hire Adda's support team changed ${args.companyName}'s team`,
  html: emailLayout(
    `
    ${iconCircle('&#128737;&#65039;', '#eef2ff')}
    ${heading('A change to your team')}
    ${subtitle(`Hire Adda's support team made a change to ${esc(args.companyName)}'s team.`)}
    ${greeting(esc(args.name))}
    ${paragraph(`Hire Adda's support team ${esc(args.summary)}.`)}
    ${args.note ? paragraph(esc(args.note)) : ''}
    ${args.reason ? infoBox([{ label: 'Reason', value: multiline(args.reason) }]) : ''}
    ${button('See the team', args.teamUrl)}
    ${smallText('Questions about it? Write to support@hireadda.in.')}
    ${signature()}
  `,
    `Hire Adda's support team changed your team.`
  ),
  text: `Hire Adda's support team ${args.summary} on ${args.companyName}'s team.${args.note ? ` ${args.note}` : ''}${args.reason ? `\n\nReason: ${args.reason}` : ''}\n\nQuestions? Write to support@hireadda.in. ${args.teamUrl}`,
});
