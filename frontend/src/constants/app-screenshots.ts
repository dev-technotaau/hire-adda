/**
 * Pictures of the app: what a phone or computer shows before it installs Hire
 * Adda (app/manifest.ts), and part of the site's structured data
 * (lib/json-ld.ts). They are the site's real pages with invented people, jobs
 * and companies; how they are made is in PWA_ASSETS_GUIDE.md.
 *
 * The best first: Chrome shows the first eight on a computer and the first five
 * on a phone. Everything of one form has one size, as Chrome asks.
 */
export type ScreenshotForm = 'wide' | 'narrow';

export const SCREENSHOT_SIZES: Record<ScreenshotForm, `${number}x${number}`> = {
  wide: '1920x1080',
  narrow: '780x1688',
};

export interface AppScreenshot {
  src: `/screenshots/${string}.png`;
  form: ScreenshotForm;
  /** Read out by screen readers, and shown by some app stores */
  label: string;
}

const shot = (name: string, form: ScreenshotForm, label: string): AppScreenshot => ({
  src: `/screenshots/${name}.png`,
  form,
  label,
});

export const APP_SCREENSHOTS: readonly AppScreenshot[] = [
  shot('home-desktop', 'wide', 'Search jobs across India from the home page'),
  shot('jobs-desktop', 'wide', 'Jobs ranked by how well they match your profile'),
  shot('job-desktop', 'wide', 'See how you match a job before you apply'),
  shot('resume-desktop', 'wide', 'Build your resume beside a live preview'),
  shot('dashboard-desktop', 'wide', 'Your whole job search at a glance'),
  shot('talent-desktop', 'wide', 'For employers: find candidates by skills and match'),
  shot('applicants-desktop', 'wide', 'For employers: applicants with their match score'),
  shot('employer-desktop', 'wide', 'For employers: see how your hiring is going'),
  shot('home-mobile', 'narrow', 'Search jobs across India from your phone'),
  shot('jobs-mobile', 'narrow', 'Jobs ranked by how well they match your profile'),
  shot('job-mobile', 'narrow', 'See how you match a job before you apply'),
  shot('applications-mobile', 'narrow', 'Follow every application you send'),
  shot('profile-mobile', 'narrow', 'A profile recruiters can trust, with a verified ID'),
  shot('resume-mobile', 'narrow', 'Build your resume on your phone'),
  shot('dashboard-mobile', 'narrow', 'Your whole job search at a glance'),
  shot('applicants-mobile', 'narrow', 'For employers: review applicants on the go'),
];
