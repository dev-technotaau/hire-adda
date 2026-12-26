# Community feed

30 Nov 2026 · **All 19 decisions are locked** (section 2) · **Build started on 30 Nov 2026** · Progress: section 14

## 1. The plan in short

Our team already gets hiring requirements through WhatsApp groups, channels and other places. This adds a public feed where the team can post them from the admin panel. Anyone can read a post, contact the recruiter, react, vote and share, without an account.

- **Public page:** `/community`, with a banner, search, filters, sorting, three views, numbered pages, the right rail, and cards between posts. Each post also has its own page, for sharing and for Google.
- **Staff pages:** a new **Community** group in the sidebar with ten separate pages: Create Post, Bulk Post, Feed, Scheduled, Drafts, Archive, Trash, Reports, Insights and Settings.
- **Two forms on Create Post:** a social post (text, photos, videos, polls, files, links and more), and a requirement form with fixed fields. The requirement form can fill itself in from a pasted WhatsApp message, for staff to check.
- **New admin role:** Community Manager. You can also give another admin single Community permissions.
- **A separate system:** it has no link to the companies, candidates or jobs on Hire Adda (section 7.1).
- **Built from what the site already has** (section 4): its editor, uploader, tables, pages and permissions. It needs one new library, `unpdf`, a free one that reads PDFs (D4).
- **12 phases** (section 10). Everything is built before launch, and the page stays off until you switch it on (D17).

**Deploying:** you decided on 30 Nov that the finished work won't be deployed first. Everything, including this module, goes out together at the end.

**Started:** you said "start implementing community feed" on 30 Nov 2026.

**Helpful, but not required:** 20 to 30 real requirement messages and a few real files (CSV, Excel, Word, PDF). Please change people's names and numbers first. I'd use them to make smart fill and Bulk Post read your kind of messages well.

## 2. Decisions (all 19 locked on 30 Nov 2026)

You chose the recommended option for all 19. They're final: the build follows them as written, and only you can change one. "Not chosen" is only a record of what won't be built.

**D1. Name, address and menu place.**

- **Locked:** "Community Feed" at `/community` (not used by anything today), under **Candidate Services** in the Services menu, with a "New" badge.
- **Not chosen:** another name, address or place in the menu.

**D2. Recruiter contact details.**

- **Locked:** shown after one tap on **Show contact**, with no login. This keeps phone numbers and emails out of Google, the page's code and the feeds, where bots collect them. It also counts contact taps, so you can see which posts get responses. Numbers and emails typed in the text are hidden the same way, however they're written (in a fancy font, spaced out, or as "hr [at] abc [dot] com"); ones inside a picture can't be.
- **Not chosen:** always visible. Bots could collect them, and taps could only be counted on the Call, WhatsApp and Email buttons.

**D3. Where photos and files are stored.**

