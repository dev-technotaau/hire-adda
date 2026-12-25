import PublicLayout from '@/components/layout/PublicLayout';
import Breadcrumbs from '@/components/common/Breadcrumbs';
import JsonLd from '@/components/seo/JsonLd';
import { generateMetadata as buildMetadata } from '@/components/common/SEO';
import { breadcrumbSchema, graph, webPageSchema } from '@/lib/json-ld';
import type { Metadata } from 'next';

export const metadata: Metadata = buildMetadata({
  title: 'Privacy Policy',
  description:
    'Read the Hire Adda privacy policy. Learn how we collect, use, and protect your personal information.',
  url: '/privacy',
});

const privacyJsonLd = graph(
  webPageSchema({
    url: '/privacy',
    name: 'Privacy Policy',
    description:
      'How Hire Adda collects, uses, stores, and protects personal information, and your rights as a data subject.',
    dateModified: '2026-12-01',
    speakableCssSelectors: ['h1'],
  }),
  breadcrumbSchema([
    { name: 'Home', url: '/' },
    { name: 'Privacy Policy', url: '/privacy' },
  ]),
);

const sections = [
  {
    title: 'Information We Collect',
    content:
      'We collect information you provide directly to us when you create an account, complete your profile, apply for jobs, post job listings, or contact our support team. This includes your name, email address, phone number, postal address, resume, work experience, educational background, skills, salary expectations, and any other information you choose to provide. We also automatically collect certain technical information when you use our platform, including your IP address, browser type, operating system, device identifiers, pages visited, time spent on pages, and referring URLs. If you use our mobile-optimized website, we may collect information about your device model and operating system version.',
  },
  {
    title: 'How We Use Your Information',
    content:
      'We use the information we collect to provide, maintain, and improve our services, including matching candidates with job opportunities, facilitating the application process, and enabling employers to find suitable candidates. Your information helps us personalize your experience, recommend relevant jobs or candidates, send notifications about application status updates, and communicate important platform changes. We also use aggregated and anonymized data for analytics, research, and to understand usage trends. We may use your email address or phone number to send service-related communications, promotional offers, and marketing materials, which you can opt out of at any time through your notification preferences.',
  },
  {
    title: 'Information Sharing',
    content:
      'When you apply for a job, your profile information and resume are shared with the employer who posted the listing. Employers who post jobs may have their company information visible to all platform users. We do not sell your personal information to third parties. We may share your information with trusted service providers who assist us in operating our platform, such as cloud hosting providers, email delivery services, payment processors, and analytics tools. These providers are bound by contractual obligations to keep your information confidential and use it only for the purposes we specify. If you allow marketing cookies, we also tell our advertising partners (such as Google, Meta, LinkedIn and Microsoft) when you sign up, apply for a job, post a job, contact us or buy a plan, so that they can measure our advertising; we may include a one-way hashed (SHA-256) form of your email address and phone number, which they use only to match the event to their own users. You can withdraw this consent at any time from the cookie settings; our Cookie Policy explains how this works. We may also disclose your information if required by law, in response to legal process, or to protect the rights, property, or safety of Hire Adda, our users, or the public.',
  },
  {
    title: 'Data Security',
    content:
      'We implement industry-standard security measures to protect your personal information from unauthorized access, alteration, disclosure, or destruction. These measures include encryption of data in transit using TLS/SSL, encryption of sensitive data at rest, regular security audits and vulnerability assessments, access controls and authentication mechanisms, and secure data backup procedures. While we strive to protect your personal information, no method of transmission over the Internet or electronic storage is completely secure. We cannot guarantee absolute security, but we continuously monitor and update our security practices to address emerging threats.',
  },
  {
    title: 'Cookies',
    content:
      'Hire Adda uses cookies and similar tracking technologies to enhance your browsing experience, analyze platform usage, and deliver personalized content. Essential cookies are required for the platform to function properly, including session management, authentication, and security features. Analytics cookies help us understand how users interact with our platform, which pages are most popular, and where users encounter issues. Preference cookies remember your settings and choices, such as language preference and notification settings. Analytics and marketing cookies are used only if you allow them in our cookie banner, and not choosing counts as declining; you can change your choice at any time from Manage Cookies at the bottom of every page, or through your browser settings. We also count visits without cookies and without identifying you. Our Cookie Policy describes each kind of cookie, the services we use and how we count visits without cookies. Please note that disabling certain cookies may affect the functionality of our platform.',
  },
  {
    title: 'Community Feed',
    content:
      'Our Community Feed is a public page where our team shares hiring requirements and other posts. You can use it without an account, and nothing you do there is saved against an account, even if you are signed in. Posts can include the name and contact details of a recruiter or employer. Before publishing contact details, our team confirms that the person has made them public or has agreed to us showing them. If your details are in a post, you can ask us to remove them by choosing "Ask to remove my details" in the menu on the post. When you react to a post, vote in a poll or report a post, we save what you chose with two codes: a scrambled version of a random code from your browser, which is different for every post, and a code made from your internet address, which changes every month. We use them to count each choice once and to prevent misuse. We do not save your internet address itself with them, and we delete the codes made from it after 90 days. We also count how often each post is viewed, shared and used to contact a recruiter, without recording who did so. If you report a post, we keep what you tell us. If you give us your email address, we use it only to deal with your report, and delete it 180 days after the report has been handled. When we remove details from a post, we may keep a scrambled version of a phone number or email address, with a short hint, only to stop it from being posted again. When our team prepares several posts at once, we do not keep the files they use, and we clear what was read from them after 30 days.',
  },
  {
    title: 'Your Rights',
    content:
      'You have the right to access, update, or delete your personal information at any time through your account settings. You can download a copy of your personal data from your account settings (Privacy, Download My Data), or ask our support team for one. You have the right to withdraw consent for data processing where consent is the legal basis for processing. You may object to the processing of your personal information for direct marketing purposes. You have the right to data portability, allowing you to receive your data in a structured, commonly used format. If you are located in the European Economic Area, you have additional rights under the GDPR, including the right to lodge a complaint with a supervisory authority. Indian residents have rights under the Digital Personal Data Protection Act, 2023, which we fully comply with.',
  },
  {
    title: 'Data Retention',
    content:
      'We retain your personal information for as long as your account is active or as needed to provide you with our services. If you ask us to delete your account, which you can do in your account settings, we will delete or anonymize your personal data within 30 days, except where we are required to retain certain information for legal, regulatory, or legitimate business purposes: invoices and payment records are kept as tax law requires, and a sealed copy of your registration details is kept for 180 days as the IT Rules, 2021 require. Until your account is deleted you can sign in and choose to keep it. Job application records are retained for up to 2 years after the associated job posting is closed, unless you request earlier deletion. Anonymized and aggregated data that cannot be used to identify you may be retained indefinitely for analytics and research purposes. The Community Feed section above says how long we keep the information it uses. We periodically review our data retention practices to ensure we are not holding data longer than necessary.',
  },
  {
    title: "Children's Privacy",
    content:
      'Hire Adda is not intended for use by individuals under the age of 18. We do not knowingly collect personal information from children under 18 years of age. If we discover that we have inadvertently collected information from a child under 18, we will take immediate steps to delete that information from our servers. If you are a parent or guardian and believe your child has provided us with personal information, please contact us immediately at privacy@hireadda.in so we can take appropriate action.',
  },
  {
    title: 'Changes to This Policy',
    content:
      'We may update this Privacy Policy from time to time to reflect changes in our practices, technologies, legal requirements, or other factors. When we make material changes, we will notify you through a prominent notice on our platform, via email to the address associated with your account, or through other appropriate communication channels. We encourage you to review this Privacy Policy periodically to stay informed about how we protect your information. Your continued use of Hire Adda after the effective date of any changes constitutes your acceptance of the updated policy.',
  },
  {
    title: 'Contact Us',
    content:
      'If you have questions, concerns, or requests regarding this Privacy Policy or our data practices, please contact our Data Protection Officer at privacy@hireadda.in. You can also reach us by mail at Opportunity Makers Group, 16 FF, Blue Ridge-2, Peer Muchalla, Chandigarh, Punjab 140603. For general support inquiries, contact support@hireadda.in or call our toll-free number at +91 1762469136. We aim to respond to all privacy-related inquiries within 7 business days.',
  },
];

