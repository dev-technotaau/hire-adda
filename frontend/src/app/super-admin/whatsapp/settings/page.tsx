'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Settings, Webhook } from 'lucide-react';
import { usePermissions } from '@/hooks/use-permissions';
import { useUrlParam } from '@/hooks/use-url-state';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import DashboardLayout from '@/components/layout/DashboardLayout';
import Tabs from '@/components/ui/Tabs';
import { cn } from '@/lib/utils';
import { superAdminWhatsappService as svc } from '@/services/super-admin-whatsapp.service';
import WhatsappSettingsForms from '@/components/super-admin/whatsapp/WhatsappSettingsForms';
import NotificationSoundToggle from '@/components/super-admin/whatsapp/NotificationSoundToggle';
import KeywordRulesManager from '@/components/super-admin/whatsapp/KeywordRulesManager';
import BotFlowsManager from '@/components/super-admin/whatsapp/BotFlowsManager';
import MediaArchiveFailures from '@/components/super-admin/whatsapp/MediaArchiveFailures';
import FaqManager from '@/components/super-admin/whatsapp/FaqManager';
import SavedRepliesManager from '@/components/super-admin/whatsapp/SavedRepliesManager';
import SuppressionListManager from '@/components/super-admin/whatsapp/SuppressionListManager';
import SavedSegmentsManager from '@/components/super-admin/whatsapp/SavedSegmentsManager';
import InboundWebhookPanel from '@/components/super-admin/whatsapp/InboundWebhookPanel';
import SystemStatusPanel from '@/components/super-admin/whatsapp/SystemStatusPanel';
import ChannelsSection from '@/components/super-admin/whatsapp/ChannelsSection';
import BusinessProfileSection from '@/components/super-admin/whatsapp/BusinessProfileSection';
import CommerceSection from '@/components/super-admin/whatsapp/CommerceSection';
import ConversationalAutomationSection from '@/components/super-admin/whatsapp/ConversationalAutomationSection';
import NumberIdentitySection from '@/components/super-admin/whatsapp/NumberIdentitySection';
import QrCodesSection from '@/components/super-admin/whatsapp/QrCodesSection';
import WelcomeSequencesSection from '@/components/super-admin/whatsapp/WelcomeSequencesSection';
import FlowKeysSection from '@/components/super-admin/whatsapp/FlowKeysSection';
import MarketingMessagesSection from '@/components/super-admin/whatsapp/MarketingMessagesSection';
import ConversionsApiSection from '@/components/super-admin/whatsapp/ConversionsApiSection';
import ConversionKeysSection from '@/components/super-admin/whatsapp/ConversionKeysSection';
import RoutingSection from '@/components/super-admin/whatsapp/RoutingSection';
import AssistSection from '@/components/super-admin/whatsapp/AssistSection';
import CampaignApprovalSetting from '@/components/super-admin/whatsapp/CampaignApprovalSetting';
import DeliveryFallbackSetting from '@/components/super-admin/whatsapp/DeliveryFallbackSetting';
import ContactFieldsSection from '@/components/super-admin/whatsapp/ContactFieldsSection';
import ScoreRulesSection from '@/components/super-admin/whatsapp/ScoreRulesSection';

/**
 * The page's sections, one tab per subject.
 *
 * Every section the page had is here, unchanged and in its old order within
 * its tab. The tab lives in the address (`?tab=`, through the site's
 * useUrlParam), so a reload, Back or a shared link opens the same tab, and a
 * plain link (the sidebar's) opens the first.
 *
 * Every tab's sections stay mounted and the inactive ones are hidden, unlike
 * pages whose tabs are lists: these are forms, and an edit not yet saved must
 * survive a look at another tab. Nothing loads or saves differently from when
 * the sections were all on one page.
 */
