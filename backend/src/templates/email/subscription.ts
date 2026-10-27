import type { EmailTemplate } from '../../types/notification-templates';
import { emailLayout, heading, paragraph, button, BRAND } from './_layout';

/**
 * Double opt-in: an imported or off-platform address becomes eligible for
 * marketing email only after its owner presses the button
 * (services/email-optin.service.ts#requestDoubleOptIn).
 */
export const subscriptionConfirmEmail = (args: { confirmUrl: string }): EmailTemplate => ({
  subject: `Confirm your subscription to ${BRAND.name}`,
  html: emailLayout(
    `
        ${heading('Confirm your subscription')}
        ${paragraph(`Please confirm you'd like to receive emails from ${BRAND.name}.`)}
        ${button('Confirm subscription', args.confirmUrl)}
        ${paragraph('If you did not request this, you can ignore this email.')}
    `,
    'Confirm your subscription'
  ),
  text: `Confirm your subscription: ${args.confirmUrl}`,
});
