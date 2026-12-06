'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RotateCcw, Save, Undo2 } from 'lucide-react';
import { SORT_NAMES } from '@/components/community/feed/filter-names';
import AutoSuggest from '@/components/ui/AutoSuggest';
import Button, { buttonVariants } from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import EmptyState from '@/components/ui/EmptyState';
import Select from '@/components/ui/Select';
import Skeleton from '@/components/ui/Skeleton';
import TimePicker from '@/components/ui/TimePicker';
import { confirmDialog } from '@/components/ui/dialog-service';
import { showToast } from '@/components/ui/Toast';
import { PERM } from '@/constants/permissions';
import { ROUTES } from '@/constants/routes';
import { usePermissions } from '@/hooks/use-permissions';
import { errorMessage } from '@/lib/api';
import { dateTimeLabel } from '@/lib/community/india-time';
import {
  LIST_LIMITS,
  numberShown,
  sameSettings,
  serverProblems,
  settingsProblems,
  settingsToSave,
  type SettingsForm,
} from '@/lib/community/settings-form';
import { COMMUNITY_SORTS } from '@/lib/community/types';
import { communityAdmin } from '@/services/community-admin.service';
import type { ApiError } from '@/types/api';
import type { CommunitySettings, SettingsPage as Saved } from '@/types/community-admin';
import BottomBar, { BottomBarSpace } from '../BottomBar';
import Notice from '../editor/Notice';
import { useLeaveGuard } from '../editor/use-leave-guard';
import { COMMUNITY_KEYS } from '../keys';
import { ListHeader } from '../lists/PostList';
import PublishersManager from '../PublishersManager';
import DefaultPublisher from './DefaultPublisher';
import {
  NumberSetting,
  Pair,
  Section,
  SettingsProvider,
  SwitchList,
  SwitchSetting,
  TextSetting,
  useSettingsForm,
} from './fields';
import StorageReport from './StorageReport';

/**
 * The community feed's Settings (docs/community-feed/PLAN.md 6.9). They're
 * saved together, and take effect straight away. If someone else has saved
 * since this page was opened, the save is refused instead of undoing theirs.
 */

const SECTIONS = [
  ['page', 'Page'],
  ['publishers', 'Publishers'],
  ['feed', 'Feed'],
  ['reactions', 'Reactions'],
  ['posting', 'Posting'],
  ['dates', 'End dates'],
  ['scheduling', 'Scheduling'],
  ['safety', 'Safety'],
  ['search', 'Search engines'],
  ['storage', 'Trash and storage'],
] as const;

/** The section each setting is in, by the first part of its path */
const SECTION_OF: Record<keyof CommunitySettings, (typeof SECTIONS)[number][0]> = {
  page: 'page',
  publisher: 'publishers',
  feed: 'feed',
  reactions: 'reactions',
  posting: 'posting',
  endDates: 'dates',
  scheduling: 'scheduling',
  safety: 'safety',
  seo: 'search',
  trash: 'storage',
  storage: 'storage',
};

const PAGE_SIZES = [10, 20, 50].map((n) => ({ value: String(n), label: `${n} posts` }));
const SORTS = COMMUNITY_SORTS.map((value) => ({ value, label: SORT_NAMES[value] }));
const VIEWS = [
  { value: 'full', label: 'Full posts' },
  { value: 'compact', label: 'Compact list' },
  { value: 'grid', label: 'Grid' },
];
const LISTING = [
  {
    value: 'REQUIREMENTS_AND_LONG',
    label: 'Open requirements, and other posts that are long enough',
  },
  { value: 'EVERYTHING', label: 'Every open post' },
  { value: 'NONE', label: 'No posts (only the feed itself)' },
];

const asList = (value: string | string[]): string[] =>
  (Array.isArray(value) ? value : [value]).filter(Boolean);

/** Scroll to a part of the page, and take the keyboard there. */
function goTo(id: string): void {
  const section = document.getElementById(id);
  if (!section) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  section.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
  section.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
}

