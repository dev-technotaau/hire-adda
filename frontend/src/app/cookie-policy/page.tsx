import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';
import type { Metadata } from 'next';

export const metadata: Metadata = buildMetadata({
  title: 'Cookie Policy',
  description:
    'Learn how Hire Adda uses cookies and similar technologies to improve your experience on our job portal platform.',
  url: '/cookie-policy',
});

const cookieJsonLd = graph(
  webPageSchema({
    url: '/cookie-policy',
    name: 'Cookie Policy',
    description:
      'How Hire Adda uses cookies — essential, functional, analytical, and marketing categories — and how you can manage them.',
    dateModified: '2026-12-01',
    speakableCssSelectors: ['h1'],
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Cookie Policy', url: '/cookie-policy' },
  ]),
);

const sections = [
  {
    title: 'What Are Cookies',
    content:
      'Cookies are small text files that are placed on your device (computer, tablet, or mobile phone) when you visit a website. They are widely used to make websites work more efficiently, provide a better browsing experience, and supply information to website owners. Cookies can be "persistent" (remaining on your device until they expire or you delete them) or "session" cookies (deleted when you close your browser). First-party cookies are set by the website you are visiting, while third-party cookies are set by a domain other than the one you are visiting.',
  },
  {
    title: 'How We Use Cookies',
    content:
      'Hire Adda uses cookies and similar technologies for several purposes: to keep you signed in to your account, to remember your preferences and settings, to understand how you use our platform so we can improve it, to deliver relevant job recommendations, to measure the effectiveness of our communications, and to protect against fraudulent or unauthorized activity. We also use cookies to provide analytics that help us understand platform usage patterns and optimize performance.',
  },
  {
    title: 'Types of Cookies We Use',
    content:
      'We use the following categories of cookies: (a) Strictly Necessary Cookies — essential for you to navigate our platform and use its features, such as accessing secure areas and maintaining your session. These cannot be disabled. (b) Functional Cookies — remember your preferences (such as language, location, and display settings) to provide a personalized experience. (c) Analytics Cookies — help us understand how visitors interact with our platform using tools such as Google Analytics 4, Google Tag Manager, Microsoft Clarity, Contentsquare, PostHog and Adobe Analytics, and our own measurement of sign-ups, forms and other conversions. Some measurement uses no cookies at all; it is described under "Measurement Without Cookies" below. (d) Marketing Cookies — used to deliver advertisements relevant to you and measure the effectiveness of our advertising campaigns. These may be set by our advertising partners: Google Ads, Meta (Facebook and Instagram), LinkedIn, Microsoft Advertising, X, TikTok, Pinterest, Reddit, Quora and Snapchat.',
  },
  {
    title: 'Cookie Consent and Management',
    content:
      'When you first visit Hire Adda, a banner asks whether you allow analytics cookies and marketing cookies: you can accept all, reject all, or choose each kind. Optional cookies stay off until you choose, and not choosing counts as declining. We keep your choice for 12 months in the "ha_cookie_consent" cookie, together with the date of the version of this policy you chose under. When we change this policy materially, for example to add a new analytics or advertising service, we ask again anyone who had allowed something, and nothing optional runs until they answer; a refusal stays a refusal. You can change your choice at any time from Manage Cookies at the bottom of every page. When you withdraw a kind of cookie, we delete the cookies those services set on our website and reload the page so that they stop; cookies they set on their own websites can only be deleted through your browser. If your browser sends a Do Not Track or Global Privacy Control signal, we treat it as declining optional cookies and do not show the banner; you can still allow them from Manage Cookies, and the choice you save there is the one we follow. You can also control cookies through your browser settings. Most browsers allow you to block or delete cookies, but doing so may affect the functionality of our platform. Note that strictly necessary cookies cannot be disabled as they are required for the platform to function properly.',
  },
  {
    title: 'Third-Party Cookies',
    content:
      'Some cookies on our platform are set by third-party services that appear on our pages. We use services from Google (Analytics, Tag Manager, Ads, reCAPTCHA), Microsoft (Clarity and Advertising), Contentsquare, PostHog, Adobe, Cloudflare (security, performance and web analytics), Firebase (authentication and push notifications), the advertising platforms named above, and social media platforms (for login and sharing features). Analytics services load only if you allow analytics cookies, and advertising services only if you allow marketing cookies, except the measurement without cookies described below. These third parties may use cookies to collect information about your online activities across different websites. We do not control these third-party cookies. Please refer to the respective privacy policies of these third parties for more information about their cookie practices.',
  },
  {
    title: 'Measurement Without Cookies',
    content:
      'Two services count visits without cookies and without storing anything on your device, whether or not you allow cookies, unless your browser sends a Do Not Track or Global Privacy Control signal and you have not chosen otherwise. Cloudflare Web Analytics counts page views, the referring website, the type of device and browser, and how fast our pages load. If you have not allowed analytics cookies, PostHog counts the pages you visit and steps such as signing up or applying, using an identifier that its servers compute from a one-way hash of your IP address, your browser and our domain combined with a value that changes every day, so it cannot recognise you on another day or link your visits to you. Neither of them records your screen or receives your name, email address or phone number.',
  },
  {
    title: 'Local Storage and Similar Technologies',
    content:
      'In addition to cookies, we use similar technologies such as local storage, session storage, and IndexedDB to store data on your device. These technologies are used to save your authentication tokens, cache application data for faster loading, store your theme preferences, maintain your feature flag configurations and, if you allow analytics cookies, keep a random visitor identifier for our own measurement. Like cookies, you can clear this data through your browser settings, but doing so will require you to log in again and may reset your preferences.',
  },
  {
    title: 'Community Feed',
    content:
      'You do not need an account to use our Community Feed, and it adds no analytics or marketing cookies. The cookie "ha_community_look" remembers the layout and number of posts per page you chose. It lasts for one year and is sent only to the Community Feed pages. Your browser also keeps the following in local storage: (a) a random code, created only when you first react to a post, vote in a poll or report a post, so that you have one choice on each post and can change it; (b) which posts you have seen today, so that each is counted once; this list never leaves your browser and is replaced the next day; and (c) the codes of links you have shared, so that opening your own is not counted. The random code is sent to us with what you do on a post. We do not store it or link it to an account: we store only a scrambled version, which is different for every post. Until you close the tab, session storage remembers the cards you have hidden and whether you have closed the job alerts bar. You can clear all of this through your browser settings. If you do, we will no longer recognise the choices you made earlier.',
  },
  {
    title: 'How We Measure Sign-ups and Other Conversions',
    content:
      'To understand which pages, campaigns and advertisements bring people who sign up, apply, post jobs, contact us or buy a plan, and where people give up along the way, we keep our own record of these steps. If you allow analytics or marketing cookies, our first-party cookie "ha_trk" keeps, for up to 30 minutes of inactivity, a random session identifier and where your visit came from (the campaign tags in the link you followed, the referring website, the type of advertising click, and the landing page), never your name, email address, phone number or what you type into forms. If you do not choose, or you decline, or your browser sends Do Not Track or Global Privacy Control and you have not allowed cookies yourself, we only count these steps without anything that identifies you or your visit beyond the page you are on. If you allow marketing cookies, when you sign up, apply for a job, post a job, send us a form or buy a plan we tell the advertising platforms that showed you our advertisement, so that they can measure it; for this we may share, directly from our servers as well as from your browser, an identifier of the event and a one-way hashed (SHA-256) form of your email address and phone number, which those platforms use only to match the event to their own users. You can change your choice at any time from Manage Cookies in the footer.',
  },
  {
    title: 'Data Collected Through Cookies',
    content:
      'The information collected through cookies may include your IP address, browser type and version, operating system, referring URL, pages visited on our platform, time and date of your visit, time spent on each page, and other diagnostic data. This information is used in aggregate form to analyze trends, administer the platform, and gather demographic information. We do not use cookies to collect personally identifiable information unless you have consented to it. All data collected through cookies is handled in accordance with our Privacy Policy.',
  },
  {
    title: 'Updates to This Policy',
    content:
      'We may update this Cookie Policy from time to time to reflect changes in technology, legislation, or our data practices. When we make material changes, we will notify you by updating the "Last updated" date at the top of this page and, where appropriate, through a notification on our platform. We encourage you to review this policy periodically to stay informed about how we use cookies.',
  },
  {
    title: 'Contact Us',
    content:
      'If you have any questions about our use of cookies or this Cookie Policy, please contact us at privacy@hireadda.in. You may also write to our Data Protection Officer at Opportunity Makers Group, 16 FF, Blue Ridge-2, Peer Muchalla, Chandigarh, Punjab 140603. For general support, reach out to support@hireadda.in or call +91 1762469136.',
  },
];

