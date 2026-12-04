import { prisma } from '../config/prisma';
import { diffChanges, type AuditChanges } from '../audit/diff';
import { AppError } from '../middleware/error';
import { assertMay, type Actor } from './access';
import { communityAudit } from './audit';
import { CONTENT_LIMITS } from './content';
import { afterSwitchedOn, refreshLists } from './fresh';
import { mediaView } from './media';
import { namesOf, type Person } from './people';
import type { PublisherView } from './publisher';
import {
  COMMUNITY_SETTINGS_KEY,
  defaultPublisher,
  getSettings,
  loadSettings,
  saveSettings,
  type CommunitySettings,
} from './settings';

/** The panel's Settings page (PLAN.md 6.9), and what the editor needs from it. */

export interface SettingsPage {
  settings: CommunitySettings;
  updatedAt: string | null;
  updatedBy: Person | null;
  /** The publisher's picture, as posts show it */
  publisher: PublisherView;
}

/** The address of the default publisher's own logo, when it has one. */
export async function logoUrl(settings: CommunitySettings): Promise<string | null> {
  if (!settings.publisher.logoId) return null;
  const logo = await prisma.communityMedia.findUnique({
    where: { id: settings.publisher.logoId },
  });
  return logo && logo.status === 'READY' && !logo.deleteAfter ? mediaView(logo).url : null;
}

export async function settingsPage(): Promise<SettingsPage> {
  const { settings, updatedAt, updatedBy } = await loadSettings();
  const [people, logo] = await Promise.all([namesOf([updatedBy]), logoUrl(settings)]);
  return {
    settings,
    updatedAt,
    updatedBy: people(updatedBy),
    publisher: defaultPublisher(settings, logo),
  };
}

/** Every setting by its section and name, for the audit log's before and after. */
const flat = (settings: CommunitySettings): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(settings).flatMap(([section, values]) =>
      Object.entries(values).map(([name, value]) => [`${section}.${name}`, value])
    )
  );

/**
 * Save the settings. Visitors get them at once. Switching the page on also
 * tells search engines about the feed and the posts published while it was
 * off.
 */
export async function updateSettings(
  input: unknown,
  lastSeen: string | null,
  actor: Actor
): Promise<SettingsPage> {
  assertMay(actor, 'community.settings.edit');
  const logoId = (input as Partial<CommunitySettings> | null)?.publisher?.logoId ?? null;
  if (logoId) {
    const logo = await prisma.communityMedia.findUnique({ where: { id: logoId } });
    const usable =
      logo?.kind === 'PICTURE' && logo.status === 'READY' && !logo.deleteAfter && !logo.postId;
    if (!usable) {
      throw new AppError(
        'The logo is no longer available. Add it again.',
        409,
        'COMMUNITY_MEDIA_GONE'
      );
    }
  }
  const { before, saved } = await saveSettings(input, { lastSeen, actorId: actor.id });
  const changes: AuditChanges | null = diffChanges(flat(before), flat(saved.settings));
  if (changes) {
    await communityAudit('COMMUNITY_SETTINGS_UPDATED', {
      actor,
      entity: 'SystemConfig',
      entityId: COMMUNITY_SETTINGS_KEY,
      changes,
    });
    await refreshLists();
    if (!before.page.on && saved.settings.page.on) await afterSwitchedOn();
  }
  return settingsPage();
}

/** What the post forms need, for staff who can write posts but not see Settings. */
export interface EditorSetup {
  posting: CommunitySettings['posting'];
  reactions: Pick<CommunitySettings['reactions'], 'useful' | 'notUseful' | 'share' | 'polls'>;
  scheduling: CommunitySettings['scheduling'];
  endDates: CommunitySettings['endDates'];
  oneTapContact: boolean;
  contactConsent: boolean;
  safetyMessage: string;
  pageOn: boolean;
  publisher: PublisherView;
  limits: typeof CONTENT_LIMITS;
}

export async function editorSetup(): Promise<EditorSetup> {
  const settings = await getSettings();
  const { useful, notUseful, share, polls } = settings.reactions;
  return {
    posting: settings.posting,
    reactions: { useful, notUseful, share, polls },
    scheduling: settings.scheduling,
    endDates: settings.endDates,
    oneTapContact: settings.safety.oneTapContact,
    contactConsent: settings.safety.contactConsent,
    safetyMessage: settings.safety.message,
    pageOn: settings.page.on,
    publisher: defaultPublisher(settings, await logoUrl(settings)),
    limits: CONTENT_LIMITS,
  };
}
