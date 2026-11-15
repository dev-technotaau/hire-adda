import { Role, type PlanCategory } from '@prisma/client';
import { prisma } from '../../config/prisma';
import logger from '../../config/logger';
import { hiringEnquiryService } from '../hiring-enquiry.service';
import { listPublicPlans } from '../plan.service';
import { getSupportSettings } from '../support-settings.service';
import { sendSessionMessage } from '../whatsapp-send.service';
import { verifiedAccountFor } from './account';
import {
  EMPTY_ABOUT,
  PLAN_CATEGORY_SERVICE,
  SERVICE_PLAN_CATEGORY,
  TALK_ID,
  aboutOf,
  aboutProblem,
  aboutScreen,
  hiringEnquiryDesign,
  openingsLabel,
  planPrice,
  planScreen,
  positionsOf,
  recommend,
  type EnquiryPlan,
  type EnquiryService,
} from './hiring-enquiry.design';
import type { FlowCompletionContext, FlowDataSource } from './types';

/**
 * Employer hiring enquiry: a business tells Hire Adda who it needs, sees what we
 * suggest with the plans that fit, and sends a hiring enquiry, without leaving
 * WhatsApp.
 *
 * The finished form becomes an ordinary hiring enquiry (hiringEnquiryService
 * create): numbered, scored, assigned, emailed to the team and the customer, in
 * the same pipeline as the website form. Its source reads "WhatsApp form", and
 * the reply arrives here, in the chat, instead of as a WhatsApp template.
 *
 * Only an account that verified this number pre-fills the form (account.ts), and
 * only an employer's: a number typed into someone else's profile must not hand
 * out that person's name and email.
 */

async function plansFor(service: EnquiryService): Promise<EnquiryPlan[]> {
  const category = SERVICE_PLAN_CATEGORY[service];
  if (!category) return [];
  try {
    const plans = await listPublicPlans({ category: category as PlanCategory });
    return plans.filter((p) => !p.isCustom) as EnquiryPlan[];
  } catch (err) {
    // The suggestion still stands without prices; "talk to our team" is always there
    logger.warn(`Hiring enquiry form: plans unavailable: ${(err as Error).message}`);
    return [];
  }
}

/** A verified employer's own details, to save typing them on a phone. */
async function prefill(contactId: string) {
  const account = await verifiedAccountFor(contactId);
  if (!account || account.role !== Role.EMPLOYER) return EMPTY_ABOUT;
  const company = await (await import('../employer-context.service'))
    .findAccessibleCompany(account.id, { companyName: true })
    .catch(() => null);
  return {
    ...EMPTY_ABOUT,
    // 'My Company' is the placeholder a new employer account starts with
    company:
      company?.companyName && company.companyName !== 'My Company' ? company.companyName : '',
    name: [account.firstName, account.lastName].filter(Boolean).join(' '),
    email: account.email,
  };
}

const say = (ctx: FlowCompletionContext, text: string) =>
  sendSessionMessage(ctx.conversationId, null, { type: 'text', text });

/** The same enquiry sent twice in a row (a double tap, the form re-opened): keep the first. */
const REPEAT_WINDOW_MS = 30 * 60 * 1000;

