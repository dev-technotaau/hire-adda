import type { FaqEntry } from './types';

/**
 * Canonical English FAQ corpus.
 *
 * IDs are stable strings — translation files (faqs.hi.ts, etc.) mirror
 * these IDs so a locale with missing entries falls back to English at
 * runtime via `getFaqsForLocale(locale)`.
 *
 * Order = display order on /help. Newer entries go at the end of their
 * category to preserve URL-fragment stability (`/help#faq-<id>`).
 */
export const FAQS_EN: FaqEntry[] = [
  // ===========================================================
  // General
  // ===========================================================
  {
    id: 'create-account',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home', 'login', 'register', 'login-candidate', 'register-candidate'],
    keywords: ['signup', 'sign up', 'register', 'new account', 'join'],
    question: 'How do I create an account on Hire Adda?',
    answer:
      'Creating an account is simple and free. Click the "Get Started" or "Sign Up" button on the homepage. You can register using your email address and password, or sign up quickly using your Google or LinkedIn account. Once registered, you will be guided through completing your profile with your skills, experience, and job preferences.',
  },
  {
    id: 'forgot-password',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['login', 'login-candidate', 'login-employer'],
    keywords: [
      'reset password',
      'forgot password',
      'lost password',
      'password reset email',
      'reset password mobile',
    ],
    question: 'How do I reset my password?',
    answer:
      'If you have forgotten your password, click "Forgot Password" on the login page. Enter the email address associated with your account, or your verified mobile number, and we will send you a 6-digit reset code: by email, or by text to your mobile. Enter the code with your new password. A code sent by email is valid for 1 hour, and one sent by text for 10 minutes. If you do not receive it, check your spam folder or contact our support team for assistance.',
  },
  {
    id: 'delete-account',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['dashboard-candidate', 'dashboard-employer'],
    keywords: ['close account', 'remove account', 'delete profile', 'erase data'],
    question: 'How do I delete my account?',
    answer:
      'Go to Settings → Account, scroll to "Danger Zone" and click "Delete Account", then confirm it is you with your password or a code. You are signed out, employers can no longer find you, and nothing more is charged. Your account is deleted for good within 30 days: we show you the exact date and email it to you. Until then you can sign in and choose "Keep my account". We keep only what the law asks, such as invoices and payment records.',
  },
  {
    id: 'contact-support',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home', 'login', 'register', 'pricing', 'pricing-employer', 'pricing-candidate'],
    keywords: ['help', 'reach support', 'phone number', 'email support', 'helpline'],
    question: 'How do I contact customer support?',
    answer:
      'You can reach our support team through multiple channels. Email us at support@hireadda.in, call our toll-free number at +91 1762469136 (Mon-Fri, 9 AM - 6 PM IST), or visit our Contact page to send a message directly. We also offer in-app chat support for logged-in users. Our team typically responds within 24 hours.',
  },
  {
    id: 'mobile-app',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home', 'login', 'register'],
    keywords: ['android app', 'ios app', 'iphone app', 'play store', 'app store'],
    question: 'Is there a Hire Adda mobile app available?',
    answer:
      'We are currently developing native mobile apps for both Android and iOS, expected to launch in Q3 2026. In the meantime, our website is fully responsive and works seamlessly on mobile browsers. You can add Hire Adda to your home screen for an app-like experience. We also support push notifications through your browser to keep you updated on new matches and application status.',
  },
  {
    id: 'languages-supported',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home'],
    keywords: ['hindi', 'tamil', 'telugu', 'bengali', 'marathi', 'regional', 'language'],
    question: 'Which languages does Hire Adda support?',
    answer:
      'Hire Adda is currently available in English with full UI translations rolling out for Hindi, Tamil, Telugu, Bengali, and Marathi through 2026. Job descriptions, applications, and search work in any language — our matching engine understands queries across all major Indian languages. Use the language picker in the help center to read FAQs in your preferred language.',
  },
  {
    id: 'who-is-it-for',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home', 'pricing'],
    keywords: ['who can use', 'eligibility', 'students', 'experienced', 'audiences'],
    question: 'Who is Hire Adda built for?',
    answer:
      'Hire Adda serves three audiences end-to-end: job-seeking candidates (freshers to senior leaders, across every industry), employers and recruitment teams (from startups posting their first role to enterprises managing hundreds of openings), and recruitment-vendor agencies that source candidates on behalf of clients (vendors run on an employer account via the Vendor Connect add-on). Each audience has a dedicated dashboard, plan family, and support flow.',
  },
  {
    id: 'about-hire-adda',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home'],
    keywords: ['about', 'company', 'mission', 'history', 'india'],
    question: 'What is Hire Adda?',
    answer:
      'Hire Adda is an India-first hiring platform that brings job seekers, employers, and recruitment vendors together on one stack. We combine traditional job-posting with a searchable CV database, a match score on every job and applicant, assisted hiring (where our team sources CVs for you), and a vendor marketplace — all priced in INR, GST-compliant, and built for the Indian hiring market.',
  },
  {
    id: 'regions-served',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home'],
    keywords: ['cities', 'pan india', 'metro', 'tier 2', 'tier 3', 'remote'],
    question: 'Which regions and cities does Hire Adda serve?',
    answer:
      'Hire Adda is pan-India — jobs and candidates are listed across every state and union territory. We have particularly strong coverage in metros (Bengaluru, Mumbai, Delhi-NCR, Hyderabad, Pune, Chennai, Kolkata, Ahmedabad), with rapidly growing volumes in tier-2 and tier-3 cities. Remote and hybrid jobs work across borders, and our matching engine supports queries in English plus 5 regional languages.',
  },
  {
    id: 'safety-trust',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home', 'login', 'register'],
    keywords: ['fake job', 'scam', 'genuine', 'verified', 'trust', 'safety'],
    question: 'How do you ensure jobs and candidates are genuine?',
    answer:
      'Every employer goes through company verification (GST + PAN + domain email proof) before they can access candidate contact details or post premium jobs. Job posts pass content moderation that flags scammy patterns ("pay to apply", "MLM", impossible salaries). Candidate profiles get email + mobile OTP verification, and we offer optional employer / education / experience verification badges. Suspicious activity is reviewed by our Trust & Safety team within 24 hours of being reported.',
  },
  {
    id: 'report-fraudulent',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home', 'dashboard-candidate', 'dashboard-employer'],
    keywords: ['report', 'fraud', 'fake', 'scam', 'suspicious', 'flag', 'misleading'],
    question: 'How do I report a suspicious or fraudulent job posting?',
    answer:
      'If you encounter a job listing that appears fraudulent, misleading, or suspicious, click the "Report" button on the job detail page. Select the reason for reporting and provide any additional details. Our moderation team reviews all reports within 24-48 hours. You can also email reports directly to safety@hireadda.in for urgent concerns. Verified scams result in immediate takedown and account suspension for the employer.',
  },
  {
    id: 'platform-stats',
    category: 'general',
    audiences: ['all'],
    pageContexts: ['home', 'pricing'],
    keywords: ['how many users', 'companies', 'jobs', 'candidates', 'numbers', 'stats'],
    question: 'How many jobs and companies are on Hire Adda?',
    answer:
      'Live numbers update on the homepage and /about page. As of Q2 2026: 50,000+ candidates, 5,000+ verified employers, 12,000+ open roles across 200+ cities, and 800+ recruitment vendors in the directory. Weekly application volume is in the high hundreds of thousands. We share aggregate platform analytics quarterly through our blog.',
  },

  // ===========================================================
  // Account & Security
  // ===========================================================
  {
    id: 'two-factor-auth',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['login', 'dashboard-candidate', 'dashboard-employer'],
    keywords: ['2fa', 'mfa', 'authenticator', 'totp', 'security key', 'passkey'],
    question: 'How do I enable two-factor authentication (2FA)?',
    answer:
      'Open Settings → Security → Two-Factor Authentication. Scan the QR code with any authenticator app (Google Authenticator, Authy, 1Password, Microsoft Authenticator) and enter the 6-digit code to enable. We will also generate one-time backup codes — store them somewhere safe in case you lose your device. You can additionally register a passkey (Face ID, Touch ID, Windows Hello, or hardware security key) for password-less sign-in.',
  },
  {
    id: 'trust-device',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['login'],
    keywords: ['trust device', 'remember device', '30 days', 'mfa skip'],
    question: 'What does "Trust this device for 30 days" do?',
    answer:
      'When you check this option after a successful 2FA verification, we set a secure cookie on the current browser. Subsequent sign-ins from the same browser within 30 days skip the 2FA prompt. The trust cookie is bound to that browser only — signing in from a different device, incognito window, or a fresh browser will still require 2FA. Revoke trusted devices anytime from Settings → Security.',
  },
  {
    id: 'sessions-revoke',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['dashboard-candidate', 'dashboard-employer'],
    keywords: ['active sessions', 'logout everywhere', 'revoke', 'sign out all'],
    question: 'How do I see and revoke active sessions?',
    answer:
      'Settings → Security → Active Sessions lists every device and browser currently signed into your account, with the IP, location (city-level), and last-active timestamp. Click "Revoke" next to any session to sign that device out immediately, or "Revoke all other sessions" to keep only the current browser signed in. Lost-phone scenarios are handled here.',
  },
  {
    id: 'lost-mfa-device',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['login'],
    keywords: ['lost authenticator', 'lost phone', 'cannot 2fa', 'recovery code'],
    question: 'I lost my authenticator device — how do I recover my account?',
    answer:
      'On the 2FA prompt, click "Can\'t access authenticator?" → enter your password → "Send Recovery Code". We will email a 6-digit code to your account email. Entering it disables 2FA on your account so you can sign in. Re-enable 2FA immediately afterwards. For your security, this isn\'t available for 24 hours after a password reset. You can also use one of the backup codes saved when you first enabled 2FA — each backup code works once and only once.',
  },
  {
    id: 'data-privacy',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['register', 'pricing'],
    keywords: ['privacy', 'data', 'gdpr', 'dpdp', 'personal information'],
    question: 'How does Hire Adda protect my personal data?',
    answer:
      "We are compliant with India's Digital Personal Data Protection (DPDP) Act and follow OWASP Top 10 best practices. Data is encrypted in transit (TLS 1.3) and at rest. Sensitive fields (mobile numbers, salaries, contact details) are never returned in public APIs and require specific entitlements (e.g. CV unlock) for employers to view. You can export or delete your data anytime from Settings — full details in our Privacy Policy.",
  },
  {
    id: 'email-change',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['dashboard-candidate', 'dashboard-employer'],
    keywords: ['change email', 'update email', 'new email', 'switch email'],
    question: 'How do I change my email address?',
    answer:
      'Open Settings → Account → Email → "Change". Enter the new email and your current password. We send a verification link to the new email — clicking it switches your account email and sends a confirmation to the OLD email so you know about the change. The old email continues working for 7 days as a recovery channel. If you lose access to the old email, contact support@hireadda.in with proof of identity.',
  },
  {
    id: 'password-strength',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['register', 'login'],
    keywords: ['password rules', 'strong password', 'requirements', 'minimum length'],
    question: 'What are the password requirements?',
    answer:
      'Passwords must be 8+ characters with at least one uppercase letter, one lowercase letter, one number, and one special character. We block the 10,000 most-common breached passwords (matched against HaveIBeenPwned\'s public list). The strength meter on the registration form shows entropy in real time — aim for "Strong" or "Very Strong". For maximum security, enable 2FA after sign-up and consider registering a passkey for password-less login.',
  },
  {
    id: 'multiple-accounts',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['register', 'dashboard-candidate', 'dashboard-employer'],
    keywords: ['two accounts', 'multiple accounts', 'employer and candidate', 'switch role'],
    question: 'Can I have separate candidate and employer accounts?',
    answer:
      'Yes — accounts are role-locked, so a single email can hold one role. To use both candidate and employer features, register a second account with a different email. Many small-business owners do this: their personal email for job applications + their company email for hiring. Team-member invites also work with multi-seat employer plans (CV Enterprise) so a recruiter can join your company without losing their personal candidate account.',
  },
  {
    id: 'export-data',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['dashboard-candidate', 'dashboard-employer'],
    keywords: ['export data', 'download my data', 'gdpr export', 'data portability'],
    question: 'How do I export my data?',
    answer:
      'Go to Settings → Privacy → "Download My Data" and click "Request My Data". We make a ZIP file with your profile, applications, messages, orders and activity: a PDF to read, the same as data (JSON), and your own files. It takes a few minutes, and we email you when it is ready. You download it from the same page, signed in, for 7 days; after that you can ask for a new copy. The DPDP Act gives you the right to see the personal data we keep about you.',
  },
  {
    id: 'account-suspended',
    category: 'account-security',
    audiences: ['all'],
    pageContexts: ['login'],
    keywords: ['suspended', 'banned', 'locked', 'appeal', 'deactivated'],
    question: 'My account was suspended — how do I appeal?',
    answer:
      'Suspensions usually happen for repeated content violations, fraudulent activity, or chargebacks. The login page will display the reason and a link to "Submit an appeal". Appeals are reviewed by a different moderator from the one who issued the suspension within 3-5 business days. If your account is wrongly suspended, you\'ll be reinstated and any consumed quota will be restored. Egregious violations (fake jobs, scam operations) are not eligible for appeal.',
  },
  {
    id: 'sign-in-mobile',
    category: 'account-security',
    audiences: ['candidate', 'employer'],
    pageContexts: ['login', 'login-candidate', 'login-employer'],
    keywords: ['mobile login', 'phone login', 'sign in with phone', 'login with mobile number'],
    question: 'Can I sign in with my mobile number?',
    answer:
      'Yes. On the sign-in page, enter your mobile number instead of your email, then your password. If the number isn’t verified yet, we send you a code by SMS as you sign in: enter it and the number is verified. Two-factor sign-in, if you have it on, works the same way. You can also reset a forgotten password with your verified mobile number.',
  },

  // ===========================================================
  // For Candidates
  // ===========================================================
  {
    id: 'candidate-apply-job',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: [
      'login-candidate',
      'register-candidate',
      'onboarding-candidate',
      'dashboard-candidate',
    ],
    keywords: ['apply', 'application', 'job submit', 'one click apply'],
    question: 'How do I apply for jobs on the platform?',
    answer:
      'Once you have created your profile, browse jobs using the search bar or explore curated listings on your dashboard. When you find a job you are interested in, click the "Apply" button on the job detail page. Your profile and resume will be shared with the employer. You can also enable "Quick Apply" to apply to multiple positions with a single click using your saved profile.',
  },
  {
    id: 'candidate-update-profile',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['onboarding-candidate', 'dashboard-candidate'],
    keywords: ['edit profile', 'update profile', 'change details'],
    question: 'How do I update my profile information?',
    answer:
      'Log in to your account and navigate to your profile page from the dashboard. You can edit your personal information, work experience, education, skills, and preferences at any time. Click "Edit Profile" to make changes, and remember to save once you are done. Keeping your profile updated helps our matching engine find better opportunities for you.',
  },
  {
    id: 'candidate-resume-upload',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['onboarding-candidate', 'dashboard-candidate'],
    keywords: ['upload resume', 'cv upload', 'pdf', 'docx', 'resume parser'],
    question: 'What resume formats can I upload?',
    answer:
      'Upload your CV as PDF or DOCX (10 MB max). Our Document AI parser extracts your work history, education, and skills automatically — review the suggested fields before saving. You can keep multiple resume versions on your profile and pick which one to attach to each application. Tip: a structured PDF with clear section headings parses most accurately.',
  },
  {
    id: 'candidate-premium-benefits',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['pricing-candidate', 'login-candidate', 'dashboard-candidate'],
    keywords: [
      'premium',
      'profile boost',
      'verified badge',
      'top visibility',
      'ai resume',
      'match coach',
      'instant alerts',
      'skill gaps',
    ],
    question: 'What does Candidate Premium (₹199) include?',
    answer:
      "Candidate Premium is ₹199 (one-time) for 30 days, or ₹499 for 3 months. It adds matching that understands you: a Match Coach on every job (each requirement checked against your profile, what holds your match down, the steps that would raise it with the score each reaches, whether to apply, and a ready application note), jobs one step from a good match, skill gaps for your target role, your priorities in every list, search by match and by the jobs you qualify for, and how your match compares among a job's applicants. You hear first: jobs that fit you 70% or more reach you instantly in the app, by push, email and WhatsApp (up to 3 a day, quiet hours respected). You're seen first: top visibility in recruiter searches, ahead of equal fits on employers' lists, a 7-day Profile Boost (21 days on the 3-month option) and the Verified Badge (once your ID is verified). You stand out with the Premium Resume Builder (all 15 templates and full design control) and 5 AI resume parses a month, and you can talk to the people hiring: the recruiter's contact once you're shortlisted, Call or WhatsApp HR on jobs that offer it, and priority WhatsApp support (chat at +91 80540 50551).",
  },
  {
    id: 'candidate-premium-three-months',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['pricing', 'pricing-candidate', 'login-candidate', 'dashboard-candidate'],
    keywords: [
      '3 months',
      'three months',
      '90 days',
      '₹499',
      'longer plan',
      'multi month',
      'quarterly',
      'save',
      'discount',
      'renew premium',
      'extend premium',
    ],
    question: 'Can I buy Candidate Premium for longer than a month?',
    answer:
      'Yes. Candidate Premium is ₹199 for 30 days, or ₹499 for 3 months (90 days), which is ₹98 less than buying it month by month. It is the same plan with the same benefits, and three times the credits: 21 days of Profile Boost instead of 7, and 15 AI resume parses (5 each month). You pay once and it never renews by itself. If you buy Premium again while it is still running, the new days are added after the ones you have left, so you never lose a day.',
  },
  {
    id: 'whatsapp-support-channel',
    category: 'general',
    audiences: ['all'],
    pageContexts: [
      'home',
      'pricing',
      'pricing-employer',
      'pricing-candidate',
      'dashboard-candidate',
      'dashboard-employer',
    ],
    keywords: [
      'whatsapp',
      'wa.me',
      'chat support',
      '8054050551',
      'priority whatsapp',
      'whatsapp number',
    ],
    question: 'How do I contact WhatsApp support?',
    answer:
      'Plans that include WhatsApp Support — Candidate Premium (₹199), Employer Standard (₹499), Employer Premium (₹999), CV Pro (₹3999), Assisted Hiring (priced per quote), and Vendor Connect (₹499 every 15 days) — get access to our dedicated WhatsApp support number: +91 80540 50551 (https://wa.me/918054050551). Available Mon-Sat, 9 AM – 9 PM IST. Premium / Priority tiers receive faster responses (typically within 30 minutes); standard tier replies within a few hours. The number is surfaced on your dashboard once you subscribe.',
  },
  {
    id: 'candidate-applications-track',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate'],
    keywords: ['track application', 'status', 'shortlisted', 'rejected', 'interview'],
    question: 'How do I track my applications?',
    answer:
      'Open Dashboard → Applications. Each row shows the role, company, current status (Applied / Reviewed / Shortlisted / Interview / Hired / Rejected), and the latest update timestamp. Click into any application for the full timeline including employer-side notes (when shared) and any screening-question answers you submitted. We send email + push notifications on every status change.',
  },
  {
    id: 'candidate-profile-visibility',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate', 'onboarding-candidate'],
    keywords: ['hide profile', 'private mode', 'searchable', 'visibility'],
    question: 'Can I hide my profile from my current employer?',
    answer:
      'Yes — Settings → Privacy → "Hide profile from selected employers" lets you block specific company accounts (and any user from that company\'s domain) from seeing your profile in CV-database searches. You can also toggle "Make profile private" entirely so it only appears in jobs you actively apply for. Your application history with that employer is unaffected.',
  },
  {
    id: 'candidate-job-alerts',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate'],
    keywords: ['email alerts', 'job notifications', 'matching jobs', 'subscribe'],
    question: 'How do job alerts work?',
    answer:
      'Save any search you run on the jobs page as a Job Alert — we will email you new matching roles daily, weekly, or instantly (you choose). Alerts respect your filters exactly: skills, location, experience, work mode, salary range. Manage and pause alerts anytime from Dashboard → Job Alerts. Alerts stop automatically if you do not click any in 30 days, to keep your inbox clean.',
  },
  {
    id: 'candidate-recommendations',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate'],
    keywords: ['recommended jobs', 'matched jobs', 'ai matching', 'cloud talent'],
    question: 'How are job recommendations generated?',
    answer:
      "Recommendations come from Hire Adda's match engine. It scores every open job against your profile from 0 to 100 on nine parts: role, skills, experience, location, field, pay, job type, work mode and education, and recommends the jobs that score 45 or more, best first. What you do counts too: jobs you've applied to or turned down are left out; jobs like the ones you save, apply to or search for, and jobs at companies you follow, move up; roles, companies and places you turn down move down. The list is made again at most every 10 minutes, and the Refresh button on the Recommendations page loads the latest one. With Candidate Premium you can also say what matters most to you, such as pay, remote work or a step up, and the order follows it.",
  },
  {
    id: 'candidate-interview-prep',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate'],
    keywords: [
      'interview',
      'interview prep',
      'interview questions',
      'hr round',
      'tell me about yourself',
      'interview tips',
      'preparation',
      'shortlisted',
      'recruiter contact',
    ],
    question: 'Does Hire Adda help with interview preparation?',
    answer:
      "Yes, if you're a fresher: Candidate Premium's Fresher toolkit includes Interview Prep. It has common questions for the HR round and your kind of role, why each one is asked and how to answer it, and a “tell me about yourself” draft made from your profile. You'll find it in your dashboard menu. Hire Adda doesn't schedule interviews: employers arrange interviews with you themselves. Whatever your experience, read the job page for what the employer asked for (skills, experience, the role's details, and the salary when they share it), and the company's page for its profile, office photos and the reviews people have written about working there. Under Applications you can see where each application stands, and once an employer shortlists you, the application shows the recruiter's contact so you can reach them directly.",
  },
  {
    id: 'candidate-resume-templates',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['pricing-candidate', 'dashboard-candidate'],
    keywords: ['resume template', 'cv template', 'paid template', 'design', 'format'],
    question: 'What resume templates does Candidate Premium include?',
    answer:
      "The Resume Builder has 15 templates: Classic and Slate are free, and Premium unlocks the other 13: Executive, Modern, Minimal, Tech, Horizon, Duo, Campus, Studio, Chronicle, Scholar, Metro, Vertex and Prestige. Every template lays out your existing profile automatically, so there's no retyping, and you see your own resume in a live preview. Free gives you 8 colours, 3 font pairings and control over spacing, page size, how much of a long profile prints (down to one page), page numbers, your photo, contact details and sections; Premium adds any colour, every font pairing, fine-tuned spacing, sidebar layouts, skill bars, hiding single entries, a title and summary for each resume, and up to 5 saved versions. You can try every Premium template and option in the preview first; downloading a PDF that uses them needs Premium.",
  },
  {
    id: 'candidate-saved-jobs',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate'],
    keywords: ['save job', 'bookmark', 'shortlist', 'saved jobs', 'wishlist'],
    question: 'How do saved jobs work?',
    answer:
      'Click the bookmark icon on any job to save it for later. Saved jobs appear under Dashboard → Saved Jobs. Saving is private — employers cannot see who saved their job. Saved jobs that get filled or expire are auto-archived but remain visible in your list with a "No longer accepting applications" note. There\'s no limit on how many jobs you can save.',
  },
  {
    id: 'candidate-apply-without-account',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['home', 'login-candidate'],
    keywords: ['apply without signup', 'guest apply', 'no account', 'one click'],
    question: 'Can I apply without creating an account?',
    answer:
      'No — applications require an account so we can deliver your application + resume reliably to the employer, support follow-ups, and let you track status. Account creation is free and takes ~60 seconds (email + password, or 1-click via Google / LinkedIn). For roles that interest you, registering also lets you save the job, set up alerts for similar roles, and apply with a single click in future.',
  },
  {
    id: 'candidate-mock-interview',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate'],
    keywords: ['mock interview', 'practice', 'rehearsal', 'ai interview'],
    question: 'Does Hire Adda offer mock interviews?',
    answer:
      "No, Hire Adda doesn't run mock interviews. If you're looking for your first job, Candidate Premium's Fresher toolkit includes interview prep: a \"tell me about yourself\" draft filled in from your profile, and the questions of the HR round and of your kind of role, each with why it's asked and how to answer it. Open it from Interview Prep in your dashboard.",
  },
  {
    id: 'candidate-salary-research',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate'],
    keywords: ['salary', 'pay', 'compensation', 'ctc', 'research'],
    question: 'Can I research salaries before applying?',
    answer:
      "Yes — every job listing shows the employer-disclosed salary range when set. For undisclosed roles, the listing still shows an estimated range derived from similar hires (role + location + experience) when we have ≥10 data points. Salary Insights on Dashboard → Salary Insights gives broader market data: median + range by role, city, and years of experience, plus comparison to your current/expected CTC if you've filled it on your profile.",
  },
  {
    id: 'candidate-fake-job-detection',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate', 'home'],
    keywords: ['fake jobs', 'scam protection', 'safe', 'verified employer'],
    question: 'How do you protect candidates from fake jobs?',
    answer:
      'Three layers: (1) every employer is verified before posting (GST + PAN + domain email); (2) job posts go through automated moderation that blocks scammy patterns ("pay to apply", "registration fee", "investment opportunity"); (3) the in-app Trust Score on each job (0-5 stars) factors in the employer\'s past hires + verifications + report rate. Avoid jobs scoring below 3 stars and report any role asking for upfront money — Hire Adda will never charge you to apply.',
  },
  {
    id: 'candidate-skill-test',
    category: 'candidates',
    audiences: ['candidate'],
    pageContexts: ['dashboard-candidate'],
    keywords: ['assessment', 'test', 'skill test', 'aptitude', 'screening'],
    question: 'Are there skill assessments on Hire Adda?',
    answer:
      'Yes — employers can attach skill assessments to jobs (multiple-choice, coding, video answers). You see the assessment requirement on the apply form and can take it then or later (within 48 hours of applying). Scores are visible to both you and the employer. We also support self-administered skill tests on your profile for top in-demand skills (JavaScript, Python, English communication, Excel) — passing adds a verified badge that improves recruiter visibility.',
  },

  // ===========================================================
  // For Employers
  // ===========================================================
  {
    id: 'employer-post-job',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: [
      'login-employer',
      'register-employer',
      'onboarding-employer',
      'dashboard-employer',
      'pricing-employer',
    ],
    keywords: ['post job', 'create listing', 'new job', 'job posting'],
    question: 'How do I post a job as an employer?',
    answer:
      'Register as an employer and complete your company profile with details like company name, description, industry, and location. Once verified, navigate to your employer dashboard and click "Post a Job." Fill in the job title, description, required skills, salary range, and other details. Your listing will go live after a brief moderation review to ensure quality.',
  },
  {
    id: 'employer-free-plan',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'register-employer', 'onboarding-employer'],
    keywords: ['free plan', 'free post', 'trial', 'no cost'],
    question: 'What does the Free Job Post plan (₹0) include?',
    answer:
      'The Free plan gives you 1 job post live for 7 days, with up to 50 applications, 1 location, basic candidate dashboard access and standard listing visibility. Every applicant shows their match with its top reasons and main gap, you can order applicants by best match, and the job coach tells you what limits your job most. It is granted automatically when you finish employer onboarding — no card required. Renewals are paid; upgrade to Standard (₹499) or Premium (₹999) anytime for longer validity, higher application caps, CV unlocks for the people who match your jobs, and the full applicant breakdown and job coach.',
  },
  {
    id: 'employer-cv-database',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'dashboard-employer'],
    keywords: ['cv database', 'search candidates', 'unlock contact', 'talent vault'],
    question: 'What is the CV Database (Talent Vault) and how does it work?',
    answer:
      'The CV Database is our searchable index of the candidate profiles employers may find. Filter by skills, location, experience, salary, last-active, education and more, and rank any search by how well each person fits one of your jobs, with a minimum-match filter and the top reasons on every result. Each plan grants a fixed number of "CV unlocks" — viewing a candidate\'s contact details (email + phone) consumes one unlock from your quota. CV Lite = 200 unlocks, CV Pro = 500, CV Enterprise = 1000+ (custom). CV Pro and Enterprise add advanced filters, the full breakdown on every profile, every-must-have and close-fit filters, your job\'s hiring priorities in the order, and saved-search alerts that count the strong fits.',
  },
  {
    id: 'employer-matching-plans',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'dashboard-employer', 'register-employer', 'login-employer'],
    keywords: [
      'applicant breakdown',
      'job coach',
      'close fits',
      'match alerts',
      'hiring priorities',
      'standard vs premium',
    ],
    question: 'What do the Standard and Premium job plans add to matching?',
    answer:
      "Every plan shows each applicant's match with its top reasons. Standard (₹499) adds the full applicant breakdown — every requirement met, close or missing, a verdict, and the one change to the job that would lift them most — the job coach (what limits your job and the changes that would reach more people, each scored), and hiring priorities that order your applicants and matches your way. Premium (₹999) adds close fits (people one change to the job from a good match), instant alerts for 80%+ matches, how your job compares with similar jobs (bands only, never names), and its jobs lead candidates' equally good matches. A job posted on Standard or Premium keeps these for its whole life.",
  },
  {
    id: 'employer-applications-cap',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'dashboard-employer'],
    keywords: ['applications limit', 'cap', '50 applications', 'unlimited'],
    question: 'What happens when my job hits its applications cap?',
    answer:
      'New applications are blocked with a "Job is full" message to candidates. You still see all received applications and can shortlist as normal. Free = 50 application cap, Standard = 250, Premium = unlimited. Upgrading mid-cycle removes the cap immediately for that listing. Cap is per-job (not account-wide) and resets if you re-post the role.',
  },
  {
    id: 'employer-team-multi-seat',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'dashboard-employer'],
    keywords: ['team', 'multiple users', 'recruiters', 'seats', 'enterprise'],
    question: 'Can multiple recruiters from my company share one account?',
    answer:
      "Yes — invite teammates from Dashboard → Team. CV Enterprise plans include multi-seat sharing: invitees become RECRUITER or ADMIN team members and consume from the company's shared CV-unlock + search-result quota pool. Lower-tier plans (Standard, Premium, CV Lite, CV Pro) are single-seat only. Owner can transfer ownership or revoke seats anytime.",
  },
  {
    id: 'employer-assisted-hiring',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'dashboard-employer'],
    keywords: ['assisted hiring', 'sourcing', 'fully managed', 'do it for me'],
    question: 'How does Assisted Hiring work, and what does it cost?',
    answer:
      'Assisted Hiring is priced to your requirement. Tell us the roles you are hiring for on the quote form (Pricing → Assisted Hiring → Get a quote): for each role, its vacancies, level and salary band, where and how the person works, and when you need people. A specialist sends you a custom offer, usually within 24 hours, with the price and the matched candidates promised for each role (how many depends on its level and vacancies: the quote form shows the usual number). Accept it and pay before the date on the offer, then brief each role and pick times for a call. We source and screen candidates from Hire Adda and beyond, and deliver them on Hire Adda in batches: view and download each CV, give feedback, export them all as a spreadsheet or the CVs as one ZIP, and ask once per role for more. No job post is needed. The service runs 5 days from payment by default, and your specialist can extend it. Track everything on Dashboard → Assisted Hiring.',
  },
  {
    id: 'employer-urgent-badge',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'dashboard-employer'],
    keywords: ['urgent hiring', 'urgent badge', 'priority', 'immediate'],
    question: 'How does the Urgent Hiring Badge work?',
    answer:
      "Available on the Premium ₹999 plan. When you mark a job as URGENT or IMMEDIATE during posting, it gets a red Urgent badge on listing cards + a +20 ranking boost in candidate searches + appears in the Urgent jobs widget on candidate dashboards. The badge is removed automatically when the job hits its first hire or after the job's validity ends.",
  },
  {
    id: 'employer-verification',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['onboarding-employer', 'dashboard-employer'],
    keywords: ['verify company', 'gst', 'pan', 'verified badge', 'kyc'],
    question: 'How do I get my company verified?',
    answer:
      'Settings → Verification → submit your GST certificate, PAN, and a company-domain email proof. Our team reviews within 1–2 business days. Verified companies get a green checkmark on every job listing, the company profile page, and recruiter outreach — candidates trust verified listings more, leading to ~40% higher application rates in our data.',
  },
  {
    id: 'employer-screening-questions',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer'],
    keywords: ['screening', 'questions', 'filter applicants', 'pre-qualify'],
    question: 'Can I add screening questions to my job?',
    answer:
      'Yes — when posting or editing a job, scroll to "Screening Questions" and add up to 10 custom questions (text, multiple choice, yes/no). Mark any as required (must answer to apply) or as a deal-breaker (a wrong answer auto-rejects). Candidates see your questions on the apply form; their answers appear on the application detail page so you can pre-qualify before reviewing the full CV.',
  },
  {
    id: 'employer-analytics',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer'],
    keywords: ['analytics', 'reports', 'hiring funnel', 'time to hire'],
    question: 'What analytics are available?',
    answer:
      'The Analytics page has seven tabs: an overview with what needs your team now, all your jobs side by side (visits, applications, shortlisted, hired), how fast applicants are answered and how far they get, your team in the CV database, your company page, your team and plans, and services. Pick any dates and compare them with the period before or a year earlier. Download one tab as CSV or all of them as Excel. It comes with every plan, and team members see the tabs their role allows.',
  },
  {
    id: 'employer-edit-job',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer'],
    keywords: ['edit job', 'update listing', 'modify job', 'change description'],
    question: 'How do I edit a job after posting?',
    answer:
      'Open Dashboard → My Jobs → click the job → "Edit". You can update the description, requirements, screening questions, and salary range anytime. Changes go live after a quick moderation re-check (usually under an hour). Critical fields (job title, type, work mode) cannot be edited after the first application is received — instead, close the role and post a new one to preserve application history clarity.',
  },
  {
    id: 'employer-close-job',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer'],
    keywords: ['close job', 'end posting', 'remove listing', 'fill position'],
    question: 'How do I close a job listing early?',
    answer:
      'Dashboard → My Jobs → click the job → "Close listing". Pick a reason (Filled / Cancelled / Reposting) — affects your hiring analytics. Closed jobs stop accepting new applications immediately and disappear from public search within 5 minutes (ES reindex). Existing applications remain accessible for review and outreach. Closing a job does NOT refund your remaining validity — that\'s why the cap is per-listing not per-day.',
  },
  {
    id: 'employer-bulk-cv-download',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'dashboard-employer'],
    keywords: [
      'bulk download',
      'download cvs',
      'export cvs',
      'export resumes',
      'enterprise feature',
    ],
    question: 'How does bulk CV download work?',
    // As the code does it (22 Nov 2026): employer.controller bulkExportResumes /
    // bulkExportCandidates and jobs/data-export.worker. An export uses no CV
    // unlocks; a resume ZIP needs each candidate's contact open already.
    answer:
      'Bulk download is part of CV Enterprise. In Find Candidates or your saved candidates, tick the people you want and use the bar that appears: "Export Resumes" sends up to 100 resumes as one ZIP, and "Export" sends up to 1,000 profiles as a spreadsheet (XLSX). Both are prepared in the background and emailed to you as a download link that works for 7 days. Exporting does not use CV unlocks. A resume carries contact details, though, so everyone in a resume export must already be unlocked, have applied to one of your open jobs, or have come to you through Assisted Hiring; "Unlock" on the same bar unlocks the rest, at 1 CV unlock each from your plan. In the spreadsheet, people you have not unlocked show "Locked" for email and phone. Candidates with no resume on file are left out of the ZIP, and the email says how many. Every export is logged for audit.',
  },
  {
    id: 'employer-application-export',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer'],
    keywords: ['export applications', 'download applications', 'csv export', 'excel'],
    question: 'Can I export my applications to Excel / CSV?',
    answer:
      'Yes — Dashboard → Applications → Filter to your scope (by job, status, date range) → "Export as CSV". The export contains candidate name, contact (only for unlocked candidates), application status, applied-on date, screening answers, and shortlist notes. PII is masked unless the contact has been unlocked. Exports are rate-limited to 5 per day to prevent quota abuse.',
  },
  {
    id: 'employer-team-roles',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer'],
    keywords: ['team roles', 'permissions', 'recruiter', 'admin', 'rbac'],
    question: 'What permissions do team roles have?',
    answer:
      "Three roles: OWNER (full access including billing + transferring ownership), ADMIN (manage jobs, applications, team invites, but cannot change billing or close the company account), RECRUITER (search CVs, shortlist applicants, post jobs to the company account, but cannot invite team members). All roles share the company's CV-unlock + search-result quota pool. Team & roles are managed from Dashboard → Team.",
  },
  {
    id: 'employer-vendor-find',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer'],
    keywords: ['find vendor', 'recruitment partner', 'staffing agency', 'outsource hiring'],
    question: 'How do I find a recruitment partner / vendor?',
    answer:
      'Visit /vendors (public directory) and filter by specialisation, location, industry, team size, and verification status. Click any vendor for their full profile + past placements. Use "Send hiring requirement" to share role details — the vendor sees it in their lead inbox and contacts you within 24 hours typically. Sharing a requirement is free; you only pay if you sign a contract directly with the vendor (no platform fee).',
  },
  {
    id: 'employer-vendor-marketplace',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer'],
    keywords: [
      'recruitment agencies',
      'vendors contact me',
      'vendor marketplace',
      'opt out',
      'stop vendors',
    ],
    question: 'Can recruitment agencies contact my company?',
    answer:
      'Yes, unless you turn it off. Recruitment agencies on Vendor Connect can find your company in their employer marketplace, which shows your company name, logo, industry, location, size, website, a short about and your open jobs. Your contact person, email and phone stay hidden until an agency spends an employer connect on your company, and only agencies with a verified company and a vendor profile can. You\'re notified each time one does, with a link to the agency\'s profile. To leave the marketplace, open Company Profile → Contact and turn off "Let recruitment vendors find and contact your company".',
  },
  {
    id: 'employer-multi-location',
    category: 'employers',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'dashboard-employer'],
    keywords: ['multiple locations', 'multi city', 'job locations', 'branches'],
    question: 'Can I post a job in multiple locations?',
    answer:
      'Yes, on paid plans only — Free plan caps at 1 location per job. Standard, Premium, and CV Enterprise allow additional locations on the same listing (no per-location cap), so a single role with offices in Bengaluru, Mumbai, and Pune appears in all three city searches without needing 3 separate posts. Location-specific applicants are flagged so you know which office they\'re applying for. Add additional locations on the post-job form under "Job locations".',
  },

  // ===========================================================
  // For Vendors
  // ===========================================================
  {
    id: 'vendor-what-is',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['register-employer', 'login-employer', 'pricing'],
    keywords: ['vendor', 'recruitment agency', 'staffing', 'consultant', 'agency'],
    question: 'What is Vendor Connect and who is it for?',
    answer:
      "Vendor Connect is an employer add-on for recruitment agencies, staffing partners, and independent recruiters who source candidates on behalf of multiple client companies. Register as an employer (or sign in to your existing employer account) and subscribe to Vendor Connect for ₹499 every 15 days (auto-renewed) from the employer pricing page. You can browse every employer on Hire Adda in the employer marketplace at /employer/vendor/employers, and each 15-day cycle brings 30 employer connects: one connect unlocks an employer's contact details for good. Once your company is verified and your vendor profile is live, you're listed in our public Vendor Directory and receive routed hiring leads from companies that match your specialisations. Everything lives in the vendor hub at /employer/vendor, and you can cancel anytime.",
  },
  {
    id: 'vendor-receive-leads',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['register-employer', 'dashboard-employer'],
    keywords: ['leads', 'requirements', 'inbox', 'opportunities'],
    question: 'How do I receive hiring leads?',
    answer:
      'Two ways. Leads that come to you: set up your vendor profile at /employer/vendor/profile with your specialisations (e.g. IT, BFSI, healthcare), service locations and industries. When companies search "Find Recruitment Partners" with criteria that match yours, you appear in the directory and they can send you a hiring requirement directly. It lands in your lead inbox at /employer/vendor/leads with full role details and their contact info, and costs no connect. Employers you go to: the employer marketplace at /employer/vendor/employers lists every employer on Hire Adda, hiring or not, and the job board at /employer/vendor/jobs lists their open roles. Spend one employer connect to unlock an employer\'s contact person, email and phone; it stays unlocked, so their other jobs cost nothing more.',
  },
  {
    id: 'vendor-employer-connects',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['pricing', 'pricing-detail', 'dashboard-employer'],
    keywords: [
      'employer connects',
      'connect credits',
      'unlock employer',
      'employer contact',
      'marketplace',
    ],
    question: 'What are employer connects?',
    answer:
      'Employer connects are the credits Vendor Connect uses to unlock employers. The employer marketplace at /employer/vendor/employers shows every employer on Hire Adda, but their contact person, email and phone stay hidden until you connect. One connect unlocks an employer for good: opening them again, from the marketplace or any of their jobs on the job board, costs nothing. Each 15-day cycle brings 30 connects. Unused ones lapse when the cycle ends instead of carrying over, and the number left shows on the marketplace, the job board and Billing → Credits. A connect is never spent on an employer without an email or phone. To connect you need a verified company and a vendor profile, and the employer is told which agency connected.',
  },
  {
    id: 'vendor-priority-leads',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['pricing', 'dashboard-employer'],
    keywords: ['priority access', 'first dibs', 'new leads', 'ranking'],
    question: 'How does Priority Access to New Leads work?',
    answer:
      'Vendor Connect subscribers receive a +5 ranking bonus in the matching score the company sees, so you appear higher in their preview list of candidate vendors. Priority is ordered by overlap quality (skills + location + industry) so a perfect-match basic vendor still ranks above an unrelated priority vendor. Leads are not exclusive — multiple vendors can be contacted for the same role.',
  },
  {
    id: 'vendor-public-listing',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['register-employer', 'dashboard-employer'],
    keywords: ['public profile', 'directory', 'browse vendors', 'searchable'],
    question: 'Where is my agency profile shown publicly?',
    answer:
      'Active subscribers whose company is verified appear in the public /vendors directory (browsable by anyone, indexed by Google) with a dedicated profile page at /vendors/{slug} showing your specialisations, locations, team size, and (optionally) testimonials. Edit your public profile at /employer/vendor/profile — changes are live within minutes after our content moderation review.',
  },
  {
    id: 'vendor-cancel',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['pricing', 'dashboard-employer'],
    keywords: ['cancel subscription', 'auto-renew', 'unsubscribe', 'monthly'],
    question: 'How do I cancel Vendor Connect?',
    answer:
      'Open Billing → Subscriptions → Vendor Connect → "Cancel auto-renew". Your access continues until the end of the 15-day cycle you\'ve paid for and then lapses: you stop receiving new leads, and unused employer connects lapse with it (they never carry over). Employers you\'ve connected with stay connected, so their contact details come back without a new connect when you resubscribe. Your profile data and history are kept between subscriptions.',
  },
  {
    id: 'vendor-onboarding',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['register-employer', 'login-employer'],
    keywords: ['onboarding', 'setup', 'registration', 'getting started'],
    question: 'What does the vendor onboarding process look like?',
    answer:
      'Register as an employer (or sign in to your existing employer account) → verify your company at /employer/verification (usually decided within 2 days) → subscribe to Vendor Connect (₹499 every 15 days) from the employer pricing page → complete your vendor profile at /employer/vendor/profile (specialisations, service locations, industries, team size). Only verified companies can set up a vendor profile, because it is listed publicly, and you need both to connect with employers. Once it is live, you appear in the public /vendors directory, start receiving routed leads at /employer/vendor/leads, and can connect with employers from the marketplace at /employer/vendor/employers. You can pause your listing anytime from the vendor hub at /employer/vendor without cancelling the subscription.',
  },
  {
    id: 'vendor-multiple-clients',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['register-employer', 'dashboard-employer'],
    keywords: ['multiple clients', 'companies served', 'portfolio', 'exclusive'],
    question: 'Can I serve multiple client companies?',
    answer:
      'Yes — Vendor Connect places no exclusivity restrictions. List as many client companies as you currently serve in your public profile (with permission); the more you can showcase, the higher your trust signal in directory searches. Leads we route to you are not exclusive either — multiple vendors may be contacted for the same role, and the company picks who to engage with.',
  },
  {
    id: 'vendor-share-candidates',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['register-employer', 'dashboard-employer'],
    keywords: ['share candidates', 'data ownership', 'platform fee', 'commission'],
    question: "Do I need to share my candidates' contact details with Hire Adda?",
    answer:
      'No — Vendor Connect is a lead-gen + listing service, not a candidate-data marketplace. Your candidate database stays yours. Once a company sends you a lead, you contact them off-platform (email, phone, your CRM) and place candidates from your own pool. Hire Adda does not take a placement fee or commission from successful hires you make through us.',
  },
  {
    id: 'vendor-rating',
    category: 'vendors',
    audiences: ['vendor'],
    pageContexts: ['dashboard-employer'],
    keywords: ['rating', 'review', 'feedback', 'reputation'],
    question: 'Are vendors rated by clients?',
    answer:
      'Yes — after a lead concludes (hire successful, role cancelled, or 90 days elapsed), the company can leave a private 1-5 rating + optional written feedback. Your average rating + total reviews appear on your public profile after you have 5+ ratings (to avoid noisy single-review averages). Below-3-star ratings give you a private explanation; you can dispute factually wrong reviews via support.',
  },

  // ===========================================================
  // Billing & Payments
  // ===========================================================
  {
    id: 'billing-gst',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['pricing', 'pricing-employer', 'pricing-candidate', 'pricing-detail'],
    keywords: ['gst', 'tax', 'invoice', 'inclusive', 'hsn'],
    question: 'Is GST included in the price?',
    answer:
      'Yes — all plans listed are inclusive of 18% GST. A tax invoice with HSN code 998314 is generated automatically after payment and emailed to you. Invoices are also available anytime from Billing → Invoices and can be downloaded as PDF. For input tax credit, tick "Get a GST invoice" at checkout and add your company GSTIN: the invoice carries it. A refund comes with a credit note against the invoice.',
  },
  {
    id: 'billing-payment-methods',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['pricing', 'pricing-employer', 'pricing-candidate', 'pricing-detail'],
    keywords: ['upi', 'card', 'netbanking', 'wallet', 'emi', 'how to pay'],
    question: 'What payment methods do you accept?',
    answer:
      'UPI (Google Pay / PhonePe / Paytm / BHIM / any UPI app), all major credit and debit cards (Visa, Mastercard, RuPay, Amex), netbanking from 50+ Indian banks, mobile wallets (Paytm, MobiKwik, Freecharge), and EMI on cards above ₹3,000. International cards work for non-INR currencies (auto-FX). Payments are processed by Razorpay — we do not store card details.',
  },
  {
    id: 'billing-cancel-refund',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['pricing', 'pricing-employer', 'pricing-candidate', 'pricing-detail'],
    keywords: ['refund', 'cancellation', 'money back', 'return policy'],
    question: 'Can I cancel a plan after purchase and get a refund?',
    answer:
      'You can ask for a refund within 2 days of purchase: raise a ticket under "Refunds & cancellations" in the Help Desk, or use "Contact support" on the order\'s page under Billing → Orders. Our billing team checks every request. If you have already used part of the plan (CV unlocks, job posts, Assisted Hiring calls), we may refund only the unused part, and a fully used plan is not refunded. After 2 days, a refund is a goodwill decision, case by case. You can cancel auto-renew at any time to stop future charges and keep using the plan until it ends. See the Refund Policy for the full terms.',
  },
  {
    id: 'billing-recurring',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['pricing', 'pricing-detail'],
    keywords: ['auto-renew', 'recurring', 'mandate', 'autopay', 'subscription'],
    question: 'Do you support recurring payments?',
    answer:
      'Yes — Vendor Connect (₹499 every 15 days) auto-renews every 15 days via Razorpay eMandate (cards) or UPI AutoPay (UPI). Other plans support optional auto-renew on the same window. You can cancel auto-renew anytime from Billing → Subscriptions; cancellation stops future charges immediately and your access continues till the current cycle ends.',
  },
  {
    id: 'billing-upgrade-mid-cycle',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['pricing', 'pricing-employer', 'pricing-detail'],
    keywords: ['upgrade plan', 'change plan', 'pro-rata', 'mid-cycle', 'switch'],
    question: 'How do upgrades work mid-cycle?',
    answer:
      "We compute pro-rated credits from your current plan based on remaining validity and unused quota, then deduct them from the new plan price — you only pay the difference. Unused CV unlocks carry forward to the new plan (up to a cap defined per plan). Job posts in flight continue on their original validity; new posts use the upgraded plan's settings. Upgrades activate instantly; refunds for downgrades are not supported.",
  },
  {
    id: 'billing-quote-enterprise',
    category: 'billing-payments',
    audiences: ['employer'],
    pageContexts: ['pricing-employer', 'pricing-detail'],
    keywords: ['enterprise', 'custom quote', 'sales', 'contact sales', 'volume'],
    question: 'How do I get a custom quote for CV Enterprise?',
    answer:
      'Click "Contact Sales" on the CV Enterprise card or visit /billing/quote. Fill in your team size, expected CV unlock volume, and any compliance requirements (DPDP, custom MSA, on-prem deployment). Our sales team responds within 1 business day with a tailored proposal. Custom plans typically include a custom search quota, multi-seat sharing, bulk CV download, dedicated CSM, and SLA-backed dedicated support.',
  },
  {
    id: 'billing-currency-fx',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['pricing', 'pricing-detail'],
    keywords: ['usd', 'eur', 'foreign currency', 'fx', 'international'],
    question: 'Can I pay in a currency other than INR?',
    answer:
      "Yes — international cards are auto-converted via Razorpay's FX engine. The page shows INR pricing by default; on checkout you can switch the displayed currency (USD / EUR / GBP / SGD / AED) for visualisation, but the charge to your card is always in INR with the bank's standard FX rate applied. GST applies only to Indian customers; international invoices are zero-GST.",
  },
  {
    id: 'billing-failed-payment',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['dashboard-employer'],
    keywords: ['payment failed', 'declined', 'retry', 'card error'],
    question: 'My payment failed — what happens next?',
    answer:
      'For one-time plans, you can retry immediately from Billing → Orders → "Resume Payment" (link valid 24 hours). For auto-renewed subscriptions, we automatically retry up to 4 times over 7 days; you receive an email after each failed attempt with a retry link. After 4 failures the subscription enters grace mode (3 more days of access) and finally lapses. Update your payment method anytime to resume.',
  },
  {
    id: 'billing-invoice-gstin',
    category: 'billing-payments',
    audiences: ['employer'],
    pageContexts: ['dashboard-employer', 'pricing-employer'],
    keywords: ['gstin', 'company gst', 'b2b invoice', 'input tax credit'],
    question: 'Can I add my company GSTIN to invoices for input tax credit?',
    answer:
      'Yes. At checkout, tick "Get a GST invoice" and pick or add your GSTIN, the legal name it is registered under and your registered address (they are saved under Billing → Payment Methods → Billing addresses). The invoice then carries your GSTIN: IGST if your GSTIN is outside Punjab, CGST + SGST in Punjab. A Vendor Connect subscription\'s renewal invoices carry it too. For a past invoice, open it in Billing → Invoices and choose "Request a GST invoice": we cancel it with a credit note and issue a new invoice with your GSTIN, usually within a working day. GST rules allow this until 30 November after the invoice\'s financial year. Standard ITC rules apply — check eligibility with your CA.',
  },
  {
    id: 'billing-promo-coupon',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['pricing', 'pricing-employer', 'pricing-candidate', 'pricing-detail'],
    keywords: ['coupon', 'promo code', 'discount', 'voucher', 'offer'],
    question: 'How do I apply a promo / coupon code?',
    answer:
      'On the checkout page, click "Have a coupon code?" and enter the code. We validate it against the plan and your account (some codes are first-time-only or audience-specific) and show the discounted total before payment. Codes from referrals or partner offers auto-apply when you click their link. You can stack a coupon with carry-forward credits but not with another coupon.',
  },
  {
    id: 'billing-tax-invoice-download',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['dashboard-employer', 'dashboard-candidate'],
    keywords: ['download invoice', 'tax invoice', 'pdf invoice', 'invoice pdf'],
    question: 'How do I download a tax invoice?',
    answer:
      'Open Billing → Invoices → click any invoice → "Download PDF". Invoices are GST-compliant, include HSN code 998314, your billing address (and GSTIN if added), and a unique invoice number for your records. The same invoice is also auto-emailed at the time of payment. PDFs are signed digitally so they\'re tamper-evident and acceptable as proof for accounting.',
  },
  {
    id: 'billing-payment-history',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['dashboard-employer', 'dashboard-candidate'],
    keywords: ['payment history', 'transactions', 'past purchases', 'order history'],
    question: 'Where can I see my payment history?',
    answer:
      'Billing → Orders shows every transaction (paid / failed / refunded) with timestamp, amount, plan, payment method, and a link to the invoice + the ledger entry. You can filter by status, date range, or plan. Refunds appear as separate negative-amount entries linked back to the original order. Export the full history as CSV from the same page for accounting reconciliation.',
  },
  {
    id: 'billing-receipt-vs-invoice',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['dashboard-employer', 'dashboard-candidate'],
    keywords: ['receipt', 'invoice', 'difference', 'gst invoice', 'tax document'],
    question: "What's the difference between a receipt and a tax invoice?",
    answer:
      'A receipt confirms payment was received (issued by Razorpay immediately on success). A tax invoice is a GST-compliant document showing the sale for tax purposes — required for input tax credit claims and accounting. Hire Adda generates BOTH for every paid order: the receipt is in the Razorpay confirmation email, the tax invoice is generated server-side and emailed within minutes + always available in Billing → Invoices.',
  },
  {
    id: 'billing-checkout-time',
    category: 'billing-payments',
    audiences: ['all'],
    pageContexts: ['pricing', 'pricing-detail'],
    keywords: ['checkout slow', 'payment loading', 'razorpay slow', 'stuck'],
    question: 'Why does checkout take long sometimes?',
    answer:
      'Checkout creates a Razorpay order, runs a fraud check against your account history (new accounts get extra scrutiny), and reserves entitlement quota — usually <2 seconds. If it takes longer, the bank or UPI app may be slow on the redirect. If checkout is stuck >30 seconds, refresh the page (your order is preserved) and click "Resume payment" from Billing → Orders. Recurring failures may indicate a bank flag — try a different payment method or contact your bank.',
  },
];