const TABS = [
  { key: 'numbers', label: 'Numbers & profile' },
  { key: 'replies', label: 'Replies & rules' },
  { key: 'bots', label: 'Bots & menus' },
  { key: 'marketing', label: 'Marketing & ads' },
  { key: 'inbox', label: 'Inbox & audiences' },
  { key: 'routing', label: 'Routing & SLA' },
  { key: 'assistant', label: 'Assistant' },
  { key: 'contacts', label: 'Fields & scoring' },
  { key: 'system', label: 'System & health' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

/** The failed-archive list MediaArchiveFailures reads; its first page counts on the tab. */
const FAILED_MEDIA_LIMIT = 50;

export default function SuperAdminWhatsappSettingsPage() {
  const { can } = usePermissions();
  // The number's own set-up (channels, profile, catalog, welcome hooks) reads on
  // its own permission: an admin with only the settings would see four errors
  const canViewChannels = can(PERM.WA_CHANNELS_VIEW);
  // "Numbers & profile" holds only those sections, so it is offered only with it
  const tabs = TABS.filter((t) => t.key !== 'numbers' || canViewChannels);
  const [chosenTab, setTab] = useUrlParam<TabKey>(
    'tab',
    'numbers',
    TABS.map((t) => t.key),
  );
  // Without that permission (or before the permissions have loaded: the
  // address hook keeps the value it starts with, so a default taken from them
  // would stick) the first tab offered stands in for it
  const tab: TabKey = chosenTab === 'numbers' && !canViewChannels ? 'replies' : chosenTab;
  const {
    data: analyticsData,
    isLoading: analyticsLoading,
    isError: analyticsError,
  } = useQuery({
    queryKey: ['wa-analytics'],
    queryFn: () => svc.getAnalytics(),
  });
  const bridgeEnabled = analyticsData?.data?.bridge?.enabled ?? false;
  // Files whose archive failed were in plain sight on the single page; under a
  // tab they are counted on it instead. The same query MediaArchiveFailures
  // runs, so it is one request between them.
  const { data: failedMedia } = useQuery({
    queryKey: ['wa-media-failed'],
    queryFn: () => svc.listFailedMedia(FAILED_MEDIA_LIMIT),
    refetchInterval: 60_000,
  });
  const failedCount = failedMedia?.data?.items?.length ?? 0;

  /** One tab's panel: always mounted, hidden while another tab is open. */
  const panel = (key: TabKey) => ({
    role: 'tabpanel' as const,
    id: `tabpanel-${key}`,
    'aria-labelledby': `tab-${key}`,
    hidden: tab !== key,
    className: 'space-y-6',
  });

  return (
    <DashboardLayout
      requiredRole={['ADMIN', 'SUPER_ADMIN']}
      requiredPermission="whatsapp.settings.view"
    >
      <div className="space-y-6">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)]">
            <Settings className="h-6 w-6 text-emerald-600" /> WhatsApp Settings
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Connected numbers, the profile customers see, catalog and cart, auto-replies, business
            hours, opt-out handling and keyword auto-responders.
          </p>
        </div>

        <Tabs
          tabs={tabs.map((t) => ({
            key: t.key,
            label:
              t.key === 'system' && failedCount > 0
                ? `${t.label} (${failedCount >= FAILED_MEDIA_LIMIT ? `${FAILED_MEDIA_LIMIT}+` : failedCount})`
                : t.label,
          }))}
          activeTab={tab}
          onChange={(k) => setTab(k as TabKey)}
        />

        <div>
          {/* ── Numbers & profile ── */}
          {canViewChannels && (
            <div {...panel('numbers')}>
              {/* ── Channels: connect a number, choose the default, rotate a token ── */}
              <ChannelsSection />

              {/* ── The number's customer-facing identity + registration / two-step PIN ── */}
              <BusinessProfileSection />

              {/* ── Catalog binding + cart visibility (product messages, CATALOG buttons) ── */}
              <CommerceSection />

              {/* ── Display name (Meta reviews a change) and the blue tick ── */}
              <NumberIdentitySection />

              {/* ── QR codes and chat links for posters, packaging, websites ── */}
              <QrCodesSection />

              {/* ── The key dynamic WhatsApp Flows are encrypted to ── */}
              <FlowKeysSection />
            </div>
          )}

          {/* ── Replies & rules ── */}
          <div {...panel('replies')}>
            {/* ── Editable settings: auto-reply, business hours, opt-out keywords, caps ── */}
            <WhatsappSettingsForms />
          </div>

          {/* ── Bots & menus ── */}
          <div {...panel('bots')}>
            {/* ── Ice breakers, commands and Meta's welcome-message hook ── */}
            {canViewChannels && <ConversationalAutomationSection />}

            {/* ── Multi-step bot flows (stateful automation) ── */}
            {can(PERM.WA_BOT_FLOWS) && <BotFlowsManager />}

            {/* ── Keyword auto-responder rules ── */}
            <KeywordRulesManager />

            {/* ── FAQ menu (interactive list shown to customers) ── */}
            <FaqManager />
          </div>

          {/* ── Marketing & ads ── */}
          <div {...panel('marketing')}>
            {/* ── What a click-to-WhatsApp ad shows first ── */}
            {canViewChannels && <WelcomeSequencesSection />}

            {/* ── Marketing Messages API: routing, creative options, maximum price ── */}
            <MarketingMessagesSection />

            {/* ── Conversions reported to Meta for click-to-WhatsApp ads ── */}
            <ConversionsApiSection />

            {/* ── Conversions reported by your website or CRM: the keys, and how ── */}
            <ConversionKeysSection />

            {/* ── Large broadcasts: approval by someone else ── */}
            <CampaignApprovalSetting />
          </div>

          {/* ── Inbox & audiences ── */}
          <div {...panel('inbox')}>
            {/* ── Per-device alerting: inbox sound + desktop-notification permission ── */}
            <NotificationSoundToggle />

            {/* ── When WhatsApp cannot deliver: the follow-up flag, and the email ── */}
            <DeliveryFallbackSetting />

            {/* ── Saved replies (reusable composer snippets) ── */}
            <SavedRepliesManager />

            {/* ── Suppression list (global do-not-contact) ── */}
            <SuppressionListManager />

            {/* ── Saved segments (reusable campaign audiences) ── */}
            <SavedSegmentsManager />
          </div>

          {/* ── Who answers: agents, automatic assignment, reply targets and alerts ── */}
          <div {...panel('routing')}>
            <RoutingSection />
          </div>

          {/* ── The free assistant: FAQ answers, topics and moods, handoff notes ── */}
          <div {...panel('assistant')}>
            <AssistSection />
          </div>

          {/* ── What you keep about contacts (typed fields), and lead scoring ── */}
          <div {...panel('contacts')}>
            <ContactFieldsSection />
            <ScoreRulesSection />
          </div>

          {/* ── System & health ── */}
          <div {...panel('system')}>
            {/* ── Queue depth, worker leadership, webhook silence, channel quality ── */}
            <SystemStatusPanel />

            {/* ── Inbound webhook health + raw-event viewer ── */}
            <InboundWebhookPanel />
            {/* Outbound: Hire Adda's own URLs for the WhatsApp events have a page of
                their own (WhatsApp → Webhooks) */}
            {can(PERM.WA_WEBHOOKS_MANAGE) && (
              <p className="-mt-3 flex items-start gap-1.5 text-xs text-[var(--text-muted)]">
                <Webhook className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  To send WhatsApp events (messages, delivery updates, opt-outs) to another system,
                  add its URL in{' '}
                  <Link
                    href={ROUTES.SUPER_ADMIN.WHATSAPP_WEBHOOKS}
                    className="text-primary hover:underline"
                  >
                    WhatsApp webhooks
                  </Link>
                  .
                </span>
              </p>
            )}

            {/* ── Inbound media whose durable archive failed (hidden when there is none) ── */}
            <MediaArchiveFailures />

            {/* ── Chatwoot bridge (read-only, env-driven) ── */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-[var(--text)]">Chatwoot bridge</h2>
              <div className="rounded-xl border border-[var(--border)] bg-white p-4">
                {analyticsLoading && (
                  <p className="text-center text-sm text-[var(--text-muted)]">Loading…</p>
                )}
                {analyticsError && (
                  <p className="text-center text-sm text-red-600">Failed to load bridge status.</p>
                )}
                {!analyticsLoading && !analyticsError && (
                  <>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        bridgeEnabled
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-gray-100 text-gray-600',
                      )}
                    >
                      {bridgeEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                    <p className="mt-3 text-xs text-[var(--text-muted)]">
                      Toggled server-side via WHATSAPP_CHATWOOT_BRIDGE_ENABLED.
                    </p>
                  </>
                )}
              </div>
            </section>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}
