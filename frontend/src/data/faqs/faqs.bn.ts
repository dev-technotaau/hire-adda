import type { FaqEntry } from './types';
import { FAQS_EN } from './faqs.en';

/**
 * Bengali translations covering the full FAQ corpus. Untranslated entries
 * (if any) fall back to English at runtime.
 */
const BN_TRANSLATIONS: Record<string, { question: string; answer: string }> = {
  'create-account': {
    question: 'Hire Adda-তে কীভাবে অ্যাকাউন্ট তৈরি করব?',
    answer:
      'অ্যাকাউন্ট তৈরি করা সহজ এবং বিনামূল্যে। হোমপেজে "Get Started" বা "Sign Up" বোতামে ক্লিক করুন। আপনি আপনার ইমেল এবং পাসওয়ার্ড ব্যবহার করে নিবন্ধন করতে পারেন, অথবা Google/LinkedIn দিয়ে দ্রুত সাইন আপ করতে পারেন। নিবন্ধনের পরে, আপনার দক্ষতা, অভিজ্ঞতা এবং চাকরির পছন্দগুলির সাথে আপনার প্রোফাইল সম্পূর্ণ করার নির্দেশ দেওয়া হবে।',
  },
  'forgot-password': {
    question: 'আমার পাসওয়ার্ড কীভাবে রিসেট করব?',
    answer:
      'যদি আপনি আপনার পাসওয়ার্ড ভুলে যান, লগইন পেজে "Forgot Password" ক্লিক করুন। আপনার অ্যাকাউন্টের সাথে যুক্ত ইমেল ঠিকানা অথবা আপনার verified মোবাইল নম্বর লিখুন, এবং আমরা আপনাকে একটি 6-সংখ্যার রিসেট কোড পাঠাব: ইমেলে, অথবা আপনার মোবাইলে SMS-এ। নতুন পাসওয়ার্ডের সাথে কোডটি লিখুন। ইমেলে পাঠানো কোড 1 ঘন্টা এবং SMS-এ পাঠানো কোড 10 মিনিট বৈধ থাকে। কোড না পেলে স্প্যাম ফোল্ডার চেক করুন বা সাহায্যের জন্য আমাদের সাপোর্ট টিমের সাথে যোগাযোগ করুন।',
  },
  'delete-account': {
    question: 'আমি কীভাবে আমার অ্যাকাউন্ট মুছে ফেলব?',
    answer:
      'Settings → Account-এ "Danger Zone" → "Delete Account" এ যান এবং আপনার পাসওয়ার্ড বা কোড দিয়ে নিশ্চিত করুন। আপনি সাইন আউট হয়ে যাবেন, নিয়োগকর্তারা আপনাকে আর খুঁজে পাবেন না, এবং আর কোনো টাকা কাটা হবে না। আপনার অ্যাকাউন্ট 30 দিনের মধ্যে স্থায়ীভাবে মুছে ফেলা হয়: সঠিক তারিখ আপনাকে পেজে ও ইমেলে জানানো হয়। তার আগে সাইন ইন করে "Keep my account" বেছে নিতে পারেন। আইন যা রাখতে বলে আমরা শুধু তাই রাখি, যেমন ইনভয়েস ও পেমেন্টের রেকর্ড।',
  },
  'contact-support': {
    question: 'কাস্টমার সাপোর্টের সাথে কীভাবে যোগাযোগ করব?',
    answer:
      'আপনি একাধিক চ্যানেলের মাধ্যমে আমাদের সাপোর্ট টিমের সাথে যোগাযোগ করতে পারেন। support@hireadda.in-এ ইমেল করুন, +91 1762469136 (সোম-শুক্র, সকাল 9 - সন্ধ্যা 6 IST) এ আমাদের টোল-ফ্রি নম্বরে কল করুন, বা সরাসরি বার্তা পাঠাতে আমাদের Contact পৃষ্ঠা দেখুন। লগইন করা ব্যবহারকারীদের জন্য আমরা ইন-অ্যাপ চ্যাট সাপোর্টও অফার করি। আমাদের টিম সাধারণত 24 ঘন্টার মধ্যে প্রতিক্রিয়া জানায়।',
  },
  'mobile-app': {
    question: 'Hire Adda mobile app আছে কি?',
    answer:
      'আমরা Android এবং iOS উভয়ের জন্য native apps তৈরি করছি — Q3 2026-এ লঞ্চ করার আশা করা হচ্ছে। এই সময়ে, আমাদের ওয়েবসাইট সম্পূর্ণরূপে mobile-responsive এবং mobile browsers-এ চমৎকারভাবে কাজ করে। App-এর মতো অভিজ্ঞতার জন্য "Add to Home Screen" ব্যবহার করুন। Browser push notifications-ও সমর্থিত।',
  },
  'languages-supported': {
    question: 'Hire Adda কোন ভাষাগুলি সমর্থন করে?',
    answer:
      'Hire Adda বর্তমানে ইংরেজিতে সম্পূর্ণরূপে উপলব্ধ। হিন্দি, তামিল, তেলুগু, বাংলা এবং মারাঠি UI অনুবাদ 2026-এ আসছে। Job descriptions, applications এবং search যেকোনো ভাষায় কাজ করে — আমাদের matching engine সমস্ত প্রধান ভারতীয় ভাষার queries বোঝে। আপনার পছন্দের ভাষায় FAQs পড়তে help center-এ language picker ব্যবহার করুন।',
  },
  'who-is-it-for': {
    question: 'Hire Adda কাদের জন্য তৈরি?',
    answer:
      'Hire Adda তিনটি audience-কে end-to-end পরিষেবা দেয় — (1) চাকরি প্রার্থী (নবীন থেকে senior leaders পর্যন্ত, প্রতিটি industry-তে), (2) employers এবং recruitment teams (প্রথম role post করা startup থেকে শত শত openings পরিচালনা করা enterprises পর্যন্ত), এবং (3) clients-এর পক্ষে candidates source করা recruitment-vendor agencies। প্রতিটি audience-এর জন্য dedicated dashboard, plan family এবং সাপোর্ট flow আছে।',
  },
  'about-hire-adda': {
    question: 'Hire Adda কি?',
    answer:
      'Hire Adda একটি India-first hiring platform — যা চাকরি প্রার্থী, employers এবং recruitment vendors-কে এক stack-এ একত্রিত করে। আমরা ঐতিহ্যবাহী job-posting-কে searchable CV database, প্রতিটি job ও applicant-এর match score, assisted hiring (আমাদের টিম আপনার জন্য CVs source করে), এবং vendor marketplace-এর সাথে একত্রিত করি — সবগুলি INR-এ, GST-compliant, এবং ভারতীয় hiring market-এর জন্য নির্মিত।',
  },
  'regions-served': {
    question: 'Hire Adda কোন অঞ্চল এবং শহরগুলিতে পরিষেবা দেয়?',
    answer:
      'Hire Adda সর্ব-ভারত — প্রতিটি রাজ্য এবং কেন্দ্রশাসিত অঞ্চলে jobs এবং candidates তালিকাভুক্ত। আমাদের metros-এ (বেঙ্গালুরু, মুম্বাই, দিল্লি-NCR, হায়দ্রাবাদ, পুনে, চেন্নাই, কলকাতা, আহমেদাবাদ) বিশেষ শক্তিশালী coverage আছে, tier-2 এবং tier-3 শহরগুলিতে দ্রুত বৃদ্ধি পাচ্ছে। Remote এবং hybrid jobs সীমান্ত পেরিয়ে কাজ করে।',
  },
  'safety-trust': {
    question: 'Jobs এবং candidates আসল কিনা কীভাবে নিশ্চিত করেন?',
    answer:
      'প্রতিটি employer post করার আগে company verification (GST + PAN + domain email proof) এর মাধ্যমে যান। Job posts content moderation-এর মাধ্যমে scammy patterns ("apply করতে pay", "MLM", impossible salaries) flag হয়। Candidate profiles email + mobile OTP verification পায়, এবং আমরা optional employer/education/experience verification badges অফার করি। সন্দেহজনক activity Trust & Safety team দ্বারা 24 ঘন্টার মধ্যে review করা হয়।',
  },
  'report-fraudulent': {
    question: 'সন্দেহজনক বা প্রতারণামূলক job posting কীভাবে report করব?',
    answer:
      'যদি আপনি একটি job listing দেখেন যা প্রতারণামূলক, বিভ্রান্তিকর, বা সন্দেহজনক মনে হয়, job detail page-এ "Report" বোতাম ক্লিক করুন। কারণ নির্বাচন করুন এবং কোন অতিরিক্ত বিবরণ সরবরাহ করুন। আমাদের moderation team সমস্ত reports 24-48 ঘন্টার মধ্যে review করে। জরুরী উদ্বেগের জন্য safety@hireadda.in-এ সরাসরি reports পাঠাতেও পারেন। যাচাইকৃত scams-এর ফলে immediate takedown এবং employer-এর জন্য account suspension হয়।',
  },
  'platform-stats': {
    question: 'Hire Adda-তে কতগুলি jobs এবং companies আছে?',
    answer:
      'Live numbers homepage এবং /about page-এ update হয়। Q2 2026 পর্যন্ত: 50,000+ candidates, 5,000+ verified employers, 200+ শহরে 12,000+ open roles, এবং directory-তে 800+ recruitment vendors। Weekly application volume লক্ষ লক্ষে। Blog-এর মাধ্যমে quarterly aggregate platform analytics share করি।',
  },
  'two-factor-auth': {
    question: 'Two-Factor Authentication (2FA) কীভাবে enable করব?',
    answer:
      'Settings → Security → Two-Factor Authentication খুলুন। যেকোনো authenticator app (Google Authenticator, Authy, 1Password) দিয়ে QR code scan করুন এবং 6-digit code লিখুন। Backup codes-ও generate করব — device হারিয়ে গেলে নিরাপদ স্থানে সংরক্ষণ করুন। Password-less sign-in-এর জন্য passkey (Face ID, Touch ID) register করতে পারেন।',
  },
  'trust-device': {
    question: '"Trust this device for 30 days" option কী করে?',
    answer:
      'সফল 2FA verification-এর পরে এই option বেছে নিলে, current browser-এ একটি secure cookie set হয়। একই browser থেকে 30 দিনের মধ্যে subsequent sign-ins 2FA prompt skip করে। Trust cookie শুধুমাত্র সেই browser-এ bound — একটি ভিন্ন device, incognito window, বা একটি নতুন browser থেকে sign in 2FA প্রয়োজন হবে। Settings → Security থেকে যেকোনো সময় trusted devices revoke করতে পারেন।',
  },
  'sessions-revoke': {
    question: 'Active sessions কীভাবে দেখব এবং revoke করব?',
    answer:
      'Settings → Security → Active Sessions আপনার অ্যাকাউন্টে signed in প্রতিটি device এবং browser-কে IP, location (city-level), এবং last-active timestamp সহ তালিকাভুক্ত করে। যেকোনো session-এর পাশে "Revoke" ক্লিক করে সেই device-কে অবিলম্বে sign out করুন, বা "Revoke all other sessions" দিয়ে শুধুমাত্র current browser-কে signed in রাখুন। Lost-phone scenarios এখানে handle করা হয়।',
  },
  'lost-mfa-device': {
    question: 'আমার authenticator device হারিয়ে গেছে — কীভাবে অ্যাকাউন্ট recover করব?',
    answer:
      '2FA prompt-এ "Can\'t access authenticator?" → আপনার password লিখুন → "Send Recovery Code" ক্লিক করুন। আমরা আপনার অ্যাকাউন্ট email-এ একটি 6-digit code পাঠাব। এটি লিখলে আপনার অ্যাকাউন্টে 2FA disable হয় এবং আপনি sign in করতে পারেন। অবিলম্বে 2FA পুনরায় enable করুন। আপনার নিরাপত্তার জন্য, password reset করার পর 24 ঘণ্টা এটি পাওয়া যাবে না। আপনি প্রথমে 2FA enable করার সময় সংরক্ষিত backup codes-গুলির একটিও ব্যবহার করতে পারেন — প্রতিটি backup code একবার এবং শুধুমাত্র একবার কাজ করে।',
  },
  'data-privacy': {
    question: 'Hire Adda আমার ব্যক্তিগত ডেটা কীভাবে রক্ষা করে?',
    answer:
      'আমরা ভারতের Digital Personal Data Protection (DPDP) Act-এর সাথে compliant এবং OWASP Top 10 best practices অনুসরণ করি। Data transit (TLS 1.3) এবং rest উভয়ে encrypted। Sensitive fields (mobile numbers, salaries, contact details) public APIs-এ কখনই ফেরত দেওয়া হয় না এবং employers-দের দেখার জন্য specific entitlements (e.g. CV unlock) প্রয়োজন। Settings থেকে আপনার ডেটা যেকোনো সময় export বা delete করতে পারেন।',
  },
  'email-change': {
    question: 'আমার email address কীভাবে পরিবর্তন করব?',
    answer:
      'Settings → Account → Email → "Change" খুলুন। নতুন email এবং আপনার current password লিখুন। আমরা নতুন email-এ একটি verification link পাঠাই — এটিতে ক্লিক করলে আপনার অ্যাকাউন্ট email switch হয় এবং পুরানো email-এ একটি confirmation পাঠানো হয়। পুরানো email recovery channel হিসাবে 7 দিনের জন্য কাজ করে। যদি আপনি পুরানো email-এর access হারান, identity proof সহ support@hireadda.in-এ যোগাযোগ করুন।',
  },
  'password-strength': {
    question: 'Password requirements কী?',
    answer:
      'Passwords কমপক্ষে একটি uppercase letter, একটি lowercase letter, একটি number, এবং একটি special character সহ 8+ characters হতে হবে। আমরা 10,000 সবচেয়ে সাধারণ breached passwords block করি (HaveIBeenPwned-এর public list-এর সাথে match)। Registration form-এ strength meter real time-এ entropy দেখায় — "Strong" বা "Very Strong" লক্ষ্য রাখুন। সর্বাধিক security-র জন্য, sign-up-এর পরে 2FA enable করুন এবং password-less login-এর জন্য একটি passkey register করার কথা বিবেচনা করুন।',
  },
  'multiple-accounts': {
    question: 'আমি কি আলাদা candidate এবং employer accounts রাখতে পারি?',
    answer:
      'হ্যাঁ — accounts role-locked, তাই একটি email একটি role ধারণ করতে পারে। Candidate এবং employer features উভয় ব্যবহার করতে, একটি ভিন্ন email দিয়ে দ্বিতীয় account register করুন। অনেক ছোট-ব্যবসায়িক মালিক এটি করেন: job applications-এর জন্য তাদের personal email + hiring-এর জন্য তাদের company email। Multi-seat employer plans (CV Enterprise) সহ team-member invites-ও কাজ করে।',
  },
  'export-data': {
    question: 'আমার ডেটা কীভাবে export করব?',
    answer:
      'Settings → Privacy → "Download My Data" এ যান এবং "Request My Data" এ ক্লিক করুন। আমরা আপনার profile, applications, বার্তা, অর্ডার ও কার্যকলাপ নিয়ে একটি ZIP ফাইল তৈরি করি: পড়ার জন্য PDF, একই তথ্য ডেটা (JSON) হিসাবে, এবং আপনার নিজের ফাইলগুলি। এতে কয়েক মিনিট সময় লাগে, এবং তৈরি হলে আমরা আপনাকে ইমেল করি। সাইন ইন করে একই পেজ থেকে 7 দিন পর্যন্ত ডাউনলোড করতে পারেন; তারপর নতুন কপি চাইতে পারেন। DPDP Act অনুযায়ী আমরা আপনার কোন ব্যক্তিগত ডেটা রাখি তা দেখার অধিকার আপনার আছে।',
  },
  'account-suspended': {
    question: 'আমার অ্যাকাউন্ট suspend করা হয়েছে — কীভাবে appeal করব?',
    answer:
      'Suspensions সাধারণত repeated content violations, প্রতারণামূলক activity, বা chargebacks-এর জন্য ঘটে। Login page reason এবং একটি "Submit an appeal" link প্রদর্শন করবে। Appeals 3-5 business days-এর মধ্যে একটি ভিন্ন moderator দ্বারা review করা হয়। যদি আপনার অ্যাকাউন্ট ভুলভাবে suspend করা হয়, আপনাকে reinstate করা হবে এবং consumed quota restore করা হবে। গুরুতর violations (fake jobs, scam operations) appeal-এর জন্য eligible নয়।',
  },
  'sign-in-mobile': {
    question: 'আমি কি মোবাইল নম্বর দিয়ে সাইন ইন করতে পারি?',
    answer:
      'হ্যাঁ। সাইন-ইন পেজে ইমেলের বদলে আপনার মোবাইল নম্বর লিখুন, তারপর আপনার পাসওয়ার্ড। নম্বরটি এখনও verified না হলে, সাইন ইন করার সময় আমরা SMS-এ একটি কোড পাঠাই: সেটি লিখুন, আর নম্বরটি verified হয়ে যাবে। আপনার Two-Factor Authentication (2FA) চালু থাকলে, সেটিও আগের মতোই কাজ করে। আপনার verified মোবাইল নম্বর দিয়ে ভুলে যাওয়া পাসওয়ার্ডও রিসেট করতে পারেন।',
  },
  'candidate-apply-job': {
    question: 'প্ল্যাটফর্মে চাকরির জন্য কীভাবে আবেদন করব?',
    answer:
      'একবার আপনি আপনার প্রোফাইল তৈরি করার পরে, সার্চ বার ব্যবহার করে চাকরি ব্রাউজ করুন বা আপনার ড্যাশবোর্ডে কিউরেটেড তালিকাগুলি অন্বেষণ করুন। যখন আপনি একটি চাকরি খুঁজে পান যা আপনি আগ্রহী, চাকরির বিবরণ পৃষ্ঠায় "Apply" বোতামে ক্লিক করুন। আপনার প্রোফাইল এবং রেজুমে নিয়োগকর্তার সাথে শেয়ার করা হবে। আপনি আপনার সংরক্ষিত প্রোফাইল ব্যবহার করে একটি ক্লিকে একাধিক পদে আবেদন করতে "Quick Apply" সক্ষম করতে পারেন।',
  },
  'candidate-update-profile': {
    question: 'আমার profile information কীভাবে update করব?',
    answer:
      'আপনার অ্যাকাউন্টে log in করুন এবং dashboard থেকে profile page-এ navigate করুন। আপনি যেকোনো সময় আপনার personal information, work experience, education, skills, এবং preferences edit করতে পারেন। পরিবর্তন করতে "Edit Profile" ক্লিক করুন এবং সম্পন্ন হলে save করতে মনে রাখবেন। আপনার profile updated রাখা আমাদের matching engine-কে আপনার জন্য আরও ভাল opportunities খুঁজে পেতে সাহায্য করে।',
  },
  'candidate-resume-upload': {
    question: 'আমি কোন resume formats upload করতে পারি?',
    answer:
      'আপনার CV PDF বা DOCX (10 MB max) হিসাবে upload করুন। আমাদের Document AI parser আপনার work history, education, এবং skills automatically extract করে — saving-এর আগে suggested fields review করুন। আপনি profile-এ একাধিক resume versions রাখতে পারেন এবং প্রতিটি application-এর সাথে কোনটি attach করবেন তা বেছে নিতে পারেন। Tip: clear section headings সহ একটি structured PDF সবচেয়ে accurately parse হয়।',
  },
  'candidate-premium-benefits': {
    question: 'Candidate Premium (₹199) এ কী অন্তর্ভুক্ত আছে?',
    answer:
      'Candidate Premium ₹199 (এককালীন), 30 দিনের জন্য, অথবা ₹499-এ 3 মাসের জন্য। এতে আছে এমন matching যা আপনাকে বোঝে: প্রতিটি job-এ Match Coach (আপনার প্রোফাইলের সাথে প্রতিটি requirement যাচাই, আপনার match কেন কম, কোন steps তা বাড়াবে এবং প্রতিটিতে score কত হবে, apply করবেন কিনা, আর একটি তৈরি application note), ভালো match থেকে এক step দূরের jobs, আপনার target role-এর skill gaps, প্রতিটি list-এ আপনার priorities, match এবং যেসব job-এর জন্য আপনি qualify করেন সেই অনুযায়ী search, এবং একটি job-এর applicants-এর মধ্যে আপনার অবস্থান। সবার আগে খবর: 70% বা তার বেশি fit হওয়া jobs সঙ্গে সঙ্গে app, push, email ও WhatsApp-এ (দিনে 3টি পর্যন্ত, quiet hours মেনে)। সবার আগে চোখে পড়ুন: recruiter searches-এ Top Visibility, employers-এর lists-এ সমান fit-দের আগে, 7 দিনের Profile Boost (3 মাসের বিকল্পে 21 দিন) এবং Verified Badge (ID verify হলে)। Premium Resume Builder (সব 15টি templates ও পুরো design control) ও মাসে 5টি AI resume parses, আর যাঁরা hiring করছেন তাঁদের সাথে সরাসরি যোগাযোগ: shortlist হলে recruiter-এর contact, যেসব job-এ সুবিধাটি আছে সেখানে Call বা WhatsApp HR, এবং Priority WhatsApp সাপোর্ট।',
  },
  'candidate-premium-three-months': {
    question: 'Candidate Premium কি এক মাসের বেশি সময়ের জন্য নেওয়া যায়?',
    answer:
      'হ্যাঁ। Candidate Premium ₹199-এ 30 দিনের জন্য, অথবা ₹499-এ 3 মাসের (90 দিন) জন্য পাওয়া যায়, যা প্রতি মাসে আলাদা করে নেওয়ার চেয়ে ₹98 কম। Plan ও তার সব benefits একই, আর credits তিন গুণ: Profile Boost 7 দিনের বদলে 21 দিন, এবং 15টি AI resume parses (প্রতি মাসে 5টি)। একবারই payment করতে হয় এবং plan নিজে থেকে renew হয় না। Premium চলার সময় আবার নিলে নতুন দিনগুলো আপনার বাকি দিনগুলোর পরে যোগ হয়, তাই কোনো দিন নষ্ট হয় না।',
  },
  'candidate-applications-track': {
    question: 'আমার applications কীভাবে track করব?',
    answer:
      'Dashboard → Applications খুলুন। প্রতিটি row role, company, current status (Applied / Reviewed / Shortlisted / Interview / Hired / Rejected), এবং latest update timestamp দেখায়। যেকোনো application-এ click করলে full timeline দেখায় যা employer-side notes (যখন shared) এবং আপনি submit করা যেকোনো screening-question answers অন্তর্ভুক্ত করে। আমরা প্রতিটি status change-এ email + push notifications পাঠাই।',
  },
  'candidate-profile-visibility': {
    question: 'আমি কি আমার current employer থেকে আমার profile লুকাতে পারি?',
    answer:
      'হ্যাঁ — Settings → Privacy → "Hide profile from selected employers" আপনাকে specific company accounts (এবং সেই company\'s domain থেকে যেকোনো user) কে CV-database searches-এ আপনার profile দেখা থেকে block করতে দেয়। "Make profile private" দিয়ে আপনি profile-কে সম্পূর্ণরূপে লুকাতে পারেন — এটি শুধুমাত্র আপনি actively apply করা jobs-এ প্রদর্শিত হবে। সেই employer-এর সাথে আপনার application history প্রভাবিত হয় না।',
  },
  'candidate-job-alerts': {
    question: 'Job alerts কীভাবে কাজ করে?',
    answer:
      'Jobs page-এ run করা যেকোনো search-কে Job Alert হিসাবে save করুন — আমরা নতুন matching roles আপনাকে daily, weekly, বা instantly (আপনি চয়ন করুন) email করব। Alerts আপনার filters-কে ঠিক respect করে: skills, location, experience, work mode, salary range। Dashboard → Job Alerts থেকে যেকোনো সময় pause/manage করুন। যদি আপনি 30 দিনে কোন alert click না করেন তবে alerts স্বয়ংক্রিয়ভাবে বন্ধ হয়।',
  },
  'candidate-recommendations': {
    question: 'Job recommendations কীভাবে generate করা হয়?',
    answer:
      'Recommendations আসে Hire Adda-র match engine থেকে। এটি প্রতিটি open job-কে আপনার profile-এর সাথে নয়টি অংশে 0 থেকে 100 পর্যন্ত score করে: role, skills, experience, location, field, salary, job type, work mode এবং education; 45 বা তার বেশি score পাওয়া jobs, সেরাগুলো আগে, সুপারিশ করে। আপনি যা করেন তাও হিসাবে ধরা হয়: যে jobs-এ আপনি apply করেছেন বা যেগুলো প্রত্যাখ্যান করেছেন, সেগুলো বাদ যায়; আপনি যেমন jobs save, apply বা search করেন, আর যে companies আপনি follow করেন তাদের jobs, উপরে আসে; আপনি যে roles, companies ও জায়গা প্রত্যাখ্যান করেন, সেগুলো নিচে যায়। তালিকা সর্বোচ্চ প্রতি 10 মিনিটে একবার নতুন করে তৈরি হয়, আর Recommendations page-এর Refresh button সর্বশেষ তালিকা দেখায়। Candidate Premium-এ আপনার কাছে কী সবচেয়ে জরুরি (salary, remote কাজ, পরের ধাপ ইত্যাদি) তাও বলতে পারেন, আর ক্রম সেই অনুযায়ী হয়।',
  },
  'candidate-interview-prep': {
    question: 'Hire Adda কি interview preparation-এ সাহায্য করে?',
    answer:
      'হ্যাঁ, আপনি fresher হলে: Candidate Premium-এর Fresher toolkit-এ Interview Prep আছে। এতে HR round ও আপনার ধরনের role-এর সাধারণ প্রশ্ন, প্রতিটি প্রশ্ন কেন করা হয় ও কীভাবে উত্তর দেবেন, আর আপনার profile থেকে তৈরি “tell me about yourself”-এর draft পাবেন। এটি আপনার dashboard-এর menu-তে আছে। Hire Adda interview schedule করে না: employer-রা নিজেরাই আপনার সঙ্গে interview ঠিক করেন। আপনার experience যা-ই হোক, প্রস্তুতির জন্য job page-এ দেখুন employer কী চেয়েছেন (skills, experience, role-এর বিবরণ, আর salary যখন তাঁরা জানান), এবং company page-এ তাদের profile, office-এর ছবি আর সেখানে কাজ করা নিয়ে মানুষের লেখা reviews দেখুন। Applications-এ প্রতিটি application কোন অবস্থায় আছে দেখতে পারবেন, আর কোনো employer আপনাকে shortlist করলে application-এ recruiter-এর contact দেখা যায়, যাতে আপনি সরাসরি যোগাযোগ করতে পারেন।',
  },
  'candidate-resume-templates': {
    question: 'Candidate Premium কোন resume templates অন্তর্ভুক্ত করে?',
    answer:
      'Resume Builder-এ 15টি templates আছে: Classic ও Slate free, আর Premium বাকি 13টি unlock করে: Executive, Modern, Minimal, Tech, Horizon, Duo, Campus, Studio, Chronicle, Scholar, Metro, Vertex এবং Prestige। প্রতিটি template আপনার existing profile data থেকে নিজে থেকেই তৈরি হয় — কোন re-typing নেই — আর live preview-এ আপনি নিজের resume-ই দেখেন। Free-তে পাবেন 8টি colours, 3টি font pairings এবং spacing, page size, বড় profile-এর কতটা ছাপা হবে (এক page পর্যন্ত), page numbers, photo, contact details ও sections-এর control; Premium-এ যেকোনো colour, সব font pairings, fine-tuned spacing, sidebar layouts, skill bars, আলাদা entries লুকানো, প্রতিটি resume-এর নিজস্ব title ও summary, আর 5টি পর্যন্ত saved versions। প্রতিটি Premium template ও option আগে preview-এ চেষ্টা করে দেখতে পারেন; সেগুলো দিয়ে PDF download করতে Premium লাগবে।',
  },
  'candidate-saved-jobs': {
    question: 'Saved jobs কীভাবে কাজ করে?',
    answer:
      'পরে save করতে যেকোনো job-এ bookmark icon click করুন। Saved jobs Dashboard → Saved Jobs-এ প্রদর্শিত হয়। Saving private — employers কে save করেছে দেখতে পায় না। Filled বা expire হওয়া saved jobs auto-archived হয় কিন্তু "আর applications গ্রহণ করছে না" note সহ আপনার list-এ visible থাকে। আপনি কতগুলি jobs save করতে পারেন তার কোন সীমা নেই।',
  },
  'candidate-apply-without-account': {
    question: 'অ্যাকাউন্ট তৈরি না করে কি apply করতে পারি?',
    answer:
      'না — applications-এর জন্য একটি অ্যাকাউন্ট প্রয়োজন যাতে আমরা আপনার application + resume employer-এর কাছে নির্ভরযোগ্যভাবে deliver করতে পারি, follow-ups সমর্থন করতে পারি, এবং আপনাকে status track করতে দিতে পারি। Account creation বিনামূল্যে এবং ~60 সেকেন্ড সময় নেয়। Registering আপনাকে job save করতে, similar roles-এর জন্য alerts set up করতে, এবং ভবিষ্যতে single click-এ apply করতে দেয়।',
  },
  'candidate-mock-interview': {
    question: 'Hire Adda কি mock interviews অফার করে?',
    answer:
      'না, Hire Adda mock interviews নেয় না। আপনি যদি প্রথম চাকরি খোঁজেন, তাহলে Candidate Premium-এর Fresher toolkit-এ interview prep আছে: আপনার profile থেকে পূরণ করা "tell me about yourself"-এর একটি draft, এবং HR round ও আপনার ধরনের role-এর প্রশ্ন, প্রতিটির সাথে কেন জিজ্ঞাসা করা হয় এবং কীভাবে উত্তর দেবেন। আপনার dashboard-এর Interview Prep থেকে খুলুন।',
  },
  'candidate-salary-research': {
    question: 'Apply করার আগে salaries research করতে পারি?',
    answer:
      'হ্যাঁ — প্রতিটি job listing employer-disclosed salary range দেখায় যখন set। Undisclosed roles-এর জন্য, listing এখনও similar hires (role + location + experience) থেকে derived একটি estimated range দেখায় যখন আমাদের ≥10 data points আছে। Dashboard → Salary Insights-এ Salary Insights broader market data দেয়: role, city, এবং years of experience দ্বারা median + range, এবং আপনি profile-এ পূরণ করলে current/expected CTC-এর তুলনা।',
  },
  'candidate-fake-job-detection': {
    question: 'Candidates-দের fake jobs থেকে কীভাবে রক্ষা করেন?',
    answer:
      'তিনটি layers: (1) প্রতিটি employer post করার আগে verified (GST + PAN + domain email); (2) job posts automated moderation-এর মাধ্যমে যা scammy patterns ("apply করতে pay", "registration fee", "investment opportunity") block করে; (3) প্রতিটি job-এ in-app Trust Score (0-5 stars) employer-এর past hires + verifications + report rate factor করে। 3 stars-এর নিচে scoring jobs এড়িয়ে চলুন এবং upfront money চাওয়া যেকোনো role report করুন।',
  },
  'candidate-skill-test': {
    question: 'Hire Adda-তে কি skill assessments আছে?',
    answer:
      'হ্যাঁ — employers jobs-এ skill assessments attach করতে পারেন (multiple-choice, coding, video answers)। আপনি apply form-এ assessment requirement দেখেন এবং তখনই বা পরে (apply করার 48 ঘন্টার মধ্যে) নিতে পারেন। Scores আপনার এবং employer উভয়ের কাছে visible। আমরা top in-demand skills (JavaScript, Python, English communication, Excel)-এর জন্য আপনার profile-এ self-administered skill tests-ও support করি — passing একটি verified badge যোগ করে যা recruiter visibility উন্নত করে।',
  },
  'employer-post-job': {
    question: 'নিয়োগকর্তা হিসাবে কীভাবে চাকরি পোস্ট করব?',
    answer:
      'নিয়োগকর্তা হিসাবে নিবন্ধন করুন এবং কোম্পানির নাম, বিবরণ, শিল্প এবং অবস্থানের মতো বিবরণ দিয়ে আপনার কোম্পানি প্রোফাইল সম্পূর্ণ করুন। যাচাই হয়ে গেলে, আপনার Employer Dashboard-এ যান এবং "Post a Job" ক্লিক করুন। চাকরির শিরোনাম, বিবরণ, প্রয়োজনীয় দক্ষতা, বেতনের পরিসর এবং অন্যান্য বিবরণ পূরণ করুন। গুণমান নিশ্চিত করতে একটি সংক্ষিপ্ত মডারেশন পর্যালোচনার পরে আপনার তালিকা লাইভ হয়ে যাবে।',
  },
  'employer-free-plan': {
    question: 'Free Job Post প্ল্যান (₹0) এ কী আছে?',
    answer:
      'Free প্ল্যান আপনাকে 7 দিনের জন্য 1টি চাকরি পোস্ট লাইভ দেয়, সর্বোচ্চ 50টি আবেদন সহ, 1টি অবস্থান, বেসিক candidate dashboard অ্যাক্সেস এবং standard listing visibility। প্রত্যেক আবেদনকারীর match তার প্রধান কারণ ও মূল ঘাটতি সহ দেখা যায়, আবেদনকারীদের best match অনুযায়ী সাজাতে পারেন, আর job coach জানায় আপনার চাকরিকে সবচেয়ে বেশি কী সীমিত করছে। employer onboarding সম্পন্ন করলে এটি স্বয়ংক্রিয়ভাবে দেওয়া হয় — কোনো কার্ড প্রয়োজন নেই। নবায়ন পেইড; দীর্ঘ বৈধতা, বেশি application cap, আপনার চাকরির সাথে মেলে এমন লোকদের জন্য CV unlocks, এবং সম্পূর্ণ applicant breakdown ও job coach পেতে যেকোনো সময় Standard (₹499) বা Premium (₹999) এ আপগ্রেড করুন।',
  },
  'employer-cv-database': {
    question: 'CV Database (Talent Vault) কী এবং কীভাবে কাজ করে?',
    answer:
      'CV Database হল সেই candidate প্রোফাইলগুলির সার্চযোগ্য ইনডেক্স যেগুলি employers খুঁজে পেতে পারেন। skills, location, experience, salary, last-active, education ইত্যাদি দিয়ে ফিল্টার করুন, এবং যেকোনো সার্চকে সাজান প্রত্যেকে আপনার কোনো চাকরির সাথে কতটা মেলে সেই অনুযায়ী — minimum-match ফিল্টার এবং প্রতিটি ফলাফলে প্রধান কারণ সহ। প্রতিটি প্ল্যানে নির্দিষ্ট সংখ্যক "CV unlocks" থাকে — কোনো candidate-এর যোগাযোগ (ইমেল + ফোন) দেখলে একটি unlock খরচ হয়। CV Lite = 200 unlocks, CV Pro = 500, CV Enterprise = 1000+ (custom)। CV Pro ও Enterprise-এ advanced filters, প্রতিটি প্রোফাইলে সম্পূর্ণ breakdown, every-must-have ও close-fit ফিল্টার, আপনার চাকরির hiring priorities অনুযায়ী ক্রম, এবং strong fits গোনা saved-search alerts যোগ হয়।',
  },
  'employer-matching-plans': {
    question: 'Standard ও Premium চাকরির প্ল্যান matching-এ কী যোগ করে?',
    answer:
      'প্রতিটি প্ল্যানে প্রত্যেক আবেদনকারীর match তার প্রধান কারণ সহ দেখা যায়। Standard (₹499) সম্পূর্ণ applicant breakdown যোগ করে — প্রতিটি requirement পূরণ, প্রায় পূরণ বা অনুপস্থিত, একটি verdict, এবং চাকরিতে সেই একটি পরিবর্তন যা তাদের সবচেয়ে বেশি এগিয়ে দেবে — সাথে job coach (আপনার চাকরিকে কী সীমিত করছে এবং কোন পরিবর্তনগুলি আরও বেশি মানুষের কাছে পৌঁছাবে, প্রতিটির স্কোর সহ) এবং hiring priorities, যা আপনার আবেদনকারী ও matches আপনার মতো করে সাজায়। Premium (₹999) আরও যোগ করে close fits (যারা চাকরিতে একটি পরিবর্তনে ভালো match হবেন), 80%+ matches-এর জন্য তাৎক্ষণিক alerts, অনুরূপ চাকরির সাথে তুলনা (শুধু bands-এ, কখনও নাম নয়), এবং সমান fit-এর candidate matches-এ আপনার চাকরি সবার আগে। Standard বা Premium-এ পোস্ট করা চাকরি তার পুরো সময়কাল এগুলি পায়।',
  },
  'employer-applications-cap': {
    question: 'আমার job-এর applications cap পৌঁছালে কী হয়?',
    answer:
      'New applications block হয় — candidates-দের একটি "Job is full" message দেখানো হয়। আপনি এখনও সমস্ত received applications দেখেন এবং স্বাভাবিক হিসাবে shortlist করতে পারেন। Free = 50, Standard = 250, Premium = unlimited। Mid-cycle upgrading সেই listing-এর জন্য cap অবিলম্বে remove করে। Cap per-job (account-wide নয়) এবং আপনি role re-post করলে resets হয়।',
  },
  'employer-team-multi-seat': {
    question: 'আমার company থেকে multiple recruiters একটি account share করতে পারে?',
    answer:
      'হ্যাঁ — Dashboard → Team থেকে teammates invite করুন। CV Enterprise plans multi-seat sharing অন্তর্ভুক্ত করে: invitees RECRUITER বা ADMIN team members হন এবং company-র shared CV-unlock + search-result quota pool থেকে consume করেন। Lower-tier plans (Standard, Premium, CV Lite, CV Pro) single-seat only। Owner যেকোনো সময় ownership transfer করতে পারেন বা seats revoke করতে পারেন।',
  },
  'employer-assisted-hiring': {
    question: 'Assisted Hiring কীভাবে কাজ করে এবং এর দাম কত?',
    answer:
      'Assisted Hiring-এর দাম আপনার requirement অনুযায়ী ঠিক হয়। Quote form-এ (Pricing → Assisted Hiring → Get a quote) জানান আপনি কোন roles-এর জন্য hiring করছেন: প্রতিটি role-এর vacancies, level ও salary band, location ও কাজের ধরন, এবং কবে লোক দরকার। আমাদের specialist সাধারণত 24 ঘণ্টার মধ্যে একটি custom offer পাঠান, যাতে দাম এবং প্রতিটি role-এর জন্য প্রতিশ্রুত matched candidates থাকে (কতজন, তা role-এর level ও vacancies-এর উপর নির্ভর করে: সাধারণত কতজন, তা quote form-এ দেখা যায়)। Offer-এর তারিখের আগে accept করে pay করুন, তারপর প্রতিটি role-এর brief দিন এবং call-এর সময় বেছে নিন। আমরা Hire Adda ও তার বাইরে থেকে candidates source ও screen করে Hire Adda-তে batch-এ deliver করি: প্রতিটি CV দেখুন ও download করুন, feedback দিন, সবাইকে spreadsheet-এ বা সব CV একটি ZIP-এ export করুন, এবং প্রতিটি role-এর জন্য একবার আরও candidates চাইতে পারেন। কোনো job post লাগে না। Service default হিসেবে payment থেকে 5 দিন চলে, এবং আপনার specialist তা বাড়াতে পারেন। Dashboard → Assisted Hiring-এ সব track করুন।',
  },
  'employer-urgent-badge': {
    question: 'Urgent Hiring Badge কীভাবে কাজ করে?',
    answer:
      'Premium ₹999 plan-এ available। Posting-এর সময় job-কে URGENT বা IMMEDIATE হিসাবে mark করলে, এটি listing cards-এ একটি red Urgent badge পায় + candidate searches-এ +20 ranking boost + candidate dashboards-এ Urgent jobs widget-এ প্রদর্শিত হয়। Job-এর প্রথম hire-এর সময় বা job-এর validity শেষ হওয়ার পরে badge স্বয়ংক্রিয়ভাবে remove হয়।',
  },
  'employer-verification': {
    question: 'আমার company কীভাবে verified করব?',
    answer:
      'Settings → Verification → আপনার GST certificate, PAN, এবং একটি company-domain email proof submit করুন। আমাদের team 1-2 business days-এর মধ্যে review করে। Verified companies প্রতিটি job listing, company profile page, এবং recruiter outreach-এ একটি green checkmark পায় — verified listings-এ candidates trust ~40% উচ্চ application rate দেয় আমাদের data-তে।',
  },
  'employer-screening-questions': {
    question: 'আমার job-এ screening questions add করতে পারি?',
    answer:
      'হ্যাঁ — যখন একটি job post বা edit করছেন, "Screening Questions" পর্যন্ত scroll করুন এবং up to 10 custom questions (text, multiple choice, yes/no) add করুন। যেকোনোটিকে required (apply করতে answer করতে হবে) বা deal-breaker (একটি wrong answer auto-rejects) হিসাবে mark করুন। Candidates apply form-এ আপনার questions দেখেন; তাদের answers application detail page-এ প্রদর্শিত হয়।',
  },
  'employer-analytics': {
    question: 'কী analytics available?',
    answer:
      'Analytics page-এ সাতটি tab আছে: Overview (এখন আপনার team-এর কী করা দরকার), আপনার সব job পাশাপাশি (visits, applications, shortlisted, hired), applicants কত তাড়াতাড়ি উত্তর পান এবং কত দূর এগোন, CV database-এ আপনার team-এর কাজ, আপনার company page, team ও plan, এবং services। যেকোনো তারিখ বেছে নিন এবং আগের সময়ের বা এক বছর আগের সঙ্গে তুলনা করুন। একটি tab CSV-তে, বা সব tab Excel-এ download করুন। এটি প্রতিটি plan-এ আছে; team members তাঁদের role অনুযায়ী tabs দেখেন।',
  },
  'employer-edit-job': {
    question: 'Posting করার পরে job কীভাবে edit করব?',
    answer:
      'Dashboard → My Jobs খুলুন → job click করুন → "Edit"। আপনি যেকোনো সময় description, requirements, screening questions, এবং salary range update করতে পারেন। Changes একটি quick moderation re-check-এর পরে live হয় (সাধারণত একটি ঘন্টার নিচে)। প্রথম application received হওয়ার পরে critical fields (job title, type, work mode) edit করা যাবে না — পরিবর্তে, role close করুন এবং application history clarity preserve করতে একটি new post করুন।',
  },
  'employer-close-job': {
    question: 'Job listing কীভাবে early close করব?',
    answer:
      'Dashboard → My Jobs → job click করুন → "Close listing"। একটি reason বেছে নিন (Filled / Cancelled / Reposting) — আপনার hiring analytics affect করে। Closed jobs অবিলম্বে new applications গ্রহণ করা বন্ধ করে এবং 5 মিনিটের মধ্যে public search থেকে অদৃশ্য হয়ে যায়। Existing applications review এবং outreach-এর জন্য accessible থাকে। Job close করা remaining validity refund করে না।',
  },
  'employer-bulk-cv-download': {
    question: 'Bulk CV download কীভাবে কাজ করে?',
    answer:
      'Bulk download CV Enterprise-এর অংশ। Find Candidates বা আপনার saved candidates-এ যাদের চান তাদের tick করুন এবং যে bar দেখা যায় সেটি ব্যবহার করুন: "Export Resumes" 100 পর্যন্ত resumes একটি ZIP-এ পাঠায়, আর "Export" 1,000 পর্যন্ত profiles একটি spreadsheet (XLSX)-এ। দুটোই background-এ তৈরি হয় এবং email-এ একটি download link হিসেবে পাঠানো হয়, যা 7 দিন কাজ করে। Export করতে কোনো CV unlock খরচ হয় না। তবে resume-এ contact details থাকে, তাই resume export-এর প্রত্যেক candidate-কে আগে থেকে unlocked হতে হবে, আপনার কোনো open job-এ apply করে থাকতে হবে, বা Assisted Hiring-এর মাধ্যমে আপনার কাছে এসে থাকতে হবে; একই bar-এ "Unlock" বাকিদের unlock করে, প্রত্যেকের জন্য আপনার plan থেকে 1 CV unlock। Spreadsheet-এ যাদের আপনি unlock করেননি, তাদের email ও phone-এর জায়গায় "Locked" দেখায়। যাদের resume file-এ নেই তারা ZIP-এ থাকে না, এবং email-এ বলা থাকে কতজন বাদ গেছে। প্রতিটি export audit-এর জন্য logged।',
  },
  'employer-application-export': {
    question: 'আমি কি আমার applications Excel / CSV-তে export করতে পারি?',
    answer:
      'হ্যাঁ — Dashboard → Applications → আপনার scope-এ Filter (job, status, date range দ্বারা) → "Export as CSV"। Export-এ candidate name, contact (শুধুমাত্র unlocked candidates-এর জন্য), application status, applied-on date, screening answers, এবং shortlist notes রয়েছে। PII masked যদি না contact unlock করা হয়। Quota abuse রোধ করতে exports per day 5-এ rate-limited।',
  },
  'employer-team-roles': {
    question: 'Team roles-এর কী permissions আছে?',
    answer:
      'তিনটি roles: OWNER (full access সহ billing + transferring ownership), ADMIN (jobs, applications, team invites manage করুন, কিন্তু billing change করতে পারে না বা company account close করতে পারে না), RECRUITER (CVs search, applicants shortlist, company account-এ jobs post করতে পারে, কিন্তু team members invite করতে পারে না)। সমস্ত roles company-র CV-unlock + search-result quota pool share করে। Team & roles Dashboard → Team থেকে managed।',
  },
  'employer-vendor-find': {
    question: 'আমি কীভাবে recruitment partner / vendor খুঁজব?',
    answer:
      '/vendors (public directory) ভিজিট করুন এবং specialisation, location, industry, team size, এবং verification status দ্বারা filter করুন। যেকোনো vendor-এ click করুন তাদের full profile + past placements-এর জন্য। Role details share করতে "Send hiring requirement" ব্যবহার করুন — vendor এটি তাদের lead inbox-এ দেখেন এবং সাধারণত 24 ঘন্টার মধ্যে আপনাকে contact করেন। Sharing a requirement বিনামূল্যে; আপনি vendor-এর সাথে directly একটি contract sign করলেই pay করেন (no platform fee)।',
  },
  'employer-vendor-marketplace': {
    question: 'Recruitment agencies কি আমার company-র সাথে যোগাযোগ করতে পারে?',
    answer:
      'হ্যাঁ, যদি না আপনি এটি বন্ধ করেন। Vendor Connect-এর recruitment agencies তাদের employer marketplace-এ আপনার company খুঁজে পেতে পারে, যেখানে আপনার company-র নাম, logo, industry, location, size, website, একটি ছোট পরিচিতি এবং আপনার open jobs দেখা যায়। কোনো agency আপনার company-র জন্য একটি employer connect খরচ না করা পর্যন্ত আপনার contact person, email এবং phone লুকানো থাকে, এবং শুধুমাত্র verified company ও vendor profile থাকা agencies তা পারে। প্রতিবার এমন হলে agency-র profile-এর link সহ আপনাকে জানানো হয়। Marketplace ছাড়তে Company Profile → Contact খুলুন এবং "Let recruitment vendors find and contact your company" বন্ধ করুন।',
  },
  'employer-multi-location': {
    question: 'আমি কি multiple locations-এ একটি job post করতে পারি?',
    answer:
      'হ্যাঁ, paid plans-এ only — Free plan job-প্রতি 1 location-এ caps। Standard, Premium, এবং CV Enterprise একই listing-এ additional locations অনুমতি দেয় (no per-location cap), তাই Bengaluru, Mumbai, এবং Pune-এ offices সহ একটি single role 3টি separate posts-এর প্রয়োজন ছাড়াই তিনটি city searches-এ প্রদর্শিত হয়। Location-specific applicants flagged। Post-job form-এ "Job locations" এর অধীনে additional locations যোগ করুন।',
  },
  'vendor-what-is': {
    question: 'Vendor Connect কী এবং কাদের জন্য?',
    answer:
      'Vendor Connect recruitment agencies, staffing partners, এবং independent recruiters-দের জন্য — যারা multiple client companies-এর পক্ষে candidates source করেন। Employer হিসাবে register করুন (বা আপনার existing employer account-এ sign in করুন) এবং employer pricing page থেকে প্রতি 15 দিনে ₹499 (auto-renewed)-এ Vendor Connect subscribe করুন। /employer/vendor/employers-এ employer marketplace-এ আপনি Hire Adda-র প্রতিটি employer দেখতে পারেন, এবং প্রতিটি 15-দিনের cycle-এ 30 employer connects পান: একটি connect একজন employer-এর contact details চিরকালের জন্য unlock করে। আপনার company verified এবং vendor profile live হওয়ার পরে, আপনি আমাদের public Vendor Directory-তে listed হন এবং আপনার specialisations-এর সাথে match করা companies থেকে routed hiring leads পান। সবকিছু /employer/vendor-এর vendor hub-এ, এবং আপনি যেকোনো সময় cancel করতে পারেন।',
  },
  'vendor-receive-leads': {
    question: 'আমি কীভাবে hiring leads পাব?',
    answer:
      'দুটি উপায়। আপনার কাছে আসা leads: /employer/vendor/profile-এ আপনার vendor profile-এ specialisations (যেমন IT, BFSI, healthcare), service locations এবং industries set করুন। যখন companies "Find Recruitment Partners" search করে আপনার সাথে match করা criteria দিয়ে, আপনি directory-তে দেখা যান এবং তারা আপনাকে directly একটি hiring requirement পাঠাতে পারে। এটি full role details এবং তাদের contact info সহ /employer/vendor/leads-এ আপনার lead inbox-এ আসে, এবং কোনো connect লাগে না। যে employers-দের কাছে আপনি নিজে যান: /employer/vendor/employers-এ employer marketplace-এ Hire Adda-র প্রতিটি employer আছে, hiring করুক বা না করুক, এবং /employer/vendor/jobs-এ job board তাদের open roles দেখায়। একজন employer-এর contact person, email এবং phone unlock করতে একটি employer connect খরচ করুন; এটি unlocked থাকে, তাই তাদের অন্য jobs-এ আর কিছু লাগে না।',
  },
  'vendor-employer-connects': {
    question: 'Employer connects কী?',
    answer:
      'Employer connects হলো সেই credits যা দিয়ে Vendor Connect-এ employers unlock হয়। /employer/vendor/employers-এ employer marketplace-এ Hire Adda-র প্রতিটি employer দেখা যায়, কিন্তু আপনি connect না করা পর্যন্ত তাদের contact person, email এবং phone লুকানো থাকে। একটি connect একজন employer-কে চিরকালের জন্য unlock করে: marketplace থেকে বা job board-এ তাদের যেকোনো job থেকে আবার খুললে কিছু লাগে না। প্রতিটি 15-দিনের cycle-এ 30 connects পাওয়া যায়। অব্যবহৃত connects cycle শেষে lapse হয়, carry over হয় না, এবং বাকি সংখ্যা marketplace, job board এবং Billing → Credits-এ দেখা যায়। Email বা phone ছাড়া কোনো employer-এর জন্য কখনো connect খরচ হয় না। Connect করতে verified company এবং vendor profile দরকার, এবং employer-কে জানানো হয় কোন agency connect করেছে।',
  },
  'vendor-priority-leads': {
    question: 'Priority Access to New Leads কীভাবে কাজ করে?',
    answer:
      'Vendor Connect subscribers company দেখা matching score-এ +5 ranking bonus পান, তাই আপনি তাদের preview list-এ candidate vendors-এ higher প্রদর্শিত হন। Priority overlap quality (skills + location + industry) দ্বারা ordered, তাই একটি perfect-match basic vendor একটি unrelated priority vendor-এর উপরে rank করে। Leads exclusive নয় — multiple vendors একই role-এর জন্য contact করা যেতে পারে।',
  },
  'vendor-public-listing': {
    question: 'আমার agency profile কোথায় public-ভাবে দেখানো হয়?',
    answer:
      'যেসব active subscribers-এর company verified, তারা public /vendors directory-তে প্রদর্শিত হন (যে কেউ browse করতে পারে, Google indexed) /vendors/{slug}-এ একটি dedicated profile page সহ আপনার specialisations, locations, team size, এবং (ঐচ্ছিকভাবে) testimonials দেখাচ্ছে। Employer Dashboard → Vendor → Business Profile থেকে আপনার public profile edit করুন — আমাদের content moderation review-এর পরে পরিবর্তনগুলি minutes-এর মধ্যে live হয়।',
  },
  'vendor-cancel': {
    question: 'Vendor Connect কীভাবে cancel করব?',
    answer:
      'Billing → Subscriptions → Vendor Connect → "Cancel auto-renew" খুলুন। আপনি যে 15-দিনের cycle-এর জন্য pay করেছেন তার শেষ পর্যন্ত আপনার access continues এবং তারপর lapses — আপনি new leads receive করা বন্ধ করেন, এবং অব্যবহৃত employer connects-ও সাথে lapse হয় (এগুলো কখনো carry over হয় না)। যে employers-দের সাথে আপনি connect করেছেন তারা connected থাকে, তাই resubscribe করলে নতুন connect ছাড়াই তাদের contact details ফিরে আসে। Subscriptions-এর মধ্যে আপনার profile data এবং history preserved থাকে।',
  },
  'vendor-onboarding': {
    question: 'Vendor onboarding process দেখতে কেমন?',
    answer:
      'Employer হিসাবে register করুন (বা আপনার existing employer account-এ sign in করুন) → /employer/verification-এ আপনার company verify করুন (সাধারণত 2 দিনের মধ্যে সিদ্ধান্ত) → employer pricing page থেকে Vendor Connect (প্রতি 15 দিনে ₹499) subscribe করুন → /employer/vendor/profile-এ vendor profile complete করুন (specialisations, service locations, industries, team size)। Vendor profile publicly listed হয়, তাই শুধুমাত্র verified companies এটি তৈরি করতে পারে, এবং employers-এর সাথে connect করতে দুটোই দরকার। Profile live হলে আপনি public /vendors directory-তে appear হন, /employer/vendor/leads-এ routed leads পাওয়া শুরু করেন, এবং /employer/vendor/employers-এর marketplace থেকে employers-এর সাথে connect করতে পারেন। Subscription cancel না করেই /employer/vendor থেকে যেকোনো সময় listing pause করতে পারেন।',
  },
  'vendor-multiple-clients': {
    question: 'আমি কি multiple client companies-কে serve করতে পারি?',
    answer:
      'হ্যাঁ — Vendor Connect কোন exclusivity restrictions দেয় না। বর্তমানে serve করা যত client companies (অনুমতি সহ) আপনার public profile-এ list করুন; আপনি যত বেশি showcase করতে পারেন, directory searches-এ আপনার trust signal তত higher। আমরা route করা leads exclusive নয় — multiple vendors একই role-এর জন্য contacted হতে পারে।',
  },
  'vendor-share-candidates': {
    question: 'আমাকে কি আমার candidates-এর contact details Hire Adda-র সাথে share করতে হবে?',
    answer:
      'না — Vendor Connect একটি lead-gen + listing service, candidate-data marketplace নয়। আপনার candidate database আপনারই থাকে। একবার একটি company আপনাকে একটি lead পাঠালে, আপনি তাদের off-platform (email, phone, আপনার CRM) contact করেন এবং নিজের pool থেকে candidates place করেন। Hire Adda আমাদের মাধ্যমে আপনি করা successful hires থেকে placement fee বা commission নেয় না।',
  },
  'vendor-rating': {
    question: 'Vendors কি clients দ্বারা rated হয়?',
    answer:
      'হ্যাঁ — একটি lead concludes হওয়ার পরে (hire successful, role cancelled, বা 90 days elapsed), company একটি private 1-5 rating + ঐচ্ছিক written feedback রাখতে পারে। আপনার average rating + total reviews 5+ ratings হওয়ার পরে আপনার public profile-এ প্রদর্শিত হয় (noisy single-review averages এড়াতে)। Below-3-star ratings আপনাকে একটি private explanation দেয়; আপনি support-এর মাধ্যমে factually wrong reviews dispute করতে পারেন।',
  },
  'billing-gst': {
    question: 'মূল্যে কি GST অন্তর্ভুক্ত?',
    answer:
      'হ্যাঁ — তালিকাভুক্ত সমস্ত প্ল্যান 18% GST অন্তর্ভুক্ত। পেমেন্টের পরে HSN কোড 998314 সহ একটি ট্যাক্স ইনভয়েস স্বয়ংক্রিয়ভাবে তৈরি হয় এবং আপনার ইমেইল করা হয়। ইনভয়েসগুলি Billing → Invoices থেকে যেকোনো সময় PDF হিসাবে ডাউনলোড করা যেতে পারে। Input tax credit-এর জন্য চেকআউটে "Get a GST invoice" বেছে নিন এবং আপনার কোম্পানির GSTIN যোগ করুন — ইনভয়েসে আপনার GSTIN থাকবে। রিফান্ড হলে ইনভয়েসের বিপরীতে একটি credit note জারি হয়।',
  },
  'billing-payment-methods': {
    question: 'আপনি কোন পেমেন্ট পদ্ধতি গ্রহণ করেন?',
    answer:
      'UPI (Google Pay / PhonePe / Paytm / BHIM / যেকোনো UPI অ্যাপ), সমস্ত প্রধান ক্রেডিট এবং ডেবিট কার্ড (Visa, Mastercard, RuPay, Amex), 50+ ভারতীয় ব্যাংক থেকে নেটব্যাঙ্কিং, মোবাইল ওয়ালেট (Paytm, MobiKwik, Freecharge), এবং ₹3,000-এর উপরে কার্ডে EMI। নন-INR মুদ্রার জন্য আন্তর্জাতিক কার্ডগুলি কাজ করে (auto-FX)। পেমেন্টগুলি Razorpay দ্বারা প্রক্রিয়া করা হয় — আমরা কার্ডের বিবরণ সংরক্ষণ করি না।',
  },
  'billing-cancel-refund': {
    question: 'কেনার পরে কি আমি একটি প্ল্যান বাতিল করে রিফান্ড পেতে পারি?',
    answer:
      'আপনি যদি কোনো কোটা ব্যবহার না করে থাকেন তাহলে কেনার 2 দিনের মধ্যে রিফান্ড অনুরোধ করতে পারেন (কোনো CV unlock নেই, paid plan-এ কোনো job post নেই, Assisted Hiring call শিডিউল করা হয়নি)। 2 দিনের পরে বা ব্যবহারের পরে প্ল্যানগুলি অ-ফেরতযোগ্য কিন্তু ভবিষ্যতের চার্জ বন্ধ করতে আপনি যেকোনো সময় auto-renew বাতিল করতে পারেন এবং বৈধতা শেষ না হওয়া পর্যন্ত প্ল্যান ব্যবহার চালিয়ে যেতে পারেন। সম্পূর্ণ শর্তাবলীর জন্য Refund Policy দেখুন।',
  },
  'billing-recurring': {
    question: 'আপনি কি recurring payments support করেন?',
    answer:
      'হ্যাঁ — Vendor Connect (প্রতি 15 দিনে ₹499) Razorpay eMandate (cards) বা UPI AutoPay (UPI)-এর মাধ্যমে প্রতি 15 দিনে auto-renew হয়। অন্যান্য plans একই window-তে optional auto-renew support করে। Billing → Subscriptions থেকে যেকোনো সময় auto-renew cancel করুন; cancellation ভবিষ্যতের charges অবিলম্বে বন্ধ করে এবং current cycle শেষ হওয়া পর্যন্ত access continues।',
  },
  'billing-upgrade-mid-cycle': {
    question: 'Mid-cycle upgrades কীভাবে কাজ করে?',
    answer:
      'আমরা remaining validity এবং unused quota-এর উপর ভিত্তি করে আপনার current plan থেকে pro-rated credits compute করি, তারপর সেগুলি new plan price থেকে deduct করি — আপনি শুধুমাত্র difference pay করেন। Unused CV unlocks new plan-এ carry forward (per-plan cap অনুযায়ী)। In flight job posts তাদের original validity-তে continue করে; new posts upgraded plan-এর settings ব্যবহার করে। Upgrades instantly activate; downgrades-এর জন্য refunds supported নয়।',
  },
  'billing-quote-enterprise': {
    question: 'CV Enterprise-এর জন্য একটি custom quote কীভাবে পাব?',
    answer:
      'CV Enterprise card-এ "Contact Sales" click করুন বা /billing/quote ভিজিট করুন। আপনার team size, expected CV unlock volume, এবং যেকোনো compliance requirements (DPDP, custom MSA, on-prem deployment) পূরণ করুন। আমাদের sales team 1 business day-এর মধ্যে একটি tailored proposal সহ respond করে। Custom plans সাধারণত custom search quota, multi-seat sharing, bulk CV download, dedicated CSM, এবং SLA-backed dedicated support অন্তর্ভুক্ত করে।',
  },
  'billing-currency-fx': {
    question: 'আমি কি INR ছাড়া অন্য currency-তে pay করতে পারি?',
    answer:
      'হ্যাঁ — আন্তর্জাতিক কার্ডগুলি Razorpay-এর FX engine-এর মাধ্যমে auto-converted। Page default-এ INR pricing দেখায়; checkout-এ আপনি visualisation-এর জন্য displayed currency (USD / EUR / GBP / SGD / AED) switch করতে পারেন, কিন্তু আপনার card-এ charge সর্বদা INR-এ, bank-এর standard FX rate applied। GST শুধুমাত্র Indian customers-দের জন্য প্রযোজ্য; international invoices zero-GST।',
  },
  'billing-failed-payment': {
    question: 'আমার payment fail হয়েছে — পরে কী হবে?',
    answer:
      'One-time plans-এর জন্য, আপনি Billing → Orders → "Resume Payment" থেকে অবিলম্বে retry করতে পারেন (link 24 hours valid)। Auto-renewed subscriptions-এর জন্য, আমরা 7 days-এ 4 বার automatically retry করি; প্রতিটি failed attempt-এর পরে আপনি একটি retry link সহ একটি email পান। 4 failures-এর পরে subscription grace mode-এ enters (3 more days access) এবং অবশেষে lapses। Resume করতে যেকোনো সময় payment method update করুন।',
  },
  'billing-invoice-gstin': {
    question: 'Input tax credit-এর জন্য আমি কি invoices-এ আমার company GSTIN add করতে পারি?',
    answer:
      'হ্যাঁ — checkout-এ "Get a GST invoice" বেছে নিন এবং আপনার GSTIN, যে legal name-এ সেটি registered এবং registered address বেছে নিন বা যোগ করুন (এগুলি Billing → Payment Methods → Billing addresses-এ সেভ থাকে)। তখন invoice-এ আপনার GSTIN থাকবে: Punjab-এর বাইরের GSTIN-এ IGST, Punjab-এ CGST + SGST। Vendor Connect subscription-এর প্রতিটি renewal invoice-এও এটি থাকবে। পুরনো invoice-এর জন্য Billing → Invoices-এ সেটি খুলে "Request a GST invoice" বেছে নিন: আমরা credit note দিয়ে সেটি বাতিল করে আপনার GSTIN সহ নতুন invoice জারি করি, সাধারণত এক কর্মদিবসের মধ্যে। GST নিয়ম অনুযায়ী এটি invoice-এর financial year-এর পরের 30 নভেম্বর পর্যন্ত করা যায়। Standard ITC rules apply — eligibility-র জন্য আপনার CA-এর সাথে consult করুন।',
  },
  'billing-promo-coupon': {
    question: 'Promo / coupon code কীভাবে apply করব?',
    answer:
      'Checkout page-এ "Have a coupon code?" click করুন এবং code enter করুন। আমরা plan এবং আপনার account-এর জন্য validate করি (কিছু codes first-time-only বা audience-specific) এবং payment-এর আগে discounted total দেখাই। Referrals বা partner offers থেকে codes তাদের link click করার সময় auto-apply হয়। আপনি carry-forward credits-এর সাথে একটি coupon stack করতে পারেন কিন্তু অন্য coupon-এর সাথে নয়।',
  },
  'billing-tax-invoice-download': {
    question: 'একটি tax invoice কীভাবে download করব?',
    answer:
      'Billing → Invoices খুলুন → যেকোনো invoice click করুন → "Download PDF"। Invoices GST-compliant, HSN code 998314 অন্তর্ভুক্ত, আপনার billing address (এবং GSTIN যদি added), এবং আপনার records-এর জন্য একটি unique invoice number। একই invoice payment-এর সময় auto-emailed-ও। PDFs digitally signed তাই tamper-evident এবং accounting-এর জন্য proof হিসাবে গ্রহণযোগ্য।',
  },
  'billing-payment-history': {
    question: 'আমার payment history কোথায় দেখতে পাব?',
    answer:
      'Billing → Orders প্রতিটি transaction (paid / failed / refunded) timestamp, amount, plan, payment method, এবং invoice + ledger entry-এর link সহ দেখায়। Status, date range, বা plan দ্বারা filter করতে পারেন। Refunds separate negative-amount entries হিসাবে appear হয়, original order-এ linked back। Accounting reconciliation-এর জন্য একই page থেকে full history CSV হিসাবে export করুন।',
  },
  'billing-receipt-vs-invoice': {
    question: 'একটি receipt এবং একটি tax invoice-এর মধ্যে পার্থক্য কী?',
    answer:
      'একটি receipt confirm করে যে payment received হয়েছে (Razorpay দ্বারা success-এ অবিলম্বে issued)। একটি tax invoice tax purposes-এর জন্য sale দেখানো একটি GST-compliant document — input tax credit claims এবং accounting-এর জন্য required। Hire Adda প্রতিটি paid order-এর জন্য BOTH generate করে: receipt Razorpay confirmation email-এ, tax invoice server-side generated এবং minutes-এর মধ্যে emailed + সর্বদা Billing → Invoices-এ available।',
  },
  'billing-checkout-time': {
    question: 'Checkout কখনো কখনো long time নেয় কেন?',
    answer:
      'Checkout একটি Razorpay order create করে, আপনার account history-এর বিরুদ্ধে একটি fraud check run করে (new accounts extra scrutiny পায়), এবং entitlement quota reserve করে — সাধারণত <2 seconds। যদি এটি বেশি সময় নেয়, bank বা UPI app redirect-এ slow হতে পারে। Checkout >30 seconds stuck হলে, page refresh করুন (আপনার order preserved) এবং Billing → Orders থেকে "Resume payment" click করুন। Recurring failures একটি bank flag indicate করতে পারে।',
  },
};

export const FAQS_BN: FaqEntry[] = FAQS_EN.map((entry) => {
  const t = BN_TRANSLATIONS[entry.id];
  return t ? { ...entry, question: t.question, answer: t.answer } : entry;
});