function PageSection({ on }: { on: boolean }) {
  return (
    <Section
      id="page"
      title="Page"
      about={
        <>
          One switch for the page and everywhere it’s linked: the Services menu, the sitemap and the
          feeds. While it’s off, posts you publish stay private, and go live when it’s switched on.
        </>
      }
    >
      <div className="rounded-xl border border-[var(--border)] px-4 py-3">
        <SwitchSetting
          path="page.on"
          label="Community Feed"
          about={on ? 'It’s on: anyone can see it.' : 'It’s off: only staff can see posts.'}
        />
      </div>
      <TextSetting
        path="page.offMessage"
        label="Message while it’s off"
        help="Visitors with the link see this."
        rows={2}
      />
      <Pair>
        <TextSetting path="page.heading" label="Heading on the banner" />
        <TextSetting
          path="page.seoTitle"
          label="Title for search engines"
          help="Also used when the page is shared. “| Hire Adda” is added."
        />
        <TextSetting path="page.intro" label="Text under the heading" rows={3} />
        <TextSetting path="page.seoDescription" label="Description for search engines" rows={3} />
      </Pair>
    </Section>
  );
}

function FeedSections() {
  const { form, set, problems, readOnly } = useSettingsForm();
  return (
    <>
      <Section id="feed" title="Feed" about="How posts are shown until someone changes it.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <Select
            label="Posts on each page"
            clearable={false}
            disabled={readOnly}
            options={PAGE_SIZES}
            value={String(form.feed.pageSize)}
            onChange={(value) => set('feed', { pageSize: Number(value) as 10 | 20 | 50 })}
          />
          <Select
            label="Sorted by"
            clearable={false}
            disabled={readOnly}
            options={SORTS}
            value={form.feed.sort}
            onChange={(sort) => set('feed', { sort: sort as CommunitySettings['feed']['sort'] })}
          />
          <Select
            label="Shown as"
            clearable={false}
            disabled={readOnly}
            options={VIEWS}
            value={form.feed.view}
            onChange={(view) => set('feed', { view: view as CommunitySettings['feed']['view'] })}
          />
        </div>
        <SwitchList
          items={[
            {
              path: 'feed.cards',
              label: 'Show our own cards',
              about:
                'Beside the feed on a computer, and between posts: Premium, job alerts and more.',
            },
          ]}
        />
        {numberShown(form, 'feed.cardEvery') && (
          <Pair>
            <NumberSetting
              path="feed.cardEvery"
              label="Posts between cards"
              help="A card comes after this many posts. Each one shows once on a page."
            />
          </Pair>
        )}
      </Section>

      <Section
        id="reactions"
        title="Reactions"
        about="Staff always see every count, whichever visitors can see."
      >
        <SwitchList
          items={[
            { path: 'reactions.useful', label: 'Useful button' },
            {
              path: 'reactions.notUseful',
              label: 'Not useful button',
              about: 'It asks why, so staff can fix or close the post.',
            },
            { path: 'reactions.share', label: 'Share button' },
            { path: 'reactions.polls', label: 'Voting in polls' },
            { path: 'reactions.showUseful', label: 'Visitors see how many found a post useful' },
            {
              path: 'reactions.showNotUseful',
              label: 'Visitors see how many found it not useful',
            },
            { path: 'reactions.showShares', label: 'Visitors see how often it’s been shared' },
          ]}
        />
      </Section>

      <Section
        id="posting"
        title="Posting"
        about="What staff can add to a post. Posts that have already been published can keep something you switch off."
      >
        <SwitchList
          items={[
            { path: 'posting.photos', label: 'Photos and GIFs' },
            { path: 'posting.videos', label: 'Uploaded videos' },
            { path: 'posting.videoLinks', label: 'YouTube and Vimeo links' },
            { path: 'posting.audio', label: 'Audio clips' },
            { path: 'posting.files', label: 'PDFs and other files' },
            { path: 'posting.polls', label: 'Polls' },
            { path: 'posting.linkPreviews', label: 'Link previews' },
            { path: 'posting.buttons', label: 'Buttons' },
            { path: 'posting.backgrounds', label: 'Coloured backgrounds for short posts' },
          ]}
        />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <NumberSetting
            path="posting.maxMedia"
            label="Photos and videos in a post"
            help="Up to 20."
          />
          <NumberSetting
            path="posting.maxText"
            label="Characters in a post’s text"
            help="From 500 to 20,000."
          />
          <NumberSetting
            path="posting.duplicateDays"
            label="Days to check for duplicates"
            help="Staff are warned about posts like ones from this many days back. 0 turns it off."
          />
        </div>
        <Pair>
          <AutoSuggest
            label="Labels to choose from"
            multiple
            allowCreate
            minChars={0}
            disabled={readOnly}
            value={form.posting.labels}
            suggestions={[]}
            maxSelections={LIST_LIMITS.labels.items}
            maxItemLength={LIST_LIMITS.labels.length}
            itemNoun="label"
            error={problems['posting.labels']}
            helperText="Staff can also type their own. Smart fill only adds ones from this list."
            onChange={(value) => set('posting', { labels: asList(value) })}
          />
          <AutoSuggest
            label="Where posts come from"
            multiple
            allowCreate
            minChars={0}
            disabled={readOnly}
            value={form.posting.sources}
            suggestions={[]}
            maxSelections={LIST_LIMITS.sources.items}
            maxItemLength={LIST_LIMITS.sources.length}
            itemNoun="source"
            error={problems['posting.sources']}
            helperText="Only staff see a post’s source. They can also type their own."
            onChange={(value) => set('posting', { sources: asList(value) })}
          />
        </Pair>
      </Section>
    </>
  );
}