export default function CookiePolicyPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-cookie-policy" data={cookieJsonLd} />
      {/* Hero Section */}
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-tight text-[var(--text)] sm:text-5xl">
              Cookie Policy
            </h1>
            <p className="mt-4 text-[var(--text-secondary)]">
              Last updated:{' '}
              <time dateTime="2026-12-01" className="font-medium">
                December 2026
              </time>
            </p>
            <p className="mt-2 text-sm text-[var(--text-muted)]">
              Authored by Hire Adda Legal · Reviewed by Privacy &amp; Compliance team
            </p>
          </div>
        </div>
      </section>

      {/* Content */}
      <section className="bg-white py-12 sm:py-16">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
          <div className="rounded-xl border border-[var(--border)] bg-white p-6 sm:p-10">
            <p className="leading-relaxed text-[var(--text-secondary)]">
              This Cookie Policy explains how Opportunity Makers Group (&quot;Hire Adda,&quot;
              &quot;we,&quot; &quot;us,&quot; or &quot;our&quot;) uses cookies and similar tracking
              technologies when you visit our platform. This policy should be read alongside our
              Privacy Policy, which provides further details on how we process your personal data.
            </p>

            <div className="mt-10 space-y-10">
              {sections.map((section, index) => (
                <div key={section.title}>
                  <h2 className="text-xl font-semibold text-[var(--text)]">
                    {index + 1}. {section.title}
                  </h2>
                  <p className="mt-3 leading-relaxed text-[var(--text-secondary)]">
                    {section.content}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-10 border-t border-[var(--border)] pt-6">
              <p className="text-sm text-[var(--text-muted)]">
                This Cookie Policy is effective as of February 1, 2026. Opportunity Makers Group is
                a sole proprietorship registered under the laws of India with its registered office
                in Chandigarh. Optional cookies are used only with your consent, which you can give
                or withdraw at any time from Manage Cookies at the bottom of every page.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Breadcrumbs — bottom placement, narrow rail. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Cookie Policy' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
