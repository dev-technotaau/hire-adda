import nodemailer from 'nodemailer';
import { env } from '../config/env';
import logger from '../config/logger';
import { isFeatureEnabled } from '../config/feature-flags';

interface EmailOptions {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}

// Create reusable transporter object using the default SMTP transport
const transporter = nodemailer.createTransport({
  host: env.SMTP_HOST || 'smtp.gmail.com',
  port: parseInt(env.SMTP_PORT || '587', 10),
  secure: env.SMTP_SECURE === 'true', // true for 465, false for other ports
  auth: {
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
  },
  tls: {
    // When connecting via K8s service (mailserver-external), validate cert
    // against the actual mail domain so TLS hostname check passes
    servername: 'mail.hireadda.in',
  },
});

/**
 * Send an email
 * @param options - Email options (to, subject, html, text)
 * @returns info about the sent message
 */
export const sendEmail = async (options: EmailOptions): Promise<any> => {
  try {
    if (!(await isFeatureEnabled('enableEmailNotifications'))) {
      logger.debug('Email disabled via feature flag — skipping');
      return { messageId: 'flag-disabled' };
    }

    if (env.NODE_ENV === 'test') {
      logger.info(`[TEST] Email sent to ${options.to}: ${options.subject}`);
      return { messageId: 'test-id' };
    }

    const info = await transporter.sendMail({
      from: `"${env.SMTP_FROM_NAME}" <${env.EMAIL_FROM}>`, // sender address
      to: options.to, // list of receivers
      replyTo: options.replyTo || env.EMAIL_REPLY_TO || env.EMAIL_FROM, // reply-to address
      subject: options.subject, // Subject line
      text: options.text, // plain text body
      html: options.html, // html body
    });

    logger.info(`Email sent: ${info.messageId}`);
    return info;
  } catch (error) {
    logger.error('Error sending email:', error);
    throw error;
  }
};

export interface RawEmailAttachment {
  filename: string;
  content: Buffer;
  contentType?: string;
}

export interface RawEmailOptions {
  fromName?: string;
  fromEmail?: string;
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  messageId?: string;
  /** VERP envelope-from (Return-Path) so a bounce DSN maps to the recipient. */
  envelopeFrom?: string;
  /** File attachments (already loaded into memory) — passed through to nodemailer. */
  attachments?: RawEmailAttachment[];
}

export interface RawEmailResult {
  messageId: string;
  accepted: string[];
  rejected: string[];
  response: string;
}

/**
 * Low-level send for the bulk/campaign path: supports a per-sender from-address,
 * custom headers (List-Unsubscribe / Precedence / X-HA-*), a stamped Message-ID,
 * and a VERP envelope-from. The transactional `sendEmail` above is unchanged.
 */
export const sendRawEmail = async (options: RawEmailOptions): Promise<RawEmailResult> => {
  if (!(await isFeatureEnabled('enableEmailNotifications'))) {
    logger.debug('Email disabled via feature flag — skipping raw send');
    return {
      messageId: 'flag-disabled',
      accepted: [],
      rejected: [options.to],
      response: 'disabled',
    };
  }
  if (env.NODE_ENV === 'test') {
    logger.info(`[TEST] Raw email to ${options.to}: ${options.subject}`);
    return { messageId: 'test-id', accepted: [options.to], rejected: [], response: 'test' };
  }

  const fromName = options.fromName || env.SMTP_FROM_NAME;
  const fromEmail = options.fromEmail || env.EMAIL_FROM;
  const info = await transporter.sendMail({
    from: `"${fromName}" <${fromEmail}>`,
    to: options.to,
    replyTo: options.replyTo || env.EMAIL_REPLY_TO || fromEmail,
    subject: options.subject,
    text: options.text,
    html: options.html,
    headers: options.headers,
    ...(options.messageId ? { messageId: options.messageId } : {}),
    ...(options.envelopeFrom ? { envelope: { from: options.envelopeFrom, to: options.to } } : {}),
    ...(options.attachments?.length ? { attachments: options.attachments } : {}),
  });

  return {
    messageId: info.messageId,
    accepted: (info.accepted as string[]) || [],
    rejected: (info.rejected as string[]) || [],
    response: info.response || '',
  };
};

/**
 * Verify transporter connection
 */
export const verifyEmailConnection = async (): Promise<boolean> => {
  try {
    if (env.NODE_ENV === 'test') return true;
    await transporter.verify();
    logger.info('Email service connected');
    return true;
  } catch (error) {
    logger.error('Email service connection failed:', error);
    return false;
  }
};

export const emailService = {
  sendEmail,
  verifyEmailConnection,
};
