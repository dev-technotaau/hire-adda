/**
 * Personal data in session recordings and heatmaps (12 Nov 2026).
 *
 * Microsoft Clarity, Contentsquare and PostHog record what the page shows.
 * Each already hides what people type into fields; text the page itself shows
 * (a candidate's name and phone number on an employer's screen, an address,
 * a message) is recorded as shown unless the element is marked. Spread this on
 * any element whose text is personal data, and the three tools record a
 * placeholder for it and everything inside it, while still showing clicks,
 * scrolling and layout:
 *
 *   <div {...PRIVATE}>…</div>
 *
 * Every signed-in dashboard's content is marked whole (DashboardLayout), as
 * are the header's account menu, the onboarding wizards, the company claim
 * form, and the recruiter and vendor contact details on public pages.
 */
export const PRIVATE = {
  /** Microsoft Clarity */
  'data-clarity-mask': 'True',
  /** Contentsquare */
  'data-cs-mask': '',
  /** PostHog (`maskTextSelector` in components/analytics/PostHog.tsx) */
  'data-private': '',
} as const;
