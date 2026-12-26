import type {
  PLATFORM_WHATSAPP_LANGUAGE,
  PlatformWhatsappTemplate,
} from '../templates/whatsapp/platform-templates';

export interface EmailTemplate {
  subject: string;
  html: string;
  text: string;
}

export interface SmsTemplate {
  text: string;
}

export interface WhatsappTemplate {
  /** One of the platform's own: the console locks those (templates/whatsapp/platform-templates) */
  templateName: PlatformWhatsappTemplate;
  languageCode: typeof PLATFORM_WHATSAPP_LANGUAGE;
  components?: any[]; // WhatsApp specific component structure
  text?: string; // Fallback or direct message
}