export const hiringEnquiry: FlowDataSource = {
  key: 'hiring_enquiry',
  label: 'Employer hiring enquiry',
  description:
    'Employers say who they need; the form suggests a service with the matching plans and sends a hiring enquiry to your sales team.',
  defaultName: 'Hire with us',
  categories: ['LEAD_GENERATION'],
  flowJson: hiringEnquiryDesign,
  answerFields: {
    plan: {
      label: 'Interested in',
      lookup: 'plan',
      values: { [TALK_ID]: 'Talk to our team first' },
    },
  },

  async init(ctx) {
    return aboutScreen(await prefill(ctx.contactId));
  },

  async exchange(ctx, screen, data) {
    if (screen !== 'ABOUT') {
      logger.warn(
        `Hiring enquiry form: data exchange from unknown screen "${screen}" (flow ${ctx.flow.id})`
      );
      return aboutScreen(await prefill(ctx.contactId));
    }
    const about = aboutOf(data);
    const problem = aboutProblem(about);
    if (problem) return aboutScreen(about, problem);
    const service = recommend(about.openings, about.timeline);
    return planScreen(about, service, await plansFor(service));
  },

  async complete(ctx, answers) {
    const about = aboutOf(answers);
    const problem = aboutProblem(about);
    if (problem) {
      // Only a tampered or truncated reply gets here: PLAN is reached through the same check
      logger.warn(
        `Hiring enquiry form: completed with bad answers (${problem}) on flow ${ctx.flow.id}`
      );
      await say(
        ctx,
        `Sorry, we couldn't send your enquiry: ${problem} Please open the form again, or just tell us here who you're hiring.`
      );
      return;
    }
    // A customer whose number WhatsApp withholds (a username) has none for us to
    // call back on: ask for one rather than filing an enquiry nobody can return.
    if (!ctx.phone) {
      await say(
        ctx,
        "Thanks! WhatsApp doesn't show us your phone number. Please reply with a number we can call you on, and tell us who you're hiring."
      );
      return;
    }
    const digits = ctx.phone.replace(/\D/g, '');
    const phone = `+${digits}`;
    const service = recommend(about.openings, about.timeline);
    const planId = typeof answers.plan === 'string' ? answers.plan.trim() : '';
    const plan =
      planId && planId !== TALK_ID && /^[A-Za-z0-9-]{8,64}$/.test(planId)
        ? await prisma.plan.findFirst({
            where: { id: planId, isPublic: true },
            select: {
              id: true,
              name: true,
              category: true,
              billingCycle: true,
              basePricePaise: true,
              currency: true,
              gstRatePercent: true,
              gstInclusive: true,
              validityDays: true,
              requiresQuote: true,
              shortDescription: true,
            },
          })
        : null;
    const note = typeof answers.message === 'string' ? answers.message.trim().slice(0, 2000) : '';
    const message = [
      `Openings: ${openingsLabel(about.openings) ?? 'not given'}`,
      plan
        ? `Interested in: ${plan.name} (${planPrice(plan as EnquiryPlan)})`
        : 'Wants to talk to the team before picking a plan',
      note ? `\n${note}` : null,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');

    try {
      const account = await verifiedAccountFor(ctx.contactId);
      const requester =
        account && account.role === Role.EMPLOYER ? { id: account.id, role: Role.EMPLOYER } : null;

      const repeat = await prisma.hiringEnquiry.findFirst({
        where: {
          phone,
          email: about.email,
          hiringFor: { equals: about.role, mode: 'insensitive' },
          createdAt: { gte: new Date(Date.now() - REPEAT_WINDOW_MS) },
        },
        select: { enquiryNumber: true },
        orderBy: { createdAt: 'desc' },
      });
      const enquiry =
        repeat ??
        (await hiringEnquiryService.create(
          {
            contactName: about.name,
            email: about.email,
            phone,
            companyName: about.company,
            hiringFor: about.role,
            positions: positionsOf(about.openings),
            locations: about.city ? [about.city] : [],
            timeline: about.timeline,
            services: [plan ? (PLAN_CATEGORY_SERVICE[plan.category] ?? service) : service],
            message,
            preferredContact: 'WHATSAPP',
            context: { surface: 'whatsapp-flow', pageTitle: ctx.flow.name },
          },
          requester,
          // The thank-you below is the receipt here; a template on top would repeat it
          { skipWhatsappReceipt: true }
        ));

      const settings = await getSupportSettings().catch(() => null);
      const hours = settings?.enquiries.firstContactHours;
      const when =
        typeof hours === 'number' && hours > 0
          ? `within ${hours} business hour${hours === 1 ? '' : 's'}`
          : 'soon';
      const first = about.name.split(/\s+/)[0];
      await say(
        ctx,
        `Thank you, ${first}! Your hiring enquiry *${enquiry.enquiryNumber}* has reached our team. ` +
          `We'll get in touch ${when}, here on WhatsApp or at ${about.email}.`
      );
    } catch (err) {
      logger.error(`Hiring enquiry form: could not create the enquiry: ${(err as Error).message}`);
      await say(
        ctx,
        "Sorry, we couldn't send your enquiry just now. Please tell us here who you're hiring and our team will take it from there."
      ).catch(() => {});
    }
  },
};