export default function PrivacyPage() {
  return (
    <PublicLayout>
      <JsonLd id="jsonld-privacy" data={privacyJsonLd} />
      {/* Hero Section */}
      <section className="from-primary-50 under-public-header relative overflow-hidden bg-gradient-to-br via-white to-[var(--accent-light)]">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
          <div className="mx-auto max-w-3xl text-center">
            <h1 className="text-4xl font-bold tracking-tight text-[var(--text)] sm:text-5xl">
              Privacy Policy
            </h1>
            <p className="mt-4 text-[var(--text-secondary)]">
              Last updated:{' '}
              <time dateTime="2026-12-23" className="font-medium">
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
              At Opportunity Makers Group (&quot;Hire Adda,&quot; &quot;we,&quot; &quot;us,&quot; or
              &quot;our&quot;), we are committed to protecting the privacy and security of your
              personal information. This Privacy Policy describes how we collect, use, share, and
              protect information when you use our website, mobile applications, and related
              services (collectively, the &quot;Platform&quot;). By using Hire Adda, you agree to
              the collection and use of information in accordance with this policy.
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
                This Privacy Policy is effective as of December 1, 2026. Opportunity Makers Group is
                a sole proprietorship registered under the laws of India with its registered office
                in Chandigarh.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Breadcrumbs — bottom placement, narrow rail matches the
          policy's max-w-4xl content column above. */}
      <div className="border-t border-[var(--border)] bg-white">
        <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
          <Breadcrumbs items={[{ name: 'Privacy Policy' }]} withSchema={false} />
        </div>
      </div>
    </PublicLayout>
  );
}
