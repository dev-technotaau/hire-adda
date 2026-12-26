'use client';

import { memo, useId } from 'react';
import Link from 'next/link';
import { BarChart3, FileText, Info } from 'lucide-react';
import { countEvent } from '@/lib/community/api';
import { factsLine } from '@/lib/community/format';
import { longDay } from '@/lib/community/india-time';
import { gridCanvas, IMAGE_SIZES, rowCanvas } from '@/lib/community/media';
import { gradientOf, POST_BACKGROUNDS } from '@/lib/community/palette';
import { hasText, parsePostHtml, postText } from '@/lib/community/post-html';
import { PostIdContext } from '@/lib/community/reach';
import type { CommunityPost, CommunityView } from '@/lib/community/types';
import { PRIVATE } from '@/lib/analytics/privacy';
import { cn } from '@/lib/utils';
import ClampedText from './ClampedText';
import { useCommunityUi } from './CommunityUi';
import ContactBlock, { SiteButton } from './ContactBlock';
import LinkCard from './LinkCard';
import EmbedPlayer from './media/EmbedPlayer';
import MediaSlider from './media/MediaSlider';
import PostFiles from './media/PostFiles';
import PollBlock from './PollBlock';
import PostHeader, { PostLabels, PostLinkTo, PostPlace } from './PostHeader';
import PostText from './PostText';
import PostThumb from './PostThumb';
import ReactionBar from './ReactionBar';
import { ApplyBy, CompanyLine, PostFacts, RequirementDetails } from './RequirementParts';
import { useContact, type Contact } from './use-contact';
import { useView } from './use-view';
import WalkInBox from './WalkInBox';

/**
 * A community post (docs/community-feed/PLAN.md 5.4): on the feed as a full
 * post, a compact row or a grid card, on its own page, and in the panel,
 * which uses this same card so staff see exactly what visitors will. It
 * lays itself out by its own width, as the feed's middle column is narrow.
 */

const CARD =
  '@container min-w-0 rounded-xl border border-[var(--border)] bg-white shadow-sm [scroll-margin-top:6rem]';

/**
 * Its contact details are only in its words, not in contact fields. After
 * the tap, the whole post shows with nothing closed, so they can be read: a
 * small card doesn't have its text. They don't get a Call button, because
 * some other long number can look like one.
 */
const onlyInWords = ({ revealed, post }: Contact): boolean =>
  revealed && (post.contacts ?? []).length === 0;

interface PostCardProps {
  post: CommunityPost;
  view?: CommunityView;
  /** Its own page: everything is open, and its title is the page's heading */
  page?: boolean;
  /** It's at the top of the page: its first picture loads straight away */
  eager?: boolean;
}

/** Its heading. One without a headline still has one for screen readers. */
function Title({
  post,
  id,
  page,
  className,
}: {
  post: CommunityPost;
  id: string;
  page: boolean;
  className?: string;
}) {
  const Heading = page ? 'h1' : 'h3';
  if (!post.showTitle) {
    return (
      <Heading id={id} className="sr-only">
        {post.title}
      </Heading>
    );
  }
  return (
    <Heading
      id={id}
      dir="auto"
      className={cn(
        'leading-snug font-bold [overflow-wrap:anywhere] text-[var(--text)]',
        page ? 'text-xl @[32rem]:text-2xl' : 'text-lg',
        className,
      )}
    >
      <PostLinkTo post={post} page={page}>
        {post.title}
      </PostLinkTo>
    </Heading>
  );
}

/** A short post on its own colour, with bigger words when there are fewer */
function ColouredText({ post, contact }: { post: CommunityPost; contact: Contact }) {
  const { inert } = useCommunityUi();
  if (!post.background) return null;
  const length = postText(parsePostHtml(post.body)).trim().length;
  return (
    <div
      className="flex min-h-56 items-center justify-center px-5 py-10 text-center @[32rem]:min-h-72 @[32rem]:px-10"
      style={{ backgroundImage: gradientOf(POST_BACKGROUNDS[post.background]) }}
    >
      <PostText
        html={post.body}
        onColour
        inert={inert}
        onShowContact={contact.hidden && !inert ? () => void contact.reveal() : undefined}
        className={cn(
          'leading-snug font-semibold',
          length <= 60
            ? 'text-2xl @[32rem]:text-3xl'
            : length <= 110
              ? 'text-xl @[32rem]:text-2xl'
              : 'text-lg @[32rem]:text-xl',
        )}
      />
    </div>
  );
}