function LaterSections() {
  const { form, set, problems, readOnly } = useSettingsForm();
  return (
    <>
      <Section
        id="dates"
        title="End dates"
        about="Changing the days affects posts published or closed from now on. Posts that already have dates keep them."
      >
        <Pair>
          <NumberSetting
            path="endDates.openDays"
            label="Days a requirement stays open"
            help="Unless it has its own last day or last date to apply. Social posts without a last day stay open."
          />
        </Pair>
        <SwitchList
          items={[
            {
              path: 'endDates.autoArchive',
              label: 'Move closed posts to Archive',
              about:
                'Archived posts leave the site, and their links stop working. While it’s off, every closed post stays, marked Closed. Switch it back on, and those closed long enough ago move within a few hours.',
            },
          ]}
        />
        {numberShown(form, 'endDates.archiveDays') && (
          <Pair>
            <NumberSetting
              path="endDates.archiveDays"
              label="Days before a closed post moves to Archive"
              help="Counted from when it closed. Until then, people with its link can still read it."
            />
          </Pair>
        )}
      </Section>

      <Section id="scheduling" title="Scheduling" about="All in India time.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TimePicker
            label="Posting hours from"
            value={form.scheduling.from}
            disabled={readOnly}
            onChange={(from) => set('scheduling', { from })}
          />
          <TimePicker
            label="Posting hours to"
            value={form.scheduling.to}
            disabled={readOnly}
            error={problems['scheduling.to']}
            onChange={(to) => set('scheduling', { to })}
          />
          <NumberSetting
            path="scheduling.gapMinutes"
            label="Minutes between posts"
            help="When several are spread out, to start with."
          />
          <NumberSetting
            path="scheduling.lateHours"
            label="Hours late a post can still go out"
            help="If the site was down at its time. Later than this, it’s held for staff to check."
          />
        </div>
      </Section>

      <Section id="safety" title="Safety">
        <SwitchList
          items={[
            {
              path: 'safety.oneTapContact',
              label: 'Show contact details only after a tap',
              about:
                'Nobody has to log in. It keeps numbers out of search engines, and away from programs that collect them.',
            },
            {
              path: 'safety.contactConsent',
              label: 'Staff must confirm contact permission',
              about:
                'Posts with contact details can’t be published until staff confirm the recruiter has made them public, or agreed. We keep a record of who did.',
            },
          ]}
        />
        {(!form.safety.oneTapContact || !form.safety.contactConsent) && (
          <Notice tone="amber" title="Check with your lawyer first">
            These protect recruiters’ personal details. Switching one off can break privacy rules.
          </Notice>
        )}
        <Pair>
          <TextSetting
            path="safety.message"
            label="Safety message"
            help="Shown with every post’s contact details."
          />
          <NumberSetting
            path="safety.hideAfterReports"
            label="Reports before a post is hidden"
            help="From different people. 0 never hides a post by itself, so rivals can’t take posts down."
          />
        </Pair>
      </Section>

      <Section
        id="search"
        title="Search engines"
        about="Which posts’ pages they may show in results. They can always read them, and the feed itself is listed while it’s on."
      >
        <Pair>
          <Select
            label="Posts to list"
            clearable={false}
            disabled={readOnly}
            options={LISTING}
            value={form.seo.list}
            onChange={(list) => set('seo', { list: list as CommunitySettings['seo']['list'] })}
          />
          {form.seo.list === 'REQUIREMENTS_AND_LONG' && (
            <NumberSetting
              path="seo.minWords"
              label="Words other posts need"
              help="Pages with very little text can bring the whole site down in search."
            />
          )}
        </Pair>
      </Section>

      <Section id="storage" title="Trash and storage">
        <Pair>
          <NumberSetting
            path="trash.days"
            label="Days a post stays in Trash"
            help="Then it’s deleted for good. If deleting is on below, so are its photos and files."
          />
        </Pair>
        <SwitchList
          items={[
            {
              path: 'storage.deleteUnused',
              label: 'Delete unused photos, videos and files',
              about:
                'Every night, ones that nothing uses: no post, no earlier version, no batch. While it’s off, they’re only listed here. Look through the list before you switch it on.',
            },
          ]}
        />
        <StorageReport />
      </Section>
    </>
  );
}