- **Locked:** Cloudflare R2 for everything, including photos. **This is an exception for this feed.** The rest of the site keeps pictures in Cloudinary and documents in R2, and article pictures still go to Cloudinary, as you decided in July. A feed shared in WhatsApp groups could be viewed far more often than profile photos or logos, and R2 downloads are free. The first 10 GB of storage is free (shared with what's already there), then it's $0.015 per GB a month. Past 10 million file requests a month, it's $0.36 per million.
- **Not chosen:** Cloudinary for photos and R2 for everything else. Every photo viewed would have counted towards Cloudinary's plan, which profile photos and company logos also use.

**D4. Reading PDFs in Bulk Post.** Nothing on the site reads PDFs for free today.

- **Locked:** add `unpdf` to the backend. This includes your OK to install it during the build. It's free (MIT licence), about 3 MB, and needs nothing else installed. It reads PDFs that contain text. For a scanned PDF (a picture of the text), staff are asked to paste the text instead.
- **Not chosen:** also reading scans with Google Document AI, which costs money after the first 1,000 pages.

**D5. What Delete does.**

- **Locked:** it moves the post to a **Trash** page for 30 days. From there, staff can restore it or delete it for good.
- **Not chosen:** deleting the post straight away, for good.

**D6. Counts on public posts.** Staff always see every count, and Settings can change what the public sees.

- **Locked:** the public sees **Useful** and **Share** counts, but not the Not useful count. Anyone can still tap Not useful.
- **Not chosen:** showing the public all three.

**D7. When a requirement ends.**

- **Locked:** after 30 days, unless the post sets its own date. It's then marked **Closed**, its contact and apply buttons are removed, and it leaves the normal list (visitors can tick **Include closed**). 15 days later it moves to Archive. Both periods can be changed in Settings. **Added 6 Dec 2026 (owner):** an open requirement is marked **Open**, and Settings can switch moving to Archive off (Never). Closed posts then all stay, marked Closed, whatever date they were given. Switched back on, those closed long enough ago move within a few hours. A requirement also closes at the end of its **last date to apply**, if that comes before its last day; Reopen with a new last day moves an earlier last date to apply to it (owner, 6 Dec 2026).
- **Not chosen:** moving it straight to Archive on its end date, or keeping it open until staff close it.

**D8. Post pages in Google.** Once the page is switched on (D17), the feed page itself is always listed.

- **Locked:** list open requirements, and other posts with at least 50 words. Very short, picture-only and closed posts stay out, because lots of near-empty pages can count against the whole site.
- **Not chosen:** listing every post.

**D9. Posts that ask candidates for money, or for ID or bank details up front.**

- **Locked:** they can't be published. Imported jobs are already refused for these reasons, so posts get the same checks, which also read fancy fonts. If a check gets one wrong, only a super admin can override it, and must give a reason, which is recorded.
- **Not chosen:** only warning staff.
- **Added on 1 Dec 2026:** the checks read every text people can see, such as role titles, skills, labels, the venue and contacts' names. A super admin's reason covers only the exact sentences it was given for.

**D10. Permission to show contact details.**

- **Locked:** before posting contact details, staff tick "The recruiter has made these details public, or agreed to us showing them". For Bulk Post, one tick covers the batch. India's data protection law (DPDP Act) leaves out details people have made public themselves, but a number shared only in a private group may not count as public. Every post also has "Ask to remove my details" (section 6.9).
- **Not chosen:** no tick box.
- **Approved:** on 1 Dec 2026 you confirmed that this is approved, along with the new Privacy and Cookie Policy sections and the Terms. (This plan itself isn't legal advice.)

**D11. Comments.**

- **Locked:** none. You asked for Useful, Not useful and Share. Without sign-in, comments would attract spam and fake recruiters' numbers, and someone would have to check them constantly.
- **Not chosen:** comments from signed-in users, checked by staff before they show.

**D12. Video uploads.**

- **Locked:** MP4 and WebM up to 100 MB, plus YouTube and Vimeo links. Uploads go straight from the browser to storage, and our server doesn't convert them. Storage already allows uploads from hireadda.in (checked on 30 Nov, without uploading anything).
- **Not chosen:** YouTube and Vimeo links only.

**D13. Link previews** (a card with the linked page's title and picture).

- **Locked:** yes. When staff add a link, our server opens the page once and its picture once, following up to 3 redirects each time. It never opens private addresses or tries to get around a site that blocks us. This isn't crawling. Because of the two Hostinger suspensions, it happens one link at a time, and only when staff add it.
- **Not chosen:** plain links, with no request from our server.
- **Added while building:** previews use HireAddaBot's name, so they follow the rules on our `/bot` page, with the job crawler's own code. Before a page or picture, they check that site's robots.txt (kept for a day, and shared with the crawler). They wait their turn, longer if the site sets a Crawl-delay. They also leave alone any site that has blocked the crawler or asked it to wait. If a preview can't be made, staff write the title themselves.

**D14. Other places to link it,** besides the Services menu, both sitemaps and robots.

- **Locked:** all three:
  - (a) a link in the footer, in the same list as Browse Jobs. **Removed on 4 Dec 2026, as you asked:** the footer doesn't link to the feed;
  - (b) our WhatsApp channel as a card on this page. The floating channel box still shows only on the candidate sign-in, registration and pricing pages, as you decided on 9 Nov;
  - (c) a "Hiring? Post a job" card for recruiters, linking to employer sign-up.
  - **Added 8 Dec 2026, as you asked:** a Community Feed section on the homepage, above "Hire your way" (`components/home/CommunityFeedSection.tsx`). It's a light panel with a drawing of the feed, three things the feed lets people do, and two buttons: Browse the feed, and See walk-ins (`/community?walkIn=any`). You chose this light version over a deep-blue first one, which was too busy and dark. Like the menu item, it shows only while the feed is on.

**D15. Community Guidelines page.** The company review form already links to `/community-guidelines`, but that page doesn't exist (it gave a 404 on 30 Nov).

- **Locked:** build it. It covers what we post, how to spot a fake job, how to report a post, how to get details removed, and rules for reviews. This also fixes the review form's link, so it goes live with the deploy instead of waiting for D17's switch. Its parts about the feed appear once the feed is on.
- **Not chosen:** putting the safety rules on `/community` and linking the review form to the Terms page.

**D16. The new role.**

- **Locked:** one role, **Community Manager**, which can do everything in Community except change Settings. None of our other built-in roles can change settings either, and you can give that permission separately.
- **Not chosen:** including changing Settings, or adding a second role, **Community Writer**, that can only write drafts.

**D17. Launch.**

- **Locked:** the page stays off until you switch it on in Settings. One switch controls the page, its menu item, sitemap entries and feeds. The team can prepare the first posts while it's off.
- **Not chosen:** going live as soon as it's deployed.

**D18. Notices to staff.** Every new notice needs a WhatsApp decision. There are four new ones: a scheduled post failed, a visitor reported a post, a Bulk Post batch finished, and an upload couldn't be processed.

- **Locked:** in the panel's notifications only, with no WhatsApp or email.
- **Not chosen:** also sending the first two by email.

**D19. Extras.** Section 12 lists features you didn't ask for.

- **Locked:** all 22 are included.

## 3. Your request, item by item

This lists everything from your message and where the plan covers it. Your full message is in the appendix, word for word.

| #   | What you asked for                                                                                                                                       | Where                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| 1   | A public community page with posts made by super admins and staff in the panel                                                                           | 5, 6                        |
| 2   | Staff access: an admin with the permission, or a separate admin role                                                                                     | 6.10, D16                   |
| 3   | The team gets requirements from WhatsApp groups, channels and many other places, posts them from the panel, and they show on the feed                    | 1, 6.2 to 6.4, 6.7          |
| 4   | No company or candidate login or registration                                                                                                            | 5.6, 5.7, 7.1               |
| 5   | Visitors reach the employer or recruiter through the post's contact details or link                                                                      | 5.7, D2                     |
| 6   | The page in the header's Services mega menu                                                                                                              | 5.1, D1                     |
| 7   | A top-quality posting form, like Facebook's, X's and others'                                                                                             | 6.2                         |
| 8   | The site's rich text editor, with its paste handling                                                                                                     | 6.2                         |
| 9   | Photos and other media through the site's uploader, as in onboarding                                                                                     | 6.2, 7.4                    |
| 10  | Posts with text only, text and media, or media only                                                                                                      | 6.2                         |
| 11  | Polls                                                                                                                                                    | 5.6, 6.2                    |
| 12  | More types of media                                                                                                                                      | 5.5, 6.2                    |
| 13  | More posting features, as on Facebook, X and others                                                                                                      | 6.2, 12                     |
| 14  | Several images, with or without text, shown in a slider as on Facebook and Instagram                                                                     | 5.5, 6.2                    |
| 15  | A Post button that publishes the post                                                                                                                    | 6.2, 7.3                    |
| 16  | Drafts                                                                                                                                                   | 6.2, 6.5                    |
| 17  | A history/feed page showing every published post                                                                                                         | 6.5                         |
| 18  | Bulk actions as on other pages, including delete and archive                                                                                             | 6.5                         |
| 19  | Pagination as on other pages, for staff and the public                                                                                                   | 5.8, 6.5                    |
| 20  | Editing posts                                                                                                                                            | 6.5, 7.3                    |
| 21  | Deleting posts                                                                                                                                           | 6.5, D5                     |
| 22  | Archiving posts                                                                                                                                          | 6.5                         |
| 23  | An Archive page with everything the Feed page has, with Unarchive instead of Archive                                                                     | 6.5                         |
| 24  | A Drafts page with everything the other pages have, plus Publish (single and bulk)                                                                       | 6.5                         |
| 25  | Scheduling posts                                                                                                                                         | 6.6                         |
| 26  | A Scheduled page with everything the other pages have, plus Unschedule and Change time                                                                   | 6.5, 6.6                    |
| 27  | A Settings page for the feed                                                                                                                             | 6.9                         |
| 28  | A publisher: Hire Adda by default. Changing it on a post (to a recruiter's name, for example) overrides the default for that post                        | 6.8                         |
| 29  | The publisher's picture: the Hire Adda logo, or the first letter of any other publisher's first name on a gradient                                       | 6.8                         |
| 30  | Useful, Not useful and Share, with icon animations                                                                                                       | 5.6                         |
| 31  | Those counts shown on the staff pages' posts too                                                                                                         | 6.5                         |
| 32  | Separate pages instead of tabs (post, feed, archive, schedule, settings, drafts and so on), in a new sidebar group                                       | 6.1                         |
| 33  | A new admin role for this system                                                                                                                         | 6.10, D16                   |
| 34  | Filters, sorting, view-by and so on, as across the site                                                                                                  | 5.8                         |
| 35  | New posts show as soon as they're posted, newest at the top by default                                                                                   | 5.9                         |
| 36  | A top-quality public page with no colour contrast, spacing or positioning problems                                                                       | 5.13                        |
| 37  | Responsive on every device, width and orientation                                                                                                        | 5.13                        |
| 38  | A right rail as on the public job listing page: login/register, Candidate Pro and so on                                                                  | 5.10                        |
| 39  | Cards between posts after every few, as between job cards                                                                                                | 5.10                        |
| 40  | More carefully made candidate cards for the right rail and between posts, with SVG illustrations and gradients                                           | 5.10                        |
| 41  | A separate form with fixed fields: company name, salary range, vacancies, responsibilities, recruiter contact, role, location, industry and all the rest | 6.3                         |
| 42  | Optional media on the requirement form                                                                                                                   | 6.3                         |
| 43  | Bulk posting from Word, PDF, CSV, Excel, TXT, MD and other files                                                                                         | 6.7                         |
| 44  | A top-quality banner with custom SVG illustrations and gradients                                                                                         | 5.2                         |
| 45  | A top-quality staff side with all features                                                                                                               | 6                           |
| 46  | A reliable system with no gaps, loopholes or problems                                                                                                    | 7, 8, 11                    |
| 47  | A separate system with no link to registered companies or candidates. A recruiter may or may not be on Hire Adda                                         | 7.1                         |
| 48  | Both sitemaps (XML and human), robots, and everywhere else public pages are listed                                                                       | 9                           |
| 49  | SEO like the other public pages: JSON-LD, meta tags and the rest                                                                                         | 9                           |
| 50  | Add anything you missed                                                                                                                                  | 12                          |
| 51  | Build it properly, end to end across the full stack, without breaking or removing anything                                                               | 4, 10, 11, 13               |
| 52  | A phased plan first, then your review and decisions; nothing is built until you say so                                                                   | 1, 2                        |
| 53  | Then everything gets built, whether complex, major or minor, with nothing left behind                                                                    | 10, 11, 13                  |
| 54  | Every item and rule from your message in this plan                                                                                                       | This table and the appendix |

## 4. What we reuse, and what's missing today

Checked on 30 Nov 2026, in the code and, where noted, on the live site (read-only).

| Need                  | What the site has                                                                                                                                   | What changes                                                                                                                                          |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text editor           | `RichTextEditor`, which cleans up text pasted from Word, Google Docs and plain-text lists                                                           | A new `post` mode. Every other editor must keep giving exactly the same output, and a test checks this                                                |
| Uploads               | `FileUpload`, the drop area used in onboarding, profiles and verification                                                                           | Used for every upload here                                                                                                                            |
| Photo handling        | Office photos: adding several, captions and reordering. The server checks the real file type and size, and removes location data                    | The same steps, plus alt text, cropping, more sizes and more formats                                                                                  |
| Large files           | WhatsApp's uploads straight from the browser to storage. They skip the 20 MB request limit, and storage allows them from hireadda.in (checked live) | Reused for videos, audio and files. Photos go through the server, which cleans and resizes them                                                       |
| Sliders and video     | `useSnapSlider` (homepage sliders) and the YouTube/Vimeo helper (company pages)                                                                     | Reused. A player loads only when tapped                                                                                                               |
| Staff lists           | Tables, pagination, "select all that match", and filters kept in the page address                                                                   | Reused                                                                                                                                                |
| Two people editing    | The edit lock and "this has changed" notice (used for coupons, for example)                                                                         | Reused                                                                                                                                                |
| Access and history    | Admin permissions, built-in roles and the audit log                                                                                                 | New Community permissions, the new role and new audit log entries                                                                                     |
| Scheduling            | `scheduler-queue`, which checks WhatsApp and email campaigns every minute                                                                           | New jobs on the same queue (section 7.6)                                                                                                              |
| Up-to-date pages      | Cache tags shared by the API and the website                                                                                                        | New Community tags                                                                                                                                    |
| Sharing               | The job share dialog, where each link has its own code and its opens are counted                                                                    | The dialog's layout becomes a shared part. Job sharing must work exactly as it does now                                                               |
| Guest votes           | Company review votes, recognised by internet address and browser                                                                                    | **Not reused:** many phones on one mobile network share an address, so one person's vote could replace someone else's. Section 5.6 has a better way   |
| Reading requirements  | Imported jobs' readers for pay, places, experience, education, skills and titles, plus checks for fees and contact details                          | Reused for smart fill, Bulk Post and the safety checks, which also cover text that isn't a job                                                        |
| Field suggestions     | The suggestion lists (roles, skills, places, companies and industries) and the benefits catalogue                                                   | Used only for suggestions. Nothing typed here is added to them                                                                                        |
| Reading files         | Excel (`exceljs`) and Word (`mammoth`) readers, and CSV reading                                                                                     | Reused. PDFs are read by `unpdf` (D4)                                                                                                                 |
| Cards and drawings    | The sign-up and Premium cards and their drawings from `/jobs`                                                                                       | The Premium card is used as it is. The sign-up cards get a Community version, with new drawings. `/jobs`, `/companies` and Find Jobs stay as they are |
| SEO                   | Page metadata, JSON-LD, sitemaps, robots, RSS/Atom/JSON feeds and IndexNow                                                                          | Extended (section 9)                                                                                                                                  |
| Click and form counts | Conversion tracking (`data-track-cta` and `data-track-form`)                                                                                        | The new events are added to both lists, frontend and backend; the backend ignores any it doesn't know                                                 |

**Found while checking:**

1. The company review form links to `/community-guidelines`, which doesn't exist. D15 adds it.
2. The site's security rules (`media-src` in `proxy.ts`) would stop uploaded videos and audio from playing. They need to allow our storage address, `assets.hireadda.in`.
3. The code that keeps formatting (`richText()`) can't reach fields inside a list. Without a fix, responsibilities written for each role would lose their formatting when saved.
4. After sign-in or sign-up, the buttons on `/jobs` bring people back to the page they were on, to finish what they started. The feed has nothing to finish, so each new button needs a useful destination, such as job alerts or the resume builder.
5. The square logo file is 355 KB, too heavy for every post, so I'll make a small copy for the publisher's picture.

## 5. The public page

### 5.1 In the header

- A **Community Feed** item under Candidate Services, with its own icon, a one-line description and a "New" badge. The desktop and mobile menus share one list, so one change adds it to both.
- "Services" is highlighted while someone is on a community page.
- This item appears only while the page is on. It starts off (D17). The footer has no link to the feed (D14). The homepage's Community Feed section (D14) follows the same switch.

### 5.2 Banner

Redesigned on 1 Dec 2026, at your request: shorter, with a more professional look. The search, quick picks and numbers are now above the posts (5.3).

- A rounded panel as wide as the posts below it, in deep blue that brightens to the right, with fine lines across it. Its shadow is light, so the gap below it stays clean, and a thin line keeps its edge clear where white posts touch it. The page is light above it, so the header looks as it does everywhere else.
- **Left:** a small label, the heading, and a line saying no sign-up is needed. If the heading ends with a few words after a comma (up to 28 characters), those words are in gold and orange.
- **Right:** a tilted wall of posts that look like the real ones, drifting slowly. There are requirements, a walk-in poster with a custom SVG drawing, polls, voice notes, videos and more. Nothing floats in front of it: a "new posts" label and call, WhatsApp and email buttons were there until 4 Dec 2026, when you had them removed because visitors tried to click them. It needs a screen at least 768 px wide and 501 px tall, and loads only there. Its posts are made up, so they're never in the page search engines get from the server. It stays still for people who ask their device for less motion.
- **Height:** about 305 px on a laptop and on phones (it was about 480 px on a laptop and 645 px on phones).
- Text contrast is checked across the whole gradient, not just at one point.

### 5.3 Layout

- Above the posts, a panel with the search (by words and place), the quick picks (Walk-ins, Freshers, Work from home, Urgent, Posted today) and the numbers (posts this week, open roles and cities). The numbers are always the real counts, and stay hidden until there are enough to show. Using the search or a quick pick moves the page so the posts come into view, with the panel still above them. On phones, the quick picks are one row that scrolls sideways.
- From 1024 px, the same three columns as `/jobs`: filters, posts and the right rail. Below that, one column, with the filters in a drawer.
- The first page of posts is already in the page when it opens, so it loads quickly and Google can read it. (On `/jobs`, the cards load afterwards.)
- A short introduction, common questions with their answers, and breadcrumbs, as on `/jobs`.

### 5.4 Post cards

**Every post shows:**

- the publisher's picture, name and optional short line;
- how long ago it was posted (hover or focus shows the exact time) and "Edited" if it was changed;
- its number (for example, CF-1042), so a caller can tell staff which post they mean;
- labels such as Urgent or Walk-in;
- a menu to copy the link, report the post or ask for details to be removed.

**Social posts** can have text ("Show more" opens long ones), hashtags that filter the feed, media, a poll, a link card, a button, contact details and a place. A short text-only post can have a colourful background, with text checked to be easy to read.

**Requirements** show a headline, the company name (or "Company name hidden"), and the main facts with icons: pay, experience, place, openings, job type, work mode, shift and education. Below that:

- skills as chips;
- a walk-in box with the dates, times, venue and a map link;
- responsibilities, requirements and benefits under "Show details";
- the last date to apply;
- the contact and apply buttons.

If a requirement has several roles, each one opens separately, with its own openings, pay and place.

**Open requirements** are marked **Open** (green, before the other labels). **Closed posts** are marked **Closed** and have no contact or apply buttons. A social post is never marked Open, as there's nothing to apply to.

### 5.5 Photos, videos and other media

- **Several photos or videos:** a slider you can swipe, with arrows, dots, a "2/5" counter and keyboard control. Photos and videos can be mixed.
- **Posters are never cropped, and nothing shows beside them** (changed 26 Dec 2026, your request). Each photo has a canvas of its own shape: as wide as the post, and as tall as the photo needs. Before, every photo sat in one box of a fixed shape, with a blurred copy filling the sides. In a slider, the box grows or shrinks smoothly to each photo. A photo longer than 9:16, like a phone's screenshot, is drawn narrower and centred. A tall video is kept short enough to fit the screen. Space for each is kept from the start, so nothing jumps as it loads.
- **Small cards follow the photo too:** a compact row shows it whole, and a grid card shows all of a square or wide photo and the top of a tall poster.
- **Full-screen viewer:** zoom, swipe, captions and alt text. Closing it returns to the same place.
- **Videos** play when tapped, to save mobile data, and stop when swiped away. YouTube and Vimeo players load only when tapped.
- **GIFs** have a pause button, and start paused for people who ask for less motion.
- **Audio** gets a simple player.
- **Files** show their name, type and size. PDFs open in a viewer on larger screens and a new tab on phones. Other files download.

### 5.6 Useful, Not useful, polls and sharing

**Useful and Not useful:**

- Nobody needs to sign in. Each browser gets one choice per post, and people can change or remove it.
- A browser is recognised by a random code, kept in that browser only after someone first reacts or votes. This avoids the shared-address problem in section 4. The server stores only a scrambled version, different for each post, so it can't be used to follow someone between posts. Section 8 covers misuse.
- After Not useful, people can pick a reason: expired, wrong details, no reply, or looks fake. "Looks fake" also offers to report the post. Staff see the totals for each reason.

**Animations:** the Useful thumb pops with a small burst, the Not useful thumb tips, the share arrow flies out, Copy link turns into a tick, and the numbers roll. Each takes under 0.6 seconds and never moves the layout. People who ask for less motion get a simple colour change.

**Polls:** 2 to 10 options, with one or several answers allowed. Each browser votes once and can change its vote until the poll ends, which it also does when its post closes. Staff choose whether results show always, after voting, or once it ends. Results appear as animated bars, with text for screen readers.

**Sharing:** WhatsApp, LinkedIn, X, Facebook, Telegram, email, copy link or the phone's share menu, as for jobs. Each link has its own code, so shares and the visits they bring are counted.

### 5.7 Contacting the recruiter

- One tap on **Show contact** (no login, D2) shows up to five contacts, each with a name, job title and the best time to call. If the details are only in the post's text, the whole post opens instead, in every view, so they can be read.
- **Call**, **WhatsApp** (opens with a message naming the role and post), **Email** (with the subject filled in) and **Copy** buttons appear for the details a contact has.
- **Apply** opens the recruiter's link in a new tab and shows which website it goes to.
- Walk-ins also have **Directions** and **Add to calendar**.
- A short reminder sits beside the contact buttons: "Never pay money to get a job".

### 5.8 Search, filters, sorting, views and pages

- **Search** covers roles, companies, skills, places, hashtags, post numbers and the post's text, in any language. Contact details are never searched, so nobody can use it to check whose number is listed. They're never in the filters' choices or the Popular now card either, even if staff type one in a label or a role's title.
- **Filters:** post type, place, role, industry, experience (including freshers), pay, job type, work mode, shift, education, walk-in, urgent, label, hashtag, publisher, contact method (call, WhatsApp, email or apply link), has photos or video, date posted, and include closed. Each list shows only options that match at least one post, with the number of posts.
- **Sort:** Newest (default), Trending, Most useful, Most shared, Most viewed, or Closing soon.
- **View by:** full posts, a compact list, or a grid, with 10, 20 or 50 posts per page. The browser remembers the choice.
- **Chosen filters** show as chips with Clear all. They stay in the page address, so Back works and links can be shared.
- **Numbered pages** work as on the rest of the site. Guests have no 30-result limit here, unlike on `/jobs`.
- With Newest sorting, new posts don't shift the pages someone is browsing, so they won't see the same post twice. Up to three pinned posts appear only at the top of page 1, when no search or filters are set.

### 5.9 New posts appear straight away

- **On opening or refreshing the page:** a new post is there straight away, because publishing it clears the saved copy of the list.
- **On a page that's already open:** it checks every 20 seconds while the tab is in view. At the top of page 1, sorted by Newest with no filters, the post slides in. Otherwise a "3 new posts" button appears, so nothing moves while someone is reading.
- **Why not an always-open connection:** our API allows only 20 open connections per internet address, and many phones share one. These checks normally use a small saved list instead of the database, and have their own limit so they don't use up a visitor's other requests.

### 5.10 The right rail and the cards between posts

The cards show only real features, and plan names and prices come from the live plans. Staff see none of these cards, and employers see no candidate ones. Every card has its own SVG drawing and gradient, checked for contrast, and its clicks are tracked. After sign-in or sign-up, people land on the page the card promised.

**Right rail** (from 1024 px). If it fits on the screen, it stays in view. If it's taller, it scrolls with the posts until its last card, which then stays in view, clear of the floating buttons:

| Card                                                                                 | Who sees it                      | Where it goes                                           |
| ------------------------------------------------------------------------------------ | -------------------------------- | ------------------------------------------------------- |
| Get new jobs by email: sign up or log in                                             | Guests                           | Job alerts, after sign-up or sign-in                    |
| Candidate Premium ("Candidate Pro"): the same card as on `/jobs`, with the live plan | Guests and candidates without it | The plan's page                                         |
| Build your resume                                                                    | Guests and candidates            | The resume builder (guests sign up or log in first)     |
| Open jobs on Hire Adda, with the live number                                         | Guests and candidates            | `/jobs`, or Find Jobs for signed-in candidates          |
| Popular now: cities, roles and hashtags                                              | Everyone except staff            | The feed, filtered                                      |
| How to spot a fake job                                                               | Everyone except staff            | Community Guidelines (D15)                              |
| WhatsApp channel (D14)                                                               | Guests and candidates            | The channel                                             |
| Hiring? Post a job (D14)                                                             | Guests and employers             | Employer sign-up, or Post a Job for signed-in employers |

**Between posts:** one after every five posts (Settings can change this), never two together or after the last post. A page never shows the same card twice, and later pages carry on with the next ones. A visitor can hide any card for the rest of their visit, which leaves its place empty. In order, skipping any that don't apply to the visitor or the posts shown:

1. New jobs by email (guests).
2. **Pay:** choose a minimum to filter the feed.
3. Build your resume.
4. **Walk-ins this week:** a one-tap filter, when there are any.
5. Candidate Premium, as a wide card (guests, and candidates without it).
6. **How do you like to work?** On site, hybrid or remote, as a one-tap filter.
7. **First job?** Interview questions, with Premium (guests and freshers). It stays hidden until the interview questions are approved.
8. **Job hunting while employed?** An anonymous profile, with Premium (guests and experienced candidates).
9. **How useful is this feed?** A quick question. Answers appear in Insights.
10. How to spot a fake job.
11. WhatsApp channel (D14).
12. Hiring? Post a job (guests and employers; D14).

Guests see both Premium cards (7 and 8) with a link to the plan, because the anonymous profile only appears in an experienced candidate's settings.

**On phones and tablets:** there's no right rail, so people see the cards between posts. A post's own page has one below the post and one below the similar posts. On phones, the bar at the bottom offers guests free job alerts; on `/jobs` it says "Sign up free to apply", which doesn't fit here.

### 5.11 The page for each post

- The full post, contact and share buttons, similar open posts, the cards above, and a link back to the feed.
- Its address is made from the headline and a short code. It doesn't change when the headline is edited, so shared links keep working. It only changes if it has a removed name in it, or the name of a company that's now hidden.
- WhatsApp, Facebook and similar previews show the headline, main facts and a picture: the post's first photo, or else a picture made from its details. These details never include contact information.
- Archived or deleted posts show "This post is no longer available", with similar open posts, and return a 404 so Google removes the page.

### 5.12 Every situation is covered

Loading (grey shapes matching the cards), no results (with ways to widen the search), no posts yet, connection lost (with a retry), offline, a missing picture, a video the device can't play, a closed post, an ended poll, too many attempts, and the page being switched off.

### 5.13 Design, contrast, spacing and screen sizes

- **Colours:** the site's own, in its one light theme. Normal text has a contrast of at least 4.5:1; large text, icons and button edges have at least 3:1. Colour is never the only sign of anything.
- **Text colours in posts** come from a fixed, easy-to-read set, and any others are removed when a post is saved. Pasted colours are already removed.
- **Spacing** follows the site's scale. Buttons are at least 44 px on touch screens. Cards adjust to their own width, because the middle column is only about 350 px wide on a 1024 px screen.
- **Screen sizes:** 280 px folding phones, phones, tablets, laptops, and desktops up to 2560 px, upright and sideways, including short screens, notches, large text and 400% zoom.
- **Keyboard and screen readers:** everything works with a keyboard, focus is always visible, buttons have clear names, changes are announced, and text alternatives are available.
- Bottom bars and floating buttons never cover the page's buttons.

## 6. The staff pages

### 6.1 Sidebar

A new **Community** group after Content & Moderation. Every item is its own page. Super admins and permitted admins use the same pages, and each person sees only the ones they're allowed to use.

| Page        | Address                            | What it's for                                                                          |
| ----------- | ---------------------------------- | -------------------------------------------------------------------------------------- |
| Create Post | `/super-admin/community/new`       | The social post and requirement forms                                                  |
| Bulk Post   | `/super-admin/community/bulk`      | Many posts from files or pasted text, and past batches                                 |
| Feed        | `/super-admin/community/feed`      | Every published post (your history page), with its counts                              |
| Scheduled   | `/super-admin/community/scheduled` | Posts waiting for their time, as a list or calendar. A badge shows any that failed     |
| Drafts      | `/super-admin/community/drafts`    | Unfinished posts                                                                       |
| Archive     | `/super-admin/community/archive`   | Archived posts                                                                         |
| Trash       | `/super-admin/community/trash`     | Deleted posts, for 30 days (D5)                                                        |
| Reports     | `/super-admin/community/reports`   | Posts people reported, and requests to remove details. A badge shows how many are open |
| Insights    | `/super-admin/community/insights`  | Results over time                                                                      |
| Settings    | `/super-admin/community/settings`  | All the feed's settings                                                                |

Each post also has a details page (`/super-admin/community/posts/{id}`) with its counts, history and reports, and an edit page.

### 6.2 Create Post

At the top, staff choose **Social post** or **Requirement**, pick the publisher, and see when the draft was last saved. A live preview for phone and desktop sits beside the form on wide screens, or behind a **Preview** button on smaller ones. It uses the same card as the public page, so staff see exactly what visitors will.

**Social posts:**

- **Headline** (optional), then the **rich text editor**: bold, italic, underline, strikethrough, headings, lists, quotes, links, alignment, safe text colours and highlights, undo and redo. It has the site's paste clean-up, and also turns WhatsApp's `*bold*`, `_italic_` and `~strikethrough~` into real formatting.
- **Emoji**, **hashtags** (found automatically, up to 15), **labels** and **place**.
- **Photos and videos**, up to 10 in one slider (Settings allows up to 20). Staff can drag and drop, choose files or paste a screenshot. Photos can be cropped and rotated, and items can be reordered by dragging or with buttons. Each has alt text, a caption and upload progress, and can be retried or removed. Staff also choose the first slide and each video's cover picture.
- **Poll**, **YouTube or Vimeo video**, **link with a preview** (D13), or a **button** with their own words and link, such as "Join the group".
- **Audio** and **files** (PDF, Word, Excel, PowerPoint, CSV or text).
- **Coloured background** for a short text-only post.
- **Contact details and end date**, both optional. If there's a number or email in the text, the form offers to add it as a contact.

Text only, media only or any mix is fine, but an empty post can't be published. A social post can have up to 10,000 characters, shown by a counter.

**For both forms:** source (which group or channel it came from), private notes, and a choice to pin the post. The source and notes are never public.

**Buttons:**

- **Post** (or Ctrl+Enter) publishes it.
- **Schedule** sets a date and time.
- **Save draft** (or Ctrl+S) saves it without publishing. Drafts also save themselves while staff type, and leaving with unsaved changes shows a warning.
- If something's missing, the button says what, and pressing it takes staff to that field. A double click can't post twice.

**Checks before posting:** money requests (D9), blocked words, likely duplicates from the last 30 days (with a link to the earlier post), missing alt text, uploads still being processed, and contact permission (D10).

**After posting:** a message says it's out (or scheduled, or updated), and the editor goes to the list the post is in: the Feed for a post that's out. There, the post's menu has View post, Copy link, and a **share kit**: text formatted for WhatsApp, a wide and a square picture, and a QR code. The square picture suits WhatsApp Status and Instagram. (4 Dec 2026: the window that opened after posting never showed, because the post leaving Drafts moved the editor to its edit page at once.)

### 6.3 The requirement form

A separate form with fixed fields, like a template. To publish one, it needs:

- a company name, or "Hide company name" ticked;
- at least one role;
- a place or "Remote" for each role;
- at least one way to apply: phone, WhatsApp, email, link or walk-in venue.

Hiding the company's name also hides "About" and the website, and leaves them out of visitors' search. Staff are warned if the name can still be read elsewhere, such as in the venue or the apply link.

A meter shows which useful details are missing. The other fields, including media, are optional.

| Part                 | Fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Company              | Name or hidden, industry, a short "About", website, and the agency hiring for it, if any                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Roles (1 to 20)      | **Job:** role, vacancies, department, job type, work mode, shift, places<br>**Who can apply:** experience or "freshers can apply", education, degrees and subjects, passing years, must-have and good-to-have skills, languages, certificates, driving licence, joining time, age and gender (optional, as on our job forms, with a reminder to use them only where the law allows)<br>**Pay:** lowest and highest, currency, per year, month, day or hour, incentives, negotiable or not shared<br>**Details:** responsibilities, requirements and benefits (rich text), the benefits picker, travel, accommodation, bond |
| Walk-in or interview | Dates, times, venue and map link, documents to bring, interview rounds and how they're held                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| How to apply         | Up to five contacts (name, job title, phone, WhatsApp, email, best time to call), apply link and button text, last date to apply, instructions, reference number                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Post                 | Headline (written from the fields, and can be edited), introduction, photos, videos and files (optional), labels, hashtags (suggested from the fields), publisher, end date                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Where the site has a suggestion list, the field offers it, but staff can type anything. Requirements get the same buttons, draft saving, preview, checks and share kit as social posts.

### 6.4 Smart fill

Staff paste a WhatsApp message or any other text. Smart fill finds each role's title, place, vacancies, experience, pay, education and skills, the company, walk-in details, the last date to apply, and contacts. Everything it fills in is highlighted for staff to check, and anything it can't place goes in the introduction, so nothing is lost. It never publishes anything.

It mostly uses the same readers as imported jobs, with new ones for things like vacancies and messages that list several roles. It runs on our server with fixed rules, not AI, so it's free. It can't read text inside a picture.

### 6.5 What each list page can do

**Every list has:**

- **Finding posts:** search (including the post number, and phone or email), filters kept in the page address, sorting, and pages of 10, 20, 50 or 100.
- **Viewing and exporting:** post cards or a table with a columns menu, and CSV export.
- **Working on many at once:** select the page or every post that matches the filters, and the bulk actions below.
- **Counts on every post that has been live:** views, visitors, Useful, Not useful (with reasons), shares and opens by channel, contact taps by type, link clicks, poll votes, and reports.

**Filters include** post type, publisher, who wrote it, date, label, place, source, has media, open or closed, pinned, reported, and Bulk Post batch. The lists can be sorted by date or any count.

| Action                                 | Feed         | Drafts       | Scheduled    | Archive      | Trash        |
| -------------------------------------- | ------------ | ------------ | ------------ | ------------ | ------------ |
| View details and history               | Yes          | Yes          | Yes          | Yes          | Yes          |
| Edit                                   | Yes          | Yes          | Yes          | Yes          |              |
| Delete (move to Trash)                 | Yes and bulk | Yes and bulk | Yes and bulk | Yes and bulk |              |
| Archive                                | Yes and bulk | Yes and bulk | Yes and bulk |              |              |
| Unarchive                              |              |              |              | Yes and bulk |              |
| Publish                                |              | Yes and bulk |              |              |              |
| Schedule                               |              | Yes and bulk |              |              |              |
| Publish now, Change time, Unschedule   |              |              | Yes and bulk |              |              |
| Change publisher, add or remove labels | Yes and bulk | Yes and bulk | Yes and bulk | Yes and bulk |              |
| Close or reopen                        | Yes and bulk |              |              | Yes and bulk |              |
| Copy as a new draft                    | Yes          | Yes          | Yes          | Yes          |              |
| Pin or unpin, Move to top, share kit   | Yes          |              |              |              |              |
| Export                                 | Yes and bulk | Yes and bulk | Yes and bulk | Yes and bulk | Yes and bulk |
| Restore, Delete for good               |              |              |              |              | Yes and bulk |

- **Only on Feed:** pinning, Move to top and the share kit, because they need a live post. Archive has everything else Feed has, with Unarchive instead of Archive.
- **Bulk actions** check and change each post exactly as its own button would. At the end they show how many worked and why any were skipped. They cover up to 1,000 posts at a time, in smaller parts with progress shown. If more posts match, the page says so first, and staff can run it again for the rest.
- **Changing the labels or publisher** can't add anything to a live or scheduled post that would stop it from being published, such as a fee or contact details nobody has confirmed.
- **Undo** appears after Archive, Unarchive and Delete (to Trash). Deleting for good always asks for confirmation, and bulk deletion also means typing DELETE.
- **Unarchive** puts a post back where it was. A post that had been live goes back to its original place in the feed, so old posts don't jump to the top. A scheduled post goes to Drafts. If its end date has passed, it returns as Closed, and its time before going back to Archive starts again.
- **Reopening** a post whose end date has passed asks for a new one.
- **Restore** returns a post to the page it was deleted from. A scheduled post whose time has passed goes to Drafts.
- **Move to top** shows the post as "Reposted" and can be used once a day per post.

### 6.6 Scheduling

- Staff pick a date and time with the site's pickers. Times are in India time (IST), from 5 minutes to a year ahead.
- The server checks every minute and publishes each post once, even with several copies of the server running.
- **If it can't be published** (a check fails, or an upload isn't ready), it stays on the Scheduled page marked **Failed** with the reason. The person who scheduled it is notified, and the sidebar badge counts it.
- **If the server was down,** the post goes out when it's back. If that's more than 6 hours late (changeable in Settings), it's held and marked **Missed**, and that person is notified too, so an old walk-in notice can't go out late.
- **Editing a scheduled post never publishes half-finished changes.** If its time comes first, the last saved version goes out (section 7.3).
- **Unschedule** moves a post to Drafts. **Change time** works from the list, or in the calendar by dragging or with a button. In bulk, staff can set one time, move every post earlier or later, or spread them out (for example, one every 20 minutes between 9 AM and 8 PM).

### 6.7 Bulk Post

**What it takes:**

- **Files:** CSV, TSV, Excel (.xlsx), Word (.docx), PDF (D4), TXT, Markdown (.md), HTML, JSON, and a chat exported from WhatsApp as a text file (without media). Older .xls and .doc files are refused, with a message to save them as .xlsx or .docx.
- **Pasted text:** one message or many.
- **Pictures:** one post per picture, or matched by file name to rows in a sheet.
- **Limits:** 10 documents or sheets of up to 10 MB each, plus 100 pictures (each within the usual photo limit), and up to 500 posts per batch.

**Steps:**

1. **Add and set up.** Add files, pasted text and pictures. There are sample Excel, CSV, Word, TXT and Markdown files to download, and a list of every column a sheet can have. Each thing that's added is read straight away, then staff check how it becomes posts:
   - **A sheet:** which row has the headings, and what each column is. The page suggests matches and remembers what staff choose. Each row can be a social post or one role, and rows with the same group value become one requirement with several roles (more than 20 roles become several posts). A "Whole message" column can hold a full WhatsApp message in each row. A cell that can't be read goes in the post's text, with a note, so nothing is lost. Broken rows are pointed out too.
   - **A text, Word file or PDF:** where each post starts. Staff can join, split or leave out any part.
   - **A WhatsApp chat:** which messages are posts. Staff can find them by date or words, or see only ones that look like posts, which start ticked. Senders' names and numbers are never kept. Those in the message text are treated like any others.
   - **Pictures:** a post for each one, or only for the rows that name them.
2. **Check.** Each post is marked **Ready**, **Needs a fix**, **Possible duplicate** or **Not allowed**, with what's wrong. It can be previewed, ticked, and changed in Create Post's own form, beside what it was read from. "Save and fix the next one" goes through the ones that need a fix. Possible duplicates (of a post on the page, or an earlier one in the batch) start unticked, and posts that aren't allowed can't be posted. When a message doesn't name a company, the post says "Company name hidden", unless staff add it.
3. **Post.** Choose the publisher, labels, hashtags, source, end date and contact permission (D10) for all of them. A post's own values win, and labels and hashtags are added together. Then publish now, save as drafts (which can still need a fix), or schedule at one time or spread out, with the first and last times shown first. If someone has changed which posts are ticked in the meantime, it stops and asks staff to check again.

**While it's posting:** it carries on in the background even if the page is closed, as the person who started it, and stops if they lose permission. Each post goes through the usual checks again. Nothing is posted twice, even if it restarts. One that can't be posted is left out with the reason, and the rest carry on. It can be stopped at any time, and posts already made stay. If its job is ever lost, the hourly upkeep starts it again.

**At the end:** staff see what was made, what wasn't and why, and where the batch's posts are now, with a link to each list. They can:

- open the batch again to post the rest (ones that couldn't be posted are ticked again);
- download the rows that still need fixing, with what went wrong, to fix and add to a new batch;
- undo the batch, which moves all its posts to Trash. Any they restore stay restored.

Past batches stay on the page. Files themselves are never kept, and what was read from them is cleared after 30 days.

### 6.8 Publishers

- **Default:** Hire Adda, with its logo. Settings can change its name, short line and logo.
- **For one post:** staff choose or type another name, mark it as a person or company, and can add a short line such as "Recruiter, ABC Consultants". That replaces the default for that post only. The name can be saved to use again.
- **The other publishers' picture:** the first letter of their first name on a gradient. Titles such as Mr, Ms or Dr are skipped, and any language's letters work. Each publisher keeps the same gradient, and white letters always have enough contrast.
- **Nobody can pretend to be us:** only the default publisher can use the logo, and names that look like the default name or "Hire Adda" are refused.
- **Changing the default** updates every post that uses it. Posts with another publisher stay the same.

### 6.9 Reports, Insights and Settings

**Reports:** visitors can report a post because it asks for money, looks fake, has wrong details, is filled, is offensive, or another reason. They can also choose **Remove my details**, which needs an email address so staff can reply. Staff can keep, edit, close, archive or delete the post, or remove just the contact details, and record why. They check each removal request first, so nobody can have someone else's details removed just by asking. By default, reports never hide a post automatically, so a rival can't use them to take posts down.

**Insights:** for any dates, and compared with the period before: posts, views, visitors, contact taps, shares and opens, link clicks, poll votes, Useful rate, and answers to "How useful is this feed?". The page also shows top posts and the best days and times, split by post type, place, role, label, source, publisher and who posted. Everything can be exported as CSV. Clicks on the cards stay in Conversions with the site's other buttons.

**Settings:**

- **Page:** on or off (it starts off, D17); the message while it's off; the banner's wording; SEO title and description.
- **Publishers:** the default and saved publishers.
- **Feed:** posts per page, default sort and view, cards on or off, and how often they appear between posts.
- **Reactions:** Useful, Not useful, Share and polls on or off, and which counts are public (D6).
- **Posting:** limits, which media are allowed, labels, the source list, and duplicate checking.
- **End dates:** how long posts stay open, whether closed ones go to Archive by themselves (off: they all stay, marked Closed), and how many days after closing (D7).
- **Scheduling:** posting hours, the gap when spreading posts out, and the limit for late posts.
- **Safety:** one-tap contact (D2), contact permission (D10), the safety message, and optionally hiding a post after a set number of separate reports (off by default).
- **Search engines:** which posts to list, and the 50-word minimum (D8).
- **Trash:** how many days posts are kept (D5).
- **Storage:** how much space the feed's files take up, and whether the nightly clean-up deletes unused files or only lists them (section 7.4).

Settings start with the locked decisions. Every change is checked before it's saved, takes effect straight away, and is recorded in the audit log. Anything switched off is also refused by the server, not just hidden. Posts that have already been published can keep what they have, so they can still be updated (a poll people have voted in can't be taken out). If the page stays off for a long time after launch, Google may remove it until it has been back on for a while. If two people change Settings, the second person is warned instead of replacing the first one's changes.

### 6.10 Permissions and the new role

| Permission                                  | Allows                                                                                                                                                       | Community Manager |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------- |
| `community.posts.view`                      | See every list, post and count                                                                                                                               | Yes               |
| `community.posts.create`                    | Write drafts and change their own, upload media, use smart fill and copy posts they can see. Without `community.posts.view`, **Drafts** shows only their own | Yes               |
| `community.posts.edit`                      | Edit anyone's posts, including their publisher, labels and contact details, and restore earlier versions                                                     | Yes               |
| `community.posts.publish`                   | Post, schedule, unschedule, change times, archive, unarchive, close, reopen, pin and move to top. Needed to save changes to a live or scheduled post too     | Yes               |
| `community.posts.delete` (marked sensitive) | Move posts to Trash, restore them and delete them for good                                                                                                   | Yes               |
| `community.posts.export` (marked sensitive) | Export the lists they can see. They include contact details only if those were chosen                                                                        | Yes               |
| `community.bulk`                            | Use Bulk Post. Publishing or scheduling a batch also needs `community.posts.publish`                                                                         | Yes               |
| `community.publishers.manage`               | Add, edit and remove saved publishers. Only `community.settings.edit` can change the default                                                                 | Yes               |
| `community.reports.view`                    | See reports. Reporters' contact details also need `community.reports.resolve`                                                                                | Yes               |
| `community.reports.resolve`                 | Act on reports. Changing the post also needs its own permission                                                                                              | Yes               |
| `community.insights.view`                   | See Insights                                                                                                                                                 | Yes               |
| `community.settings.view`                   | See Settings                                                                                                                                                 | Yes               |
| `community.settings.edit`                   | Change Settings                                                                                                                                              | No (D16)          |

- **Community Manager** is created automatically when the new version starts, like our other built-in roles. The **Read Only Auditor** role gets the `.view` permissions only.
- **Contact details:** anyone who can see posts can see their contact details, because they're meant to be public.
- The server checks permission on every request, and for every post in a bulk action. Hiding a button is never the only protection.
- Overriding a money check (D9) is for super admins only and can't be given to admins.

### 6.11 Notifications and badges

- **Notifications** (in the panel only, D18): whoever scheduled a post hears if it failed or was missed, whoever ran a batch hears when it finishes, and whoever uploaded a file hears if it couldn't be processed. New reports go to staff who can act on them, and clear for everyone once handled.
- **Sidebar badges:** open reports, and scheduled posts that failed or were missed.

## 7. How it works underneath

### 7.1 A separate system

- None of the new tables link to companies, candidates or jobs. The only account links are to staff, to record who did what. If a staff account is deleted, its posts stay.
- Posts never appear in job search, recommendations, matching, job alerts, company pages, imported jobs or the job feeds.
- Reactions, votes and contact taps are never saved against an account, even when someone is signed in. Signing in only changes which promotional cards they see.
- A recruiter or company named in a post isn't matched to one on Hire Adda, even if they're the same.

### 7.2 New tables

One migration adds only new tables and types. It changes nothing that exists, can safely be run again, and doesn't affect the previous version during a deploy. CD applies it, as usual.

| Table                                                             | What it holds                                                                                                                                              |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CommunityPost`                                                   | Number, address, type, status, text, publisher, labels, hashtags, dates, pin, totals, search text, source and notes, the version number, and unsaved edits |
| `CommunityRequirement`, `CommunityRequirementRole`                | A requirement's shared details, and each of its roles                                                                                                      |
| `CommunityPostContact`                                            | Up to five contacts, with who confirmed permission and when                                                                                                |
| `CommunityMedia`                                                  | Photos, videos, audio, files and link pictures, with sizes, order, alt text and processing status                                                          |
| `CommunityPoll`, `CommunityPollOption`, `CommunityPollVote`       | Polls, their options and votes                                                                                                                             |
| `CommunityReaction`                                               | One choice per browser per post, and any reason given                                                                                                      |
| `CommunityShare`                                                  | Each shared link's code, channel and number of opens                                                                                                       |
| `CommunityPostDaily`                                              | Daily counts for each post                                                                                                                                 |
| `CommunityReport`                                                 | Reports, removal requests, and what staff did                                                                                                              |
| `CommunityPostVersion`                                            | Each post's last 50 saved versions                                                                                                                         |
| `CommunityPublisher`                                              | Saved publishers                                                                                                                                           |
| `CommunityImport`, `CommunityImportSource`, `CommunityImportItem` | Bulk Post batches, what was read from each file or text (the file itself is never kept), and each post in them                                             |
| `CommunityBlockedContact`                                         | Numbers and emails not to be posted again, kept only as scrambled codes                                                                                    |
| `CommunityFeedback`                                               | Answers to "How useful is this feed?", with no personal details                                                                                            |

Settings go in `SystemConfig` (`community.settings`), like other features' settings. If a saved setting is missing or wrong, its default is used.

### 7.3 Publishing and editing

| From      | Can move to                                                           |
| --------- | --------------------------------------------------------------------- |
| Draft     | Published, Scheduled, Archive, Trash                                  |
| Scheduled | Published (on time or now), a new time, Drafts, Archive, Trash        |
| Published | Archive, Trash. "Closed" is a mark on the post, not a separate status |
| Archive   | Back where it was (Published or Drafts), or Trash                     |
| Trash     | Back where it was, or deleted for good                                |

- **One way to publish:** the Post button, Drafts, Scheduled, Bulk Post and the schedule all use the same code and checks. It makes every change together or none at all.
- **Nothing is published twice:** repeated clicks, restarts and several servers acting at once can't create a duplicate. Any move not in the table is refused.
- **Dates:** the first publish date never changes. A separate date sets the post's place in the feed, and only Move to top changes it after publishing.
- **Editing a live or scheduled post:** changes are saved separately until staff press **Update post**, so visitors never see half-finished edits and the schedule never publishes them.
- **When two people edit the same post:** the edit lock shows who's working on it. If someone else has saved first, the second person sees that it changed, instead of replacing the other's work. They can keep their own version as a new draft.
- **Unsaved changes:** each browser keeps a copy of changes the server doesn't have yet, so a crash or lost connection doesn't lose them. They're offered the next time the post is opened. If someone else has saved the post since, they can only be kept as a new draft.
- **Polls with votes:** staff can't change the question, the options or how many can be chosen. They can end the poll early or give it more time.
- **History:** every saved version shows who made it and what changed. Staff can restore one, which creates a new version. Restoring never brings back contact details removed after a "Remove my details" request.

### 7.4 Media

- **Photos** (JPG, PNG, WebP or AVIF, up to 10 MB each) go through the server. It checks the real file type, turns the photo upright, removes hidden data such as location, and saves 480, 960 and 1600 px versions in R2 (D3). Phones load only the size they need, without using our server's image resizer. iPhone HEIC photos are refused with steps to save them as JPG.
- **GIFs** (up to 8 MB) are limited by size and number of frames.
- **Videos** (D12), **audio** (up to 20 MB) and **files** (up to 5 of 20 MB each) go straight from the browser to a temporary place in storage. The server checks the real type and size, then copies accepted ones to their permanent place. Videos that some phones can't play, such as HEVC, are refused with steps to fix them. Audio that isn't widely supported is converted to MP3 in the staff member's browser.
- **Files** can be PDF, DOCX, XLSX, PPTX, CSV or TXT. Files with macros, old Office formats, password-protected files and PDFs that run scripts or open other programs are refused. So are Office files with another file hidden inside, or that start a program or load something from elsewhere when they're opened. Charts in Word and PowerPoint keep their data.
- **Web page files and SVG images** can't be uploaded to posts. Bulk Post reads HTML as text only, and never stores or serves the original file.
- **Clean-up:** a nightly job removes temporary uploads after a day and unused files after two. Before deleting a file, it checks the database to make sure no post, unsaved edit, version or batch still uses it. It only touches Community files, has a nightly limit, and starts by only listing what it would remove. Files belonging to posts deleted for good are removed in the same way.
- **If storage fails,** the post keeps its text, and staff can try the file again.
- **Deleted files:** our storage and public file address are public, but each file's address is long and random. Drafts' files can be opened only by someone who has the exact address. Once a file is deleted, saved copies may stay in browsers or Cloudflare for up to a day.

### 7.5 Keeping pages up to date

- Every change visitors can see clears the saved feed and that post's page, in both the API and the website.
- Counts and the visitor's own reaction load separately, so one person's vote never reaches someone else's page, and a new vote doesn't clear the saved feed for everyone.
- **During a deploy,** old and new versions run side by side for several minutes. If an older copy of the API gets a request it doesn't know, it answers 404 (`ROUTE_NOT_FOUND`). So the website shows "This post is no longer available" only when the API uses its own code for a missing post, not for just any 404. Any other failure shows "couldn't load" with a retry, and isn't saved. On a post's page, Google gets a server error, so it tries again later instead of removing the page.

### 7.6 Counting, search and background jobs

- **Views** count when at least half the post is on screen for one second, once per browser per day. Bots and staff don't count. Views collect in Redis and are saved to the database every minute. Redis is small, so unique visitors are estimated with a compact counter that's deleted after two days.
- **Reactions, votes, contact taps and shares** go straight to the database. Each changes its total in the same step, so two at once can't lose a count.
- **Search and filters** use Postgres, whose word-matching extension (`pg_trgm`) is already in use. A new post can be found straight away, without waiting for a separate search index. The public and staff lists use separate search text, and only the staff one includes contact details.
- **Four new background jobs** join `scheduler-queue`: publishing due posts (every minute), saving views (every minute), closing and archiving ended posts and updating Trending (hourly), and clean-up (nightly). If an older copy picks one up during a deploy, it skips it, and the next run catches up. Bulk Post batches and other longer work use their own queue, with a small limit on how many run at once.

### 7.7 API

- **Public** (`/public/community/…`), with no login: feed, post, similar posts, filter options, new posts, counts, page settings, react, vote, show contact, views/clicks/shares, report, and feed feedback. The sitemap list is at `/public/sitemap/community`. While the page is off (D17), only its on/off setting and "off" message are public.
- **Staff** (`/super-admin/community/…`): posts, every action in section 6.5, versions, export, uploads, checks, link previews, smart fill, publishers, batches, reports, insights and settings. Each action is limited and has its own permission check. Every staff change is recorded in the audit log, with one entry per post for bulk actions. So is every time staff open posts, the schedule, reports or what Bulk Post read, but not what they searched for. Entries never include a post's words or anyone's details, even when something is refused.
- Public answers are built from a fixed list of allowed fields, and a test fails if anything else gets in. Staff names, sources, notes, drafts and hidden contact details are never included.
- The larger requests (long posts, many roles, Bulk Post) are added to the request-size list and checked with `npm run audit:body-limits`. Public POST requests are added to the audit log's exceptions list, because they aren't staff changes.

## 8. Safety and privacy

| Risk                                   | What protects against it                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fake or paid jobs                      | The checks before publishing (D9), a warning beside the contact buttons, reports, and the guidelines page (D15)                                                                                                                                                                                                                                                                                                   |
| Contact details being collected        | With one-tap contact (D2), they're kept out of the page, feeds, previews, JSON-LD and search. Show contact has its own limits for each browser and address, and a Cloudflare Turnstile check after unusual use. Closed, archived and deleted posts never give them out. This makes collecting them in bulk much harder, but can't stop it completely                                                              |
| Fake votes, reactions and reports      | One per browser, a limit per address high enough for shared mobile networks, and Turnstile on reports and after unusual activity. Views, clicks, shares and opened links stop counting past an hourly limit. Someone can still clear their browser and vote again, so these counts are a guide, not proof                                                                                                         |
| Harmful code in text or links          | Text is cleaned on the server when it's saved. Only web, email and phone links are allowed. They're marked `nofollow` and `ugc`, show the real website, and open safely in a new tab. Shortened or lookalike addresses are flagged to staff before posting                                                                                                                                                        |
| Harmful files                          | The checks in section 7.4. This isn't a full virus scan                                                                                                                                                                                                                                                                                                                                                           |
| Link previews reaching our own systems | Every link and redirect (3 at most) is checked, and the connection goes only to the address that was checked. Private addresses are refused, with limits on size and time. robots.txt and the crawler's other published rules are followed (D13). The preview picture is saved as a clean, small image                                                                                                            |
| Broken or huge bulk files              | Each file is read in a separate process with memory, time and page limits, so a bad file can't freeze the site. Compressed files are also limited by their opened size                                                                                                                                                                                                                                            |
| Formulas in CSV exports                | Cells that Excel or Google Sheets would run as formulas are made safe                                                                                                                                                                                                                                                                                                                                             |
| Personal details                       | Addresses are never stored as they are, only as short codes that change every month and are deleted after 90 days. Reporters' emails are deleted 180 days after the report is closed. Bulk Post never keeps the files themselves, and what was read from them is deleted after 30 days. The Privacy Policy and Cookie Policy will explain the browser code from section 5.6 and what's kept                       |
| Removing someone's details             | Staff can remove them from the live post, saved versions, unsaved edits, search text, and batch data in one step. They can choose to block that number or email from being posted again; only a scrambled version is kept for this. They also go from staff's reasons, the note on a post that didn't go out, and the post's reports once they're handled. The audit log records the removal, but not the details |
| Mistakes by staff                      | Undo, Trash, history, confirmation messages, duplicate warnings, and one button to undo a whole batch                                                                                                                                                                                                                                                                                                             |

## 9. SEO, and everywhere the page is listed

- **Feed page:** title, description, canonical address, Open Graph and X (Twitter) previews, robots tags, and previous/next page links. As on `/jobs`, filtered pages and later pages point to `/community` as the main version.
- **Feed JSON-LD:** CollectionPage, WebPage, BreadcrumbList, ItemList (of the first posts on the page), and FAQPage with exactly the questions and answers shown on the page.
- **Post pages:** their own title, description, canonical address, dates, author and preview picture. JSON-LD: Article, WebPage and BreadcrumbList, plus VideoObject for videos. Photos are included in the Article.
  - **Not forum or social post markup** (`DiscussionForumPosting` or `SocialMediaPosting`): Google's rules say these are for posts by users, not by a site's own team.
  - **Not JobPosting:** posts are passed on from other sources. For now, only our own jobs, imported jobs with the employer's permission and some official notices can have this markup. Community posts haven't been confirmed with the employer. Google also requires complete details.
- **What Google lists:** set by D8. All other posts and closed ones are marked `noindex`. Archived and deleted posts return a 404.
- **XML sitemap:** `/community` goes in the main pages file. Listed posts go in their own files, with their pictures and update dates: number 11 while there are up to 10,000, then 16 files (4000 to 4015), past 144,000 posts 256 (4100 to 4355), and past 2,304,000 posts 4,096 (40000 to 44095), split by post id exactly as the jobs' files are (4 Dec 2026), so tens of millions of posts fit and each is in one file only. The sitemap index includes them only when there are posts to list, so search engines never get an empty file. The files can only be opened while the index includes them (and the level either side, while the servers' counts disagree). Once the first or last post is listed or removed, every server switches within seconds.
- **Human site map:** the feed page, an example of a post address, and the community feeds.
- **Robots:** `/community` goes in **both** allow lists. The share code (`?ref=`) is already covered by a rule that keeps search engines from treating it as a separate page.
- **Feeds:** RSS, Atom and JSON at `/community/feed.xml`, `/community/feed.atom` and `/community/feed.json`, linked from the page's code. They list the newest 50 open posts (short ones too) and never include contact details, whatever Settings says. Readers have to check each time, so a post that's removed doesn't stay in their copy. While the feed is off, these addresses return a 404. If our server can't read the posts, readers are told to try again later, so they never get an empty feed.
- **IndexNow:** search engines such as Bing are told when a listed post is published, changed, closed, archived or deleted. Bulk changes are sent together.
- **Also listed in:** `routes.ts`, the public paths in `proxy.ts`, `llms.txt`, `llms-full.txt`, `ai.txt`, the structured data checker, and the Legal & Docs page (feeds and guidelines).
- **The guidelines page (D15)** gets its own metadata and JSON-LD, plus entries in both sitemaps, robots and the Legal & Docs page. All of these go live with the deploy.
- **While the page is off (D17):** it's `noindex`. Its menu item, entries in both sitemaps, feeds and their links on the Legal & Docs page are off too. Only the fixed files (robots, `ai.txt` and the `llms` files) mention it from the deploy, and that doesn't make it public. One switch turns everything on.
- **Posts published while it's off** stay private. They appear in their usual order when you switch it on, and IndexNow is told about the ones Google can list. Until then, nothing is sent to IndexNow.
- **Bulk and scheduled posts** get the same SEO as any other post.

## 10. Build phases

These run in order, because each phase builds on the ones before it. Each phase includes its tests and documentation.

### Phase 1. Foundations

- The tables and migration, settings, permissions, the role, audit entries and the basic API.
- The publishing code (section 7.3), with the allowed moves and checks.
- Cache tags and request sizes, and fixes for problems 2 and 3 in section 4: the rule that blocks uploaded videos and audio, and formatting in list fields.

**Done when:** every move in section 7.3 is tested, including refused ones. Two attempts to publish at once create one post. Every staff route has a permission check and an audit entry. The migration only adds things, and existing admin pages work as before.

### Phase 2. Media

- All uploads, checks, sizes, the upload area, alt text, captions, reordering and cropping.
- The slider, full-screen viewer and players (videos, audio, GIFs and files).
- Nightly clean-up, which only lists files until you approve deleting them.

**Done when:** each file type works and bad files are refused with a clear message. Location data is gone from photos. Media works at every width, with touch, keyboard and screen readers. A test proves that clean-up never picks a file still in use.

### Phase 3. Create Post: social posts

- The editor's `post` mode and everything in section 6.2 except requirements, including the publisher, preview, drafts, checks, Post and the share kit.
- Publishers (section 6.8), both here and in Settings.

**Done when:** text only, media only and every mix can be posted. WhatsApp formatting pastes correctly. Every other editor gives exactly the same output as before. Work isn't lost after a refresh, lost connection or someone else's edit. A double click creates one post.

### Phase 4. Requirement form and smart fill

- Every field, several roles, contacts, walk-ins, live headline, checks, and smart fill.

**Done when:** every field in section 6.3 saves, can be edited, and shows correctly. Smart fill is tested on sample messages (and your real ones, if you send them), with anything it can't place kept. Rich text stays formatted for every role.

### Phase 5. Staff lists

- Feed, Drafts, Archive and Trash, the post details and edit pages, and history.
- Every single and bulk action in section 6.5 that doesn't need scheduling. Counts appear as Phase 8 adds them.

**Done when:** every box in the table in section 6.5 works, except scheduling. Bulk actions give the same result as single ones, with a reason for each post skipped. Exports, filters, sorting, pages, undo and "select all that match" work. Unsaved edits never reach a live post.

### Phase 6. Scheduling

- The schedule job and the Scheduled page, as a list and calendar, with every single and bulk action, including scheduling from Drafts.

**Done when:** each post goes out once and on time, even with several servers. Failed and missed posts are held with a reason and a notification. IST times are right on computers set to other time zones. Changes made to a scheduled post never go out until saved. The calendar works without a mouse.

### Phase 7. The public feed and post pages

- Cards, filters, search, sorting, views, pages, live updates, the post page and every situation in section 5.12.
- The one-tap contact and apply buttons.

**Done when:** new posts appear straight away, or within about 20 seconds on an open page, without moving what someone is reading. Nobody needs an account. Back and shared links keep the filters. Search also works in Hindi and other Indian languages. Contact details aren't anywhere in the page, its code, search or previews before the tap. An older copy of the API, or an API error, never makes a real post look deleted.

### Phase 8. Reactions, polls, shares and reports

- Public reactions, polls, shares, views, contact taps and reports, with their limits.
- Every count on the staff pages, and the Reports page with its badge.

**Done when:** many votes at once give the right totals. One browser can't vote twice, and people on the same network can all vote. Staff and public counts match. Reports and removal requests can be handled from start to finish. Animations respect the less motion setting.

### Phase 9. Banner, right rail and cards between posts

- The banner, all the drawings, every card in section 5.10, and the bar on phones.
- The menu item, shown only while the page is on (D17). The footer link built with it was removed on 4 Dec 2026 (D14).

**Done when:** every card reaches the right people and destination, with its clicks tracked. Text contrast passes across every gradient. Nothing overlaps at any width or orientation. `/jobs`, `/companies` and Find Jobs cards are unchanged.

### Phase 10. SEO, feeds and listings

- Everything in section 9, plus the guidelines page (D15), preview pictures and the switch for launch (D17).

**Done when:** every place in section 9 is covered by a test. JSON-LD matches what each page shows. Closed, archived, deleted and short posts follow D8. The sitemap never has an empty file, and no contact details appear anywhere. While the page is off, nothing links to or lists it except the fixed files in section 9. One switch turns everything on, including posts published earlier.

### Phase 11. Bulk Post

- Every file type, pasted text and pictures, matching columns, splitting text, checks, batches, undo and downloadable samples.

**Done when:** every supported format works from start to finish on sample files, and on yours if you send some. Damaged, very large or unsafe files can't freeze or crash the site. Each batch is safe to restart, never posts twice, and reports every row. Undoing a batch moves all its posts to Trash.

### Phase 12. Insights, Settings and final work

- Insights, the rest of Settings (those needed earlier are built in their phase), notifications and badges.
- A full check against sections 2 to 9 and 12, your message in the appendix, and "without breaking or removing anything".
- The main guide (`hire_adda_walkthrough.md`) and the owner guide, plus this plan's final status.

**Done when:** every row in section 3 is ticked off with the files and tests that cover it. Any check that wasn't run is listed openly.

## 11. Checks, launch and risks

### How it will be checked

- **Tests** are written with each phase. They cover publishing, scheduling, permissions, votes at the same time, hidden contact details, files, Bulk Post, SEO and the shared parts that must stay the same.
- **When to run them:** you've asked me not to keep repeating checks. I recommend **one full check at the end:** type checks, lint on changed files, and the new tests plus related existing ones. It runs only with your OK. For anything risky, I'll ask before running a small test sooner.
- **Visual checks:** because you don't want builds or a dev server on this PC, I'll check the design by drawing the components on their own at each width. The full pages can only be checked on the live site, with the page still off to visitors. For this, staff get a private preview: signed-in staff who can view posts can open the real page while it's off.
- **You test before launch:** section 10's "Done when" lists are now a short checklist to try on your phone and computer: [TEST-CHECKLIST.md](TEST-CHECKLIST.md).

### Launch

1. Nothing is deployed before the module is finished. The earlier finished work and this module go out together (section 1).
2. After the build and the check you approve, I commit everything only when you ask, as one commit. It includes the migration, which CD applies. It also goes live only when you push.
3. After it's deployed, the page is still off. I check (read-only) that the website and the API have both finished updating. They update separately, in stages, and either can stop partway even when the deploy shows as successful.
4. You give staff the role, check the settings and set up any extra publishers.
5. The team tries the real thing with the checklist above: creating posts, scheduling, bulk posting, and using the private preview on different phones and computers. They can publish the first posts now, because visitors only see them once the page is on.
6. I check the background jobs (four more), errors, storage and page speed, read-only.
7. You switch the page on (D10 was approved on 1 Dec 2026). I then check the menu, page, both sitemaps and feeds on the live site.

**If something goes wrong:** switch the page off in Settings. Visitors immediately get the "off" message, and all posts are kept. Going back to the previous version is also safe, because it ignores the new tables.

### Risks

| Risk                         | How it's handled                                                                                                                                                                                                                                                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extra load on the VPS        | Videos aren't converted here, photos are processed a few at a time, and Bulk Post runs in the background with limits. Live checks use a small saved list, stop while the tab is hidden, and have their own limit. I don't have a measured capacity for this page, so I'll watch it after launch |
| A third Hostinger suspension | No crawling, port checks or bulk outgoing requests. The only new outgoing requests are for storage, IndexNow and one link preview at a time, when staff ask for it (D13)                                                                                                                        |
| Storage costs                | Upload limits, clean-up, YouTube/Vimeo links, and the storage total in Settings. 100 videos of 100 MB each would use about 10 GB                                                                                                                                                                |
| Redis filling up             | Counts are kept short-term with fixed limits, then saved to the database. Redis also runs the job queues, so it must never fill up                                                                                                                                                              |
| Changes to shared parts      | The editor, share dialog, sign-up cards, phone bar, header, sidebar, security rules, website cache, sitemap and robots are shared. New behaviour is opt-in where possible, and tests cover what must stay the same                                                                              |
| A deploy that stops partway  | The page is off at launch, and I check that both the website and the API have finished before you switch it on. For later deploys, see section 7.5                                                                                                                                              |
| Wrong details in smart fill  | Staff check the highlighted details before posting                                                                                                                                                                                                                                              |
| Very large module            | It's built phase by phase, and stays off until it's ready. Section 3 is used to check that nothing was missed                                                                                                                                                                                   |

## 12. Extras I've added, and what's left out

**Extras included (D19).** All 22 are locked in:

1. Several roles in one requirement.
2. Smart fill from pasted messages.
3. A WhatsApp copy button, share pictures and a QR code for each post.
4. A post number, such as CF-1042, that callers can use.
5. Pinning up to three posts, and Move to top.
6. Closing and reopening posts, with automatic end dates (D7).
7. A Trash page with restore (D5), and Undo.
8. Version history and restoring earlier versions.
9. A warning when two people edit the same post.
10. Duplicate warnings.
11. Copying a post as a new draft.
12. A calendar for scheduled posts, and spreading them out automatically.
13. Reports, removal requests, a Reports page and an option to block someone's details from being posted again.
14. An Insights page with CSV export.
15. Optional reasons after Not useful, and the question about the feed.
16. Audio, files, coloured backgrounds, buttons and link previews (D13).
17. Labels, hashtags, places, and private sources and notes.
18. Saved publishers.
19. A private staff preview while the public page is off.
20. Community RSS, Atom and JSON feeds.
21. Similar posts, a Popular now card and walk-in calendar files.
22. WhatsApp chat files, pictures, and HTML and JSON files in Bulk Post, plus undo for a whole batch.

**Left out for now:**

- **Comments** (D11).
- **Posting automatically to WhatsApp Channels, Facebook, LinkedIn or X.** I didn't find an official way to post to WhatsApp Channels. The others need their own developer accounts, approvals and, in some cases, fees. The share kit makes manual posting quick.
- **Turning an inbox WhatsApp message into a post.** It's useful, but changes the WhatsApp module, so it would be a separate job. For now, staff can copy a message into smart fill.
- **Letting recruiters post for themselves.** You asked for staff-only posting. This would need accounts, checks and moderation.
- **Converting videos, reading text in pictures, or writing posts with AI.** These use a lot of server power or cost money. Scanned PDFs aren't read either (D4).
- **Live video, stories, mentions, reposts and following.** These need visitor accounts or personal profiles.
- **JobPosting markup** (section 9).

## 13. Rules for the whole build

**From your message:**

- Build everything here, whether complex, major or minor. Nothing is left behind, and nothing is done halfway.
- Work end to end across the full stack, with no gaps, loopholes or problems.
- Don't break or remove anything.
- Keep it separate from the companies and candidates on Hire Adda.
- Match how the rest of the site works.
- Your decisions are locked (section 2), and you gave the go-ahead on 30 Nov 2026.

**House rules:**

- **Public and staff pages** use the site's own date and time pickers, tooltips, toasts, upload area, editor, tables, pages and filters. No browser tooltips, plain date inputs or bare file inputs. Fields never get their ids from their labels.
- **Design:** one light theme, the site's responsive rules, and no sparkle icons. "AI" isn't used in the wording.
- **SEO:** new public pages go in both robots lists. Server-side page data uses the server's own request headers, so visitors' limits don't apply. `/hiring-enquiry` is never linked from candidate pages, so the "Hiring? Post a job" card doesn't use it.
- **Code:** rich text is cleaned on the server before it's checked and saved. Staff changes are in the audit log. Plain text fields still go through the site's usual text cleaning.
- **Notifications:** the four new notices are in the panel only (D18). Any other new notice needs your WhatsApp decision first. No outside email provider.
- **Server:** no crawling, no bypassing sites that block us, and nothing heavy. Never restart k3s or the mail server.
- **Database:** only CD applies migrations. Production access during checks is read-only.
- **Packages:** only `unpdf` is approved (D4). Any other needs your OK first.
- **Process:** no dev server or builds, checks only as agreed in section 11, and no commit or push until you ask.

## 14. Build progress

| Phase                                         | Status                                                                                                                                                                                                |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Foundations                                | Built, with tests (all passing)                                                                                                                                                                       |
| 2. Media                                      | Built, with tests (all passing)                                                                                                                                                                       |
| 3. Create Post: social posts                  | Built, with tests (all passing)                                                                                                                                                                       |
| 4. Requirement form and smart fill            | Built, with tests (all passing)                                                                                                                                                                       |
| 5. Staff lists                                | Built, with tests (all passing)                                                                                                                                                                       |
| 6. Scheduling                                 | Built, with tests (all passing)                                                                                                                                                                       |
| 7. The public feed and post pages             | Built, with tests (all passing). Its SQL first runs on a real database when it’s deployed (14.2)                                                                                                      |
| 8. Reactions, polls, shares and reports       | Built, with tests (all passing)                                                                                                                                                                       |
| 9. Banner, right rail and cards between posts | Built, with tests (all passing). The banner was redesigned on 1 Dec 2026 (5.2). Every card and the banner were drawn with the site's own styles at widths from 280 to 1920 px, and nothing overlapped |
| 10. SEO, feeds and listings                   | Built, with tests (all passing)                                                                                                                                                                       |
| 11. Bulk Post                                 | Built, with tests (all passing). Every sample file was made and read back correctly, and each page was drawn at 360, 768 and 1280 px, with nothing overflowing                                        |
| 12. Insights, Settings and final work         | Built, with tests (all passing). Every page was drawn (14.2), and each section was compared with the code                                                                                             |

### 14.1 Your 54 requests, ticked off

Each row in section 3 is covered by the files and tests below. A script checked on 1 Dec 2026 that every one of them exists. API files are in `backend/src`, and most are in its `community` folder. Site files are in `frontend/src`, and most are in `components/community`, `components/super-admin/community` or `lib/community`. "Drawn" means it was drawn with the site's own styles (14.2).

| #   | What covers it                                                                                                                                                                                                      | Tests                                                                                                                   | Drawn           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | API: `feed.ts`, `routes/public-community.routes.ts`; site: `app/community/page.tsx`, `feed/CommunityFeed.tsx`                                                                                                       | API: `feed`, `public-routes`, `public-view`; site: `feed`                                                               | Yes             |
| 2   | API: `config/permissions.ts`, `services/permission.service.ts`, `access.ts`                                                                                                                                         | API: `wiring`, `lifecycle`                                                                                              |                 |
| 3   | API: `smart-fill.ts`, `imports/batches.ts`; site: `editor/PostEditor.tsx`, `bulk/BatchPage.tsx`                                                                                                                     | API: `smart-fill`, `imports/batches`; site: `smart-fill`, `bulk/bulk`                                                   | Yes             |
| 4   | API: `routes/public-community.routes.ts`, `visitor.ts`, `guard.ts`; site: `api.ts`                                                                                                                                  | API: `public-routes`, `live`; site: `post-actions`                                                                      |                 |
| 5   | API: `live.ts`, `contact-text.ts`, `plain-text.ts`; site: `ContactBlock.tsx`, `reach.ts`                                                                                                                            | API: `contact-text`, `plain-text`, `live`, `public-view`; site: `post-actions`, `reach`                                 | Yes             |
| 6   | site: `components/layout/Header.tsx`, `CommunitySwitch.tsx`                                                                                                                                                         | site: `components/layout/community-link`, `switch`                                                                      |                 |
| 7   | API: `posts.ts`; site: `editor/PostEditor.tsx`, `editor/PostFields.tsx`, `editor/PreviewPanel.tsx`                                                                                                                  | API: `lifecycle`, `check`; site: `editor/use-post-editor`                                                               | Yes             |
| 8   | API: `middleware/rich-text.ts`, `chat-text.ts`; site: `components/ui/RichTextEditor.tsx`, `components/ui/RichTextPostTools.tsx`, `lib/rich-text-extensions.ts`, `lib/rich-text-paste.ts`                            | API: `text`, `smart-fill`; site: `lib/rich-text-extensions`, `lib/rich-text-paste`                                      | Yes             |
| 9   | API: `uploads.ts`, `file-checks.ts`; site: `editor/MediaField.tsx`, `editor/use-uploads.ts`, `components/ui/FileUpload.tsx`                                                                                         | API: `uploads`, `file-checks`                                                                                           | Yes             |
| 10  | API: `check.ts`, `content.ts`; site: `editor/PostFields.tsx`                                                                                                                                                        | API: `check`, `content`                                                                                                 | Yes             |
| 11  | API: `live.ts`, `store.ts`; site: `PollBlock.tsx`, `editor/ExtrasFields.tsx`                                                                                                                                        | API: `live`, `lifecycle`; site: `post-actions`                                                                          | Yes             |
| 12  | API: `file-checks.ts`, `links.ts`; site: `media/MediaItem.tsx`, `media/EmbedPlayer.tsx`, `media/PostFiles.tsx`                                                                                                      | API: `file-checks`, `text`                                                                                              | Yes             |
| 13  | API: `link-preview.ts`, `share-kit.ts`; site: `editor/ExtrasFields.tsx`, `editor/OptionsField.tsx`, `ShareKit.tsx`                                                                                                  | API: `uploads`, `share`, `list`                                                                                         | Yes             |
| 14  | site: `media/MediaSlider.tsx`, `media/MediaViewer.tsx`                                                                                                                                                              | site: `post-actions`                                                                                                    | Yes             |
| 15  | API: `posts.ts`, `moves.ts`; site: `editor/ActionBar.tsx`                                                                                                                                                           | API: `lifecycle`; site: `editor/use-post-editor`                                                                        | Yes             |
| 16  | API: `posts.ts`; site: `editor/use-post-editor.ts`, `draft-backup.ts`                                                                                                                                               | API: `lifecycle`; site: `editor/use-post-editor`                                                                        | Yes             |
| 17  | API: `list.ts`; site: `app/super-admin/community/feed/page.tsx`, `lists/PostList.tsx`                                                                                                                               | API: `list`; site: `lists/lists`                                                                                        | Yes             |
| 18  | API: `bulk.ts`, `actions.ts`; site: `lists/use-post-actions.tsx`, `lists/SelectionBar.tsx`, `lists/ListDialogs.tsx`                                                                                                 | API: `lifecycle`; site: `lists/lists`                                                                                   | Yes             |
| 19  | API: `list.ts`, `feed.ts`; site: `lists/use-post-list.ts`, `feed/CommunityFeed.tsx`                                                                                                                                 | API: `feed`, `list`; site: `feed`                                                                                       | Yes             |
| 20  | API: `posts.ts`, `versions.ts`; site: `app/super-admin/community/posts/[id]/edit/page.tsx`, `details/History.tsx`                                                                                                   | API: `lifecycle`, `content`; site: `editor/use-post-editor`                                                             | Yes             |
| 21  | API: `actions.ts`, `upkeep.ts`; site: `app/super-admin/community/trash/page.tsx`, `lists/ListDialogs.tsx`                                                                                                           | API: `lifecycle`; site: `lists/lists`                                                                                   | Yes             |
| 22  | API: `actions.ts`; site: `lists/actions.ts`                                                                                                                                                                         | API: `lifecycle`; site: `lists/lists`                                                                                   | Yes             |
| 23  | API: `list.ts`, `actions.ts`; site: `app/super-admin/community/archive/page.tsx`, `lists/actions.ts`                                                                                                                | API: `lifecycle`, `list`; site: `lists/lists`                                                                           | Yes             |
| 24  | API: `list.ts`, `posts.ts`; site: `app/super-admin/community/drafts/page.tsx`, `lists/actions.ts`                                                                                                                   | API: `lifecycle`, `list`; site: `lists/lists`                                                                           | Yes             |
| 25  | API: `schedule.ts`, `spread.ts`, `jobs/community.queue.ts`; site: `ScheduleDialog.tsx`                                                                                                                              | API: `lifecycle`, `spread`                                                                                              | Yes             |
| 26  | API: `schedule.ts`; site: `app/super-admin/community/scheduled/page.tsx`, `schedule/ScheduleCalendar.tsx`, `lists/BulkTimesDialog.tsx`                                                                              | API: `spread`, `lifecycle`; site: `schedule/month`, `lists/lists`                                                       | Yes             |
| 27  | API: `settings.ts`, `settings-admin.ts`; site: `app/super-admin/community/settings/page.tsx`, `settings/SettingsPage.tsx`                                                                                           | API: `settings-admin`, `content`; site: `settings/settings`                                                             | Yes             |
| 28  | API: `publisher.ts`, `publishers.ts`; site: `editor/PublisherField.tsx`, `PublishersManager.tsx`, `settings/DefaultPublisher.tsx`                                                                                   | API: `text`, `settings-admin`, `lifecycle`                                                                              | Yes             |
| 29  | API: `publisher.ts`, `palette.ts`; site: `PublisherAvatar.tsx`, `palette.ts`                                                                                                                                        | API: `text`, `palette`                                                                                                  | Yes             |
| 30  | API: `live.ts`; site: `ReactionBar.tsx`, `RollingNumber.tsx`, `PostShareDialog.tsx`, `live.ts`, `app/globals.css`                                                                                                   | API: `live`; site: `post-actions`                                                                                       | Yes             |
| 31  | API: `counts.ts`, `list.ts`; site: `lists/Counts.tsx`, `details/PostDetails.tsx`                                                                                                                                    | API: `counts`, `list`                                                                                                   | Yes             |
| 32  | site: `components/layout/Sidebar.tsx`, `constants/routes.ts`, `app/super-admin/community/new/page.tsx`, `app/super-admin/community/bulk/page.tsx`                                                                   | None: read through                                                                                                      |                 |
| 33  | API: `services/permission.service.ts`; site: `constants/permissions.ts`                                                                                                                                             | API: `wiring`                                                                                                           |                 |
| 34  | API: `feed-filters.ts`; site: `feed/FeedFilters.tsx`, `feed/FeedToolbar.tsx`, `feed-state.ts`                                                                                                                       | API: `feed`; site: `feed`                                                                                               | Yes             |
| 35  | API: `fresh.ts`; site: `feed/use-new-posts.ts`, `feed/CommunityFeed.tsx`                                                                                                                                            | API: `feed`, `lifecycle`; site: `feed`                                                                                  |                 |
| 36  | API: `palette.ts`; site: `PostCard.tsx`, `ContactBlock.tsx`, `app/globals.css`                                                                                                                                      | API: `palette`                                                                                                          | Yes             |
| 37  | site: `feed/CommunityFeed.tsx`, `feed/FeedToolbar.tsx`, `post-page/PostPageView.tsx`                                                                                                                                | None: read through                                                                                                      | Yes             |
| 38  | site: `cards/FeedCards.tsx`, `cards/cards.tsx`, `cards/use-viewer.ts`                                                                                                                                               | API: `feed`; site: `cards`, `cards/cards`                                                                               | Yes             |
| 39  | site: `cards.ts`, `cards/FeedCards.tsx`, `cards/use-hidden-cards.ts`                                                                                                                                                | site: `cards`, `cards/cards`                                                                                            | Yes             |
| 40  | site: `cards/art.tsx`, `card-looks.ts`, `cards/CardFrame.tsx`                                                                                                                                                       | site: `cards`, `cards/cards`                                                                                            | Yes             |
| 41  | API: `content.ts`, `derive.ts`, `check.ts`, `hidden-company.ts`; site: `editor/RequirementForm.tsx`, `editor/RoleFields.tsx`, `RequirementParts.tsx`                                                                | API: `content`, `check`                                                                                                 | Yes             |
| 42  | API: `check.ts`; site: `editor/PostFields.tsx`, `editor/MediaField.tsx`                                                                                                                                             | API: `check`                                                                                                            | Yes             |
| 43  | API: `imports/read-document.ts`, `imports/read-file.ts`, `imports/run.ts`; site: `app/super-admin/community/bulk/[id]/page.tsx`, `bulk/AddStep.tsx`, `bulk/PostStep.tsx`                                            | API: `imports/reading`, `imports/making-posts`, `imports/batches`, `imports/read-file`; site: `bulk/bulk`, `text-parts` | Yes             |
| 44  | site: `feed/FeedBanner.tsx`, `feed/BannerScene.tsx`, `feed/FeedSearch.tsx`, `banner.ts`, `feed-numbers.ts`                                                                                                          | site: `cards`, `feed`                                                                                                   | Yes             |
| 45  | API: `routes/super-admin-community.routes.ts`, `insights.ts`, `reports.ts`; site: `insights/InsightsPage.tsx`, `reports/ReportsList.tsx`, `details/PostDetails.tsx`                                                 | API: `insights`, `reports`, `wiring`; site: `insights/insights`, `insights`                                             | Yes             |
| 46  | API: `store.ts`, `guard.ts`, `upkeep.ts`, `utils/savable.ts`                                                                                                                                                        | API: `lifecycle`, `live`, `uploads`, `utils/savable`                                                                    |                 |
| 47  | API: `prisma/migrations/20261130200000_community_feed/migration.sql`                                                                                                                                                | API: `wiring`                                                                                                           |                 |
| 48  | API: `listed.ts`; site: `app/sitemap.ts`, `lib/sitemap-shards.ts`, `app/robots.txt/route.ts`, `app/site-map/page.tsx`, `app/legal/page.tsx`                                                                         | API: `listed`; site: `lib/sitemap-files`, `listed-everywhere`                                                           |                 |
| 49  | site: `seo.ts`, `feeds.ts`, `app/community/[slug]/page.tsx`, `app/community-guidelines/page.tsx`                                                                                                                    | API: `share`; site: `seo`, `feeds`                                                                                      | Guidelines page |
| 50  | All 22 extras in section 12, in the files and tests above. Extra 13 is also in `remove-details.ts`, extra 14 in `insights.ts`, and extra 21 in `WalkInBox.tsx` and `FeedCards.tsx`.                                 |                                                                                                                         |                 |
| 51  | The whole plan. No files were deleted. Four functions were removed, all in earlier unshipped work, and nothing uses them. `rich-text-extensions.test.ts` checks that every other text editor gives the same output. |                                                                                                                         |                 |
| 52  | This plan. You locked the decisions and gave the go-ahead on 30 Nov 2026.                                                                                                                                           |                                                                                                                         |                 |
| 53  | All 12 phases (above). Section 14.2 lists what hasn't been checked yet.                                                                                                                                             |                                                                                                                         |                 |
| 54  | Section 3 and the appendix. Each part was compared with the code on 1 Dec 2026.                                                                                                                                     |                                                                                                                         |                 |

### 14.2 What has been checked, and what hasn't

**Checked:**

- **The one full check ran on 1 Dec 2026**, with your OK and without the database part. Everything passes:
  - The type checks and lint have no errors, for the API and the website. Lint covered every changed file.
  - All 4,585 API tests (in 294 files) and all 1,089 website tests (in 82 files) pass.
  - The list of audit log actions and the request size check are up to date, and every changed file is formatted.
- **What it found was fixed:**
  - 21 of the API's Community test files couldn't start, so CI would have failed. They load the code that cleans HTML, which needs a kind of module Jest can't load. Node now loads it for them, so they test the real one (`backend/jest.environment.js` and `src/__mocks__/isomorphic-dompurify.ts`). Seven of the website's couldn't start either, six because of Firebase and one because it has no browser window (`frontend/src/test/setup.tsx`).
  - If an attached file was named after a number or email, its name was still partly shown ("Ravi [contact hidden].jpg"). Now only "File" shows.
  - Two very quick taps on the question about the feed can no longer send two answers.
  - Outside the feed: approving more than about 250 career items at once would have been refused as too large. Company profiles and Community posts in Hindi can also be larger now (`config/body-limits.ts`).
  - There were 7 type errors and 5 lint errors. Fixing them didn't change how anything works.
  - Some tests, and the database stand-in they share, were wrong or out of date. The stand-in now returns only the columns the code asks for, as the real database does. Two failures looked like security problems but weren't: closed posts never give out contact details, and all 9 routes that take a post clean its formatting first.
- **Every public and staff page was drawn** with the site's own styles and made-up data, and nothing overflows. The feed, posts' pages, the Guidelines, "switched off" and "no longer available" pages, Create Post, Bulk Post's page for one post, the lists (Archive included), the calendar, details and Reports ran in a browser as the real components, from 280 to 1920 px wide (most staff pages from 360 to 1440 px), including a phone held sideways. The posts came from the API's own code. These runs also opened details, contacts, votes, filters, menus, windows and the photo viewer. Each drawing was checked for anything too wide, text that's hard to read, and words spilling out of buttons. The touch sizes of buttons were checked too. The banner, cards, the rest of Bulk Post, Insights and Settings were drawn as static pages.
- **What the drawings found was fixed:**
  - Emails partly in bold, or partly a link, were shown before the tap. They're hidden now, with a final check after hiding (`contact-text.ts`).
  - The Copy buttons wrapped onto lines of their own.
  - The staff table view made the whole page scroll sideways.
  - The Search button and the staff pages' status labels were hard to read.
  - Buttons were too small on touch tablets, on large touch screens, and on phones held sideways.
  - On Bulk Post's page for one post, "Save and fix the next one" was too long for its button on a phone.
  - Red text was hard to read, here and in the site's shared form fields. On 1 Dec 2026 you asked for this, the pale buttons and labels, the tiny remove buttons on tags, and the tables that moved the page sideways to be fixed across the whole site. They now are, with two exceptions you asked for after seeing them: buttons, labels and counts on orange or amber keep their white text, and the upgrade banners keep their old colours.
  - Some gaps were doubled, "1 days ago" was shown, pay said only "Not shared", and hashtags lost their capitals.
- **Reading the code again** to write the last tests also found:
  - A vote could disappear when counts asked for before it arrived late.
  - Changes kept in someone's browser could be lost, or could replace a colleague's work.
  - Link previews didn't follow the `/bot` page's rules.
  - Numbers and emails in fancy fonts, keycap emoji or circled digits, or with invisible characters, spaces or special dashes in them, were shown before the tap. So were links like `www.wa.me/91…`, `wa.me/message/…` and `wa.link/…`. They're all hidden now, and staff can find, remove and block them (`plain-text.ts`).
  - The same fonts could hide a fee or an ID request from the checks (D9), and let a publisher use our name. Search, hashtags, titles and plain fields now use ordinary letters too.
  - When a message named several people on one line, smart fill and Bulk Post gave all their numbers to the first one. "Hiring Telecallers in Indore, call…" made a contact called "Telecallers".
  - Searching for a hidden company's name could still find its post, because visitors' search included "About the company". It no longer does. Staff are also warned if the name can still be read elsewhere. If it's hidden after the post is published and it's in the address, the post gets a new address (`hidden-company.ts`).
- **On 1 Dec 2026 you asked whether everything was done as planned.** Sections 2, 5 to 9, 12 and 13 were compared with the code again. Scripts compared what can be matched exactly: routes, settings, every field of a post, permissions, where the pages are listed, the house rules, and the names in the SQL, along with the migration, against the database schema. The feed was also compared with other features in the lists they share, such as the audit log's, the dashboard's and the background jobs'. Almost all of the API's code was also read again, along with the main parts of the public and staff pages. Not read again: smart fill, most of the code that turns Bulk Post's files into posts, and smaller staff pages and form parts, such as the photo editor, Insights and Bulk Post's setup. Most of those have tests, and the pages were drawn earlier. These problems were found and fixed, and each of the main fixes has a new test:
  - **Contact details before the tap:** one typed in a label, a role's title, an industry, a place or a publisher's name was hidden on the post. But it could still be read in the filters' choices and Popular now (`withoutContact()`).
  - **Money and ID checks (D9):** they missed some texts, such as labels, skills, the venue and contacts' names. Changing the labels or publisher of a live post skipped them altogether. A super admin's reason for one fee could also cover another.
  - **Permissions:** someone who could write posts but not see others' could copy any live post, with its private notes. They also couldn't find their own drafts again. Exporting a list didn't need permission to see it.
  - **Switched-off features:** coloured backgrounds were only hidden, not refused. And once Settings switched off something a published post already had, that post couldn't be updated until it was removed. A poll with votes can't be removed, so its post couldn't be updated at all.
  - **Polls on closed posts:** votes sent straight to the API still counted, and results meant for the end never showed.
  - **After Show contact:** if the details were only in the post's text, the compact and grid views never showed them, and they could be behind "Show more" or "Show details".
  - **Counts:** if staff and visitors shared a post the same way, only one of the two was shown. A script could also push up a post's share count.
  - **Blocking and removing someone's details** missed a number typed in a contact's name, job title or best time to call. Removing them also left them in a super admin's reason, the note on a post that didn't go out, and reports that had already been handled.
  - **The audit log could keep a post's words or someone's details.** They could be in the reason something was refused (some checks quote the post), refused changes to labels or the publisher, refused link previews, the names in changes that were made, and reasons and notes staff typed. Nobody can change an entry later. Now it keeps only codes, counts and what happened, and numbers and emails typed in a reason are hidden.
  - **Staff views weren't recorded.** Since 6 November, every time staff open a page with people's details must be in the audit log. The feed's posts, schedule, reports and Bulk Post weren't. Typing an address in capital letters could also avoid this record on any staff page. Both are fixed. Post pages now have the **Audit history** link that job and ticket pages have.
  - **The alert for large exports** never counted more than one post in the feed's exports, because their entry used a different name for the number.
  - **Visitor analytics** put the feed under "Other pages", and treated every post as its own kind of page. They're now **Community feed** and **Community posts**.
  - **`ai.txt`**, which must match `robots.txt`, didn't list the feed.
  - **The dashboard's Needs Attention card** didn't include the feed. It now shows open reports and posts that didn't go out, as the sidebar does.
  - **Where contact details could still be read:** some columns of an export without contacts, the groups in Insights, and headlines in Reports, duplicate warnings and Bulk Post.
  - **Office files:** ones with an embedded object were accepted, which can hide a program behind an icon. So were ones with DDE links or data connections, which can start a program or load data without macros. A link to another place could also be disguised to get past the check, and a part could open to far more than its stated size.
  - Text with a `<` in it, such as a label or a staff note, could show as `&lt;`.
  - The checklist in section 11 hadn't been written.
  - **After these fixes:** the types pass for the API and the website, and lint passes on every changed file. All 826 of the feed's API tests (in 27 files) and all 272 of its website tests (in 23 files) pass. So do the tests for the audit log, visitor analytics and the sidebar's counts, and the ones that scan every route and audit entry. Nothing else was run again, and there was no database check.
- **Small scripts** tried the sample Bulk Post files, smart fill, hidden company names, hiding contact details (over 100 examples, including ordinary text that mustn't be hidden), and the pages' SEO details.
- **Approved:** you confirmed on 1 Dec 2026 that showing recruiters' contact details (D10), the new Privacy and Cookie Policy sections and the Terms are approved.

**Not checked yet:**

- The new database queries and migrations haven't run on a real database. You chose to skip that check on 1 Dec 2026, so they'll first run when the update is deployed. The page stays off to visitors until you switch it on.
- Only the live site can show the real header and footer, real uploads to storage, schedules and other background jobs, how quickly new posts appear, and how the pages behave in different browsers. Section 11's launch steps cover these, with the page still off to visitors.
- The pages haven't been used with a real screen reader.

## Appendix: your request, word for word

> ok now I want a new module/functionality/system: a public community page where posts will appear as super-admin and staff (admin with this permission or seprate admin role) posts through super-admin/admin panel. the story is hire adda's internal team/parent company receives requirments notifications throught whatsapp groups and channels and many other places becuase they are already in this recuitment business as well so what they want is a recuitment notification/post system so that they can post from panel and it then shows on a community feed page. there is no company or candidate login/registration is required since its a pubic feed where users can see the requirment posted and they can reach the employer/recuiter from given contact details in the post or given link. the community page tab can added to the public header's "services" mega menu. the requirment posting system in super admin side will have proper enterprise grade super top notch posting form like a enterprise grade social media platforms have (like facebook and twitter and all) like rich text editor system (which is already have sitewide with pasting handling system) with pasting handing system and media (photos and all) (with our enteprise grade media uploder system which is already used sitewide like in onboarding and everywhere) and more features in posting so text only and be posted and text+media can be posted and media only can be posted as well and more options like polls and more media type options and more posting systems like there is enterprise grade platforms like facebook and x and more. and multi media upload features as well like multiple images with media only and with text all options and they show in sliders like in facebook and instagram etc. and there will be post button clicking on it will publish that post. there will be post draf system as well. and there will be history/feed tab in which all the posted posts will show and there will be bulk action ssytem (as in all other pages) and pagination system (as it is other pages sitewide) and post edit system and and post delete system and post archive system (there will be delete and archive actions in bulk action too) and there will be archive tab in which arhived posts will show and there will all same featuers as in feed tab except archive action changed to unarchive and there will be a draft tab too where all drafted post will be with all featuess as other tabs have but with publish button and in bulk action publish action too. there will be posts scheduling system as well and a schedule tab where scheduled posts will show and there will all features and unschedule and change schedule time system as well. and there will be setting tab as well where this community feed settings will be. there will be publisher setting which will use Hire Adda by default and during posting if publisher sets to another then the default will override for that post (like if admin wants to use recruiter name as publisher in some post). publisher image will also show like if by default hire adda then hire adda logo will show and if any other publisher then publisher's first name's latter will show in avatar in gradient background. there will be usefull/not-usefull and share actions (with icon anamations) on posts as well and those stats will show to super-admin's community page's posts as well. I want telling about tabs (post, feed, archive, schedule, settings, draft etc.) I think they should have seprate-2 pages so there will be new tabs group in super-admin sidebar. there will be a new role for admin for this sysytem as well. the community feed page will have pagination (as it is in all pages sidewide) and there will be filtering and sorting and view-by etc. features as well as in sitewide and new post will show there as soon as it posted (newer in top by default) and the community feed page will be super top notch and there shouldn't be any color contrast and spacing and positioning issues and it shoud have respsonsive layout across all devices and all width and all orientations. the community feed page will also right rail like public job listing page where login/register and candidate pro cta etc. will show like there shows in public job listing page and in between posts too like there shows on public job listing page's job cards like a few cards after and add more curated and top notch candidate cta (with svg illustations and gradients like all other places) as well for right rail in beetween posts for community feed page. in post publish form page there should be a proper custom form as well (seprate from rich text form) where its like a fixed template for requirment post like company name and salary range and vacancies and job responsiblities and recuiter contact info and role and location and industry and all fields where staff will fill all these and optionally add media then post it. there will be bulk post system as with docs,pdf,csv,xlxs,txt,md etc. support. and community feed page will have top notch banner section as well (with custom svg illustations and gradeints and all) and overall that page should be super top notch and enterprise grade with all features and functionalities. and staff side system will also be super top notch and enterprise grade with all features and functionalities. I want this community feed system to be super top notch and enteprise grade and robust with all features and functionlities and without any gap/loophole/problems. and implemention should be top notch and perfectly end-to-end across full-stack. this is a seprate system and have nothing to do with compnies/candidates registered on hire adda I mean it is a public feed page and anyone can visit it and anyone can contact the requiter in the post if it is there and there is no need to be registere on the hire adda to view/contact there and there is no connaction of recuiter/companies of the feed posts to the hire adda registered employers I mean they could be there in hire adda and they couldn't be its just that hire adda get these notifications internally and they post it. add the community feed page to sitemap (both the human and xml) and robots and and everywhere and add seo system as in other pages like json-ld and meta and everything like in all public pages for consistancy. If I have missed anything in request you can add those. without implementing do it properly end to end across full-stack without breaking or removing anything and without any gap/loophole/problems. so now firstly make a proper phased plan then I will review it and if there will be any decisions to made I will answer those and then I will tell you to start the implementation and then you start implementing everything without leaving anything behind weather it is complex or major or minor. mention everything from this prompt to the plan so nothing is forgot or lost and no request item and rule is left behind. so noting should be left behind from my this prompt/request.

## Sources

Outside facts checked on 30 Nov 2026. Prices can change.

- [Cloudflare R2 pricing](https://developers.cloudflare.com/r2/pricing/) (D3)
- [Cloudinary plans and billing](https://cloudinary.com/documentation/billing_and_plans) (D3)
- [Google Document AI pricing](https://cloud.google.com/document-ai/pricing) (D4)
- [`unpdf` on GitHub](https://github.com/unjs/unpdf), with its licence and size from the npm registry (D4)
- [Articles on the DPDP Act's public data exemption](https://www.india-briefing.com/news/india-dpdp-act-publicly-available-personal-data-46899.html/) and [its limits](https://lawschoolpolicyreview.com/2026/01/13/publicly-available-data-under-the-dpdp-act-the-limits-of-exemptions-in-ai-driven-processing/) (D10)
- [Google's rules on forum and social post markup](https://developers.google.com/search/docs/appearance/structured-data/discussion-forum) (section 9)
- [Meta developer forum thread on WhatsApp Channels](https://developers.secure.facebook.com/community/threads/839137344932813), which is a forum post, not official documentation (section 12)