function FullPost({
  post,
  contact,
  id,
  page,
  eager,
}: {
  post: CommunityPost;
  contact: Contact;
  id: string;
  page: boolean;
  eager: boolean;
}) {
  const { inert } = useCommunityUi();
  const { requirement } = post;
  const allOpen = page || onlyInWords(contact);
  const onShowContact = contact.hidden && !inert ? () => void contact.reveal() : undefined;
  const opened = () => {
    if (!inert) countEvent(post.id, 'link');
  };
  const text = { inert, onShowContact };
  const hasBody = hasText(post.body);
  const extras =
    requirement !== null ||
    post.poll !== null ||
    post.link !== null ||
    post.button !== null ||
    post.files.length > 0 ||
    post.hashtags.length > 0 ||
    Boolean(post.place) ||
    (!post.closed && post.contact !== null);
  /** Something as wide as the card is between its two parts, so each needs its own space */
  const split = post.background !== null || post.media.length > 0 || post.video !== null;

  return (
    <>
      <div className="space-y-3 p-4 @[40rem]:px-5">
        {/* A hidden heading comes first, so it adds no space after the rest */}
        {!post.showTitle && <Title post={post} id={id} page={page} />}
        <PostHeader post={post} page={page} />
        <PostLabels post={post} />
        {post.showTitle && <Title post={post} id={id} page={page} />}
        {requirement && (
          <>
            <CompanyLine requirement={requirement} />
            <PostFacts post={post} />
          </>
        )}
        {hasBody && !post.background && (
          <ClampedText html={post.body} clamp={!allOpen} onLink={opened} {...text} />
        )}
      </div>

      <ColouredText post={post} contact={contact} />
      {post.media.length > 0 && (
        <MediaSlider
          media={post.media}
          eager={eager}
          sizes={IMAGE_SIZES.full}
          label={`Photos and videos in ${post.title}`}
          heading={post.title}
        />
      )}
      {post.video && <EmbedPlayer video={post.video} title={post.title} onOpenLink={opened} />}

      {extras && (
        <div className={cn('space-y-3 p-4 @[40rem]:px-5', !split && 'pt-0')}>
          {requirement && (
            <RequirementDetails
              key={allOpen ? 'open' : 'closed'}
              post={post}
              requirement={requirement}
              page={allOpen}
              {...text}
            />
          )}
          {requirement?.walkIn && <WalkInBox post={post} walkIn={requirement.walkIn} />}
          {post.poll && <PollBlock post={post} poll={post.poll} />}
          {post.link && <LinkCard link={post.link} inert={inert} onOpen={opened} />}
          <PostFiles files={post.files} onOpen={opened} />
          <PostPlace place={post.place} />
          {post.hashtags.length > 0 && (
            <ul className="flex flex-wrap gap-x-2.5 gap-y-1 text-sm" aria-label="Hashtags">
              {post.hashtags.map((tag) => (
                <li key={tag} dir="auto">
                  {inert ? (
                    <span className="text-primary font-medium">#{tag}</span>
                  ) : (
                    <Link
                      // Filters use them in lower case
                      href={`/community?tag=${encodeURIComponent(tag.toLowerCase())}`}
                      className="text-primary focus-visible:ring-primary/50 rounded-sm font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none"
                    >
                      #{tag}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          {requirement?.applyBy && !post.closed && <ApplyBy day={longDay(requirement.applyBy)} />}
          {requirement && hasText(requirement.applyNote) && (
            <div className="rounded-xl bg-[var(--bg-secondary)] p-3">
              <p className="mb-1 text-sm font-semibold text-[var(--text)]">How to apply</p>
              <PostText html={requirement.applyNote} className="text-sm" {...text} />
            </div>
          )}
          {post.button && (
            <div className="flex">
              <SiteButton
                link={post.button}
                text={post.button.text}
                primary={!post.contact}
                busy={contact.busy}
                onOpen={opened}
                onReveal={() => void contact.reveal()}
              />
            </div>
          )}
          <ContactBlock contact={contact} />
          {post.closed && (
            <p className="flex items-start gap-2 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-800">
              <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              {requirement
                ? 'This requirement is closed, so you can’t apply any more.'
                : 'This post is closed.'}
            </p>
          )}
        </div>
      )}
      <ReactionBar post={post} />
    </>
  );
}

/** What else is in a post, for the small cards */
function Extras({ post }: { post: CommunityPost }) {
  if (!post.poll && post.files.length === 0) return null;
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)]">
      {post.poll && (
        <span className="inline-flex items-center gap-1">
          <BarChart3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> Poll
        </span>
      )}
      {post.files.length > 0 && (
        <span className="inline-flex items-center gap-1">
          <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {post.files.length} {post.files.length === 1 ? 'file' : 'files'}
        </span>
      )}
    </p>
  );
}

/** A small card's words: its title and main facts, or the start of its text */
function Summary({ post, id }: { post: CommunityPost; id: string }) {
  const facts = factsLine(post);
  const company = post.requirement?.company;
  return (
    <div className="space-y-1.5">
      <h3
        id={id}
        dir="auto"
        className="line-clamp-3 text-base leading-snug font-semibold [overflow-wrap:anywhere] text-[var(--text)]"
      >
        <PostLinkTo post={post}>{post.title}</PostLinkTo>
      </h3>
      {company && (
        <p dir="auto" className="truncate text-sm font-medium text-[var(--text)]">
          {company}
        </p>
      )}
      {facts ? (
        <p
          dir="auto"
          className="line-clamp-2 text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
        >
          {facts}
        </p>
      ) : (
        // Without a headline, the title already is the start of the text
        post.showTitle &&
        post.excerpt && (
          <p
            dir="auto"
            className="line-clamp-2 text-sm [overflow-wrap:anywhere] text-[var(--text-secondary)]"
          >
            {post.excerpt}
          </p>
        )
      )}
      <Extras post={post} />
    </div>
  );
}

function SmallPost({
  post,
  contact,
  id,
  grid,
  eager,
}: {
  post: CommunityPost;
  contact: Contact;
  id: string;
  grid: boolean;
  eager: boolean;
}) {
  return (
    <>
      {grid && (
        <PostThumb
          post={post}
          eager={eager}
          sizes={IMAGE_SIZES.grid}
          className="w-full rounded-t-xl"
          style={gridCanvas(post.media[0])}
        />
      )}
      <div className={cn('flex-1 space-y-2.5 p-3', !grid && '@[36rem]:px-4')}>
        <PostHeader post={post} size="sm" />
        <PostLabels post={post} most={grid ? 3 : 4} />
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <Summary post={post} id={id} />
          </div>
          {!grid && (
            <PostThumb
              post={post}
              eager={eager}
              sizes={IMAGE_SIZES.thumb}
              className="shrink-0 rounded-lg [--thumb-h:5rem] [--thumb-w:5rem] @[28rem]:[--thumb-h:6rem] @[28rem]:[--thumb-w:7rem]"
              style={rowCanvas(post.media[0])}
            />
          )}
        </div>
        <ContactBlock contact={contact} />
      </div>
      <ReactionBar post={post} compact />
    </>
  );
}

function PostCard({ post: given, view = 'full', page = false, eager = false }: PostCardProps) {
  const { inert, settings } = useCommunityUi();
  const id = useId();
  const contact = useContact(given);
  const ref = useView<HTMLElement>(given.id, !inert);
  const { post } = contact;
  const full = page || view === 'full' || onlyInWords(contact);
  // Its details are on the page: after the tap, or always when that's off
  const showsDetails = contact.revealed || !settings.oneTapContact;

  return (
    <article
      ref={ref}
      id={post.number === null || inert ? undefined : `cf-${post.number}`}
      aria-labelledby={id}
      // It counts its own taps, never against an account, and recordings of
      // the page don't keep anyone's details
      data-track-off=""
      {...(showsDetails ? PRIVATE : {})}
      className={cn(CARD, view === 'grid' && !page && 'flex h-full flex-col')}
    >
      <PostIdContext value={inert ? null : post.id}>
        {full ? (
          <FullPost post={post} contact={contact} id={id} page={page} eager={eager} />
        ) : (
          <SmallPost post={post} contact={contact} id={id} grid={view === 'grid'} eager={eager} />
        )}
      </PostIdContext>
    </article>
  );
}

export default memo(PostCard);
