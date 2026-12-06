import type { CommunityPageSettings } from './types';

/**
 * The feed's common questions (docs/community-feed/PLAN.md 5.3). The page
 * shows exactly this list, and its FAQPage data is built from the same one.
 */

const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;

/** What happens to a post once it's closed: it stays, or it leaves the feed after a while */
function afterClosing(autoArchive: boolean | undefined, archiveDays: number): string {
  if (autoArchive === false) {
    return 'Closed posts stay on the site. To see them in the feed, choose Closed posts in the filters.';
  }
  return archiveDays === 0
    ? 'Closed posts leave the feed within a few hours.'
    : `Closed posts leave the feed ${days(archiveDays)} later.`;
}

export function communityFaqs(
  page: Pick<
    NonNullable<CommunityPageSettings['page']>,
    'openDays' | 'autoArchive' | 'archiveDays'
  >,
): Array<{ question: string; answer: string }> {
  const { openDays, autoArchive, archiveDays } = page;
  return [
    {
      question: 'What is the Community Feed?',
      answer:
        'It’s where the Hire Adda team posts hiring requirements, walk-ins and other hiring news. Many are passed on from recruiters and job groups, so check the details with the recruiter before you apply.',
    },
    {
      question: 'Do I need to sign up to contact a recruiter?',
      answer:
        'No. You can read every post and contact the recruiter without an account. You don’t need to log in.',
    },
    {
      question: 'How do I contact the recruiter or apply?',
      answer:
        'Open posts show the ways you can get in touch: a call, WhatsApp, email or an apply link. If a post says Show contact, tap it once to see the details. An apply link opens the recruiter’s own page, and walk-ins have directions and can be added to your calendar.',
    },
    {
      question: 'Are these the same as the jobs on Hire Adda?',
      answer:
        'No. They’re separate from our job search. You contact the recruiter yourself, with the details in the post, and nothing is sent from your Hire Adda profile.',
    },
    {
      question: 'How can I tell if a post is fake?',
      answer:
        'Never pay for a job, an interview, training or a uniform, and never share a one-time code (OTP), bank details or original documents. Be careful if someone rushes you or won’t say which company it is. If something looks wrong, open the post’s menu and choose Report this post.',
    },
    {
      question: 'How long does a requirement stay open?',
      answer: `${days(openDays)}, unless it has its own last date. Then it’s marked Closed, and its contact and apply buttons are removed. ${afterClosing(autoArchive, archiveDays)}`,
    },
    {
      question: 'How do I find posts near me?',
      answer:
        'Type your city in the search box, or choose it under Place in the filters. You can also filter by role, experience, pay, walk-in dates and more. Your choices stay in the page’s address, so you can save or share the link.',
    },
    {
      question: 'A post has my phone number or email. How do I get it removed?',
      answer:
        'Open the post’s menu and choose Ask to remove my details. Add your email address so we can reply. Our team checks each request before removing anything.',
    },
  ];
}