function Form({ saved, onReload }: { saved: Saved; onReload: () => Promise<void> }) {
  const client = useQueryClient();
  const { can } = usePermissions();
  const readOnly = !can(PERM.COMMUNITY_SETTINGS_EDIT);
  const page = useRef<HTMLDivElement>(null);

  const [form, setForm] = useState<SettingsForm>(saved.settings);
  const [tried, setTried] = useState(false);
  const [fromServer, setFromServer] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);

  const changed = !sameSettings(form, saved.settings);
  const set = useCallback(
    <K extends keyof SettingsForm>(section: K, change: Partial<SettingsForm[K]>) => {
      setForm((old) => ({ ...old, [section]: Object.assign({}, old[section], change) }));
      setFromServer({});
    },
    [],
  );
  const problems = useMemo(
    () => ({ ...(tried ? settingsProblems(form) : {}), ...fromServer }),
    [tried, form, fromServer],
  );
  const context = useMemo(
    () => ({ form, set, problems, readOnly }),
    [form, set, problems, readOnly],
  );

  useLeaveGuard({
    reason: () => (changed ? 'Your changes to Settings haven’t been saved.' : null),
    save: async () => undefined,
  });

  /** Show what's wrong, and go to the first of it. */
  const show = (found: Record<string, string>) => {
    const [[path, message]] = Object.entries(found);
    const section = SECTION_OF[path.split('.')[0] as keyof CommunitySettings];
    const name = SECTIONS.find(([id]) => id === section)?.[1];
    showToast.error(name ? `${name}: ${message}` : message);
    requestAnimationFrame(() => goTo(section));
  };

  const save = async () => {
    setTried(true);
    const wrong = settingsProblems(form);
    if (Object.keys(wrong).length > 0) {
      show(wrong);
      return;
    }
    const settings = settingsToSave(form, saved.settings);
    const before = saved.settings.page.on;
    if (settings.page.on !== before) {
      const sure = await confirmDialog(
        settings.page.on
          ? {
              title: 'Switch the Community Feed on?',
              message:
                'Anyone can see it straight away, with every published post. It’s also linked from the menu, and search engines are told about it. Check with your lawyer first that you may show recruiters’ contact details.',
              confirmLabel: 'Switch it on',
            }
          : {
              title: 'Switch the Community Feed off?',
              message:
                'Visitors can’t see it or any of its posts, and its link goes from the menu. Nothing is deleted. If it’s off for long, Google may remove it, and only add it back some time after it’s on again.',
              confirmLabel: 'Switch it off',
              variant: 'warning',
            },
      );
      if (!sure) return;
    }

    setBusy(true);
    try {
      const next = await communityAdmin.saveSettings(settings, saved.updatedAt);
      client.setQueryData(COMMUNITY_KEYS.settings, next);
      void client.invalidateQueries({ queryKey: COMMUNITY_KEYS.editor });
      setForm(next.settings);
      setTried(false);
      showToast.success('Settings saved');
    } catch (err) {
      const { code, details } = (err ?? {}) as Partial<ApiError> & { details?: unknown };
      const found = code === 'VALIDATION_ERROR' ? serverProblems(details) : {};
      if (code === 'STALE_WRITE') setConflict(errorMessage(err));
      else if (Object.keys(found).length > 0) {
        setFromServer(found);
        show(found);
      } else showToast.error(errorMessage(err, 'Settings couldn’t be saved. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const on = form.page.on;
  return (
    <SettingsProvider value={context}>
      <div ref={page} className="space-y-6">
        <ListHeader
          title="Community settings"
          about={
            saved.updatedAt
              ? `Last changed ${dateTimeLabel(saved.updatedAt)}${saved.updatedBy ? ` by ${saved.updatedBy.name}` : ''}. Every change is in the audit log.`
              : 'These are the settings it started with. Every change is recorded in the audit log.'
          }
        >
          <Link
            href={ROUTES.PUBLIC.COMMUNITY}
            target="_blank"
            className={`${buttonVariants({ variant: 'outline' })} bg-white`}
          >
            {saved.settings.page.on ? 'Open the feed' : 'See the page as it is now'}
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </Link>
        </ListHeader>

        <nav aria-label="Parts of this page">
          <ul className="flex flex-wrap gap-1.5">
            {SECTIONS.map(([id, name]) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => goTo(id)}
                  className="focus-visible:ring-primary/50 min-h-11 rounded-full border border-[var(--border)] bg-white px-4 text-sm font-medium text-[var(--text)] hover:bg-[var(--bg-secondary)] focus-visible:ring-2 focus-visible:outline-none sm:min-h-9"
                >
                  {name}
                </button>
              </li>
            ))}
          </ul>
        </nav>

        {readOnly && (
          <Notice tone="blue" title="You can look at these settings, but not change them">
            You need permission to change them. You can still manage saved publishers if you have
            permission for that.
          </Notice>
        )}
        {conflict && (
          <Notice
            tone="red"
            title="Your changes weren’t saved"
            actions={
              <Button
                size="sm"
                variant="outline"
                className="bg-white"
                onClick={() => void onReload()}
              >
                Load the new settings
              </Button>
            }
          >
            {conflict} Loading them replaces what you’ve changed here.
          </Notice>
        )}

        <PageSection on={on} />
        <Section
          id="publishers"
          title="Publishers"
          about="Who posts are from. Changing or removing a saved publisher never changes a post."
        >
          <DefaultPublisher saved={saved.publisher} savedLogoId={saved.settings.publisher.logoId} />
          <div className="space-y-3 border-t border-[var(--border)] pt-5">
            <h3 className="text-base font-semibold text-[var(--text)]">Saved publishers</h3>
            <PublishersManager />
          </div>
        </Section>
        <FeedSections />
        <LaterSections />
        <BottomBarSpace />
      </div>

      {changed && !readOnly && (
        <BottomBar alongside={page} label="Save the settings">
          <p className="mr-auto min-w-0 flex-1 basis-40 text-sm font-medium text-[var(--text)]">
            You have unsaved changes
          </p>
          <div className="flex gap-2 max-sm:w-full">
            <Button
              variant="outline"
              disabled={busy}
              leftIcon={<Undo2 className="h-4 w-4" />}
              className="max-sm:flex-1"
              onClick={() => {
                setForm(saved.settings);
                setTried(false);
                setFromServer({});
              }}
            >
              Undo
            </Button>
            <Button
              isLoading={busy}
              disabled={conflict !== null}
              leftIcon={<Save className="h-4 w-4" />}
              className="max-sm:flex-1"
              onClick={() => void save()}
            >
              Save
            </Button>
          </div>
        </BottomBar>
      )}
    </SettingsProvider>
  );
}

export default function SettingsPage() {
  const { can } = usePermissions();
  // Someone who only manages publishers sees just those
  const canView = can(PERM.COMMUNITY_SETTINGS_VIEW);
  const { data, error, refetch } = useQuery({
    queryKey: COMMUNITY_KEYS.settings,
    queryFn: communityAdmin.settings,
    enabled: canView,
    // Read afresh each time it's opened, then left alone while it's changed
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  /** Loaded again after a conflict: the form starts over */
  const [opened, setOpened] = useState(0);

  if (!canView) {
    return (
      <div className="space-y-6">
        <ListHeader
          title="Publishers"
          about="Who posts can be from. Changing or removing one never changes a post."
        />
        <Card>
          <PublishersManager />
        </Card>
      </div>
    );
  }
  if (data) {
    return (
      <Form
        key={opened}
        saved={data}
        onReload={async () => {
          await refetch();
          setOpened((n) => n + 1);
        }}
      />
    );
  }
  return error ? (
    <Card>
      <div role="alert">
        <EmptyState
          icon={RotateCcw}
          title="Settings couldn’t be loaded"
          description={errorMessage(error, 'Check your connection, then try again.')}
          action={<Button onClick={() => void refetch()}>Try again</Button>}
        />
      </div>
    </Card>
  ) : (
    <div role="status" className="space-y-4">
      <span className="sr-only">Loading the settings</span>
      <Skeleton variant="rect" height={64} />
      <Skeleton variant="rect" height={320} />
      <Skeleton variant="rect" height={240} />
    </div>
  );
}
