/**
 * Routes that change data and are not audited, each with why (6 Nov 2026).
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Every POST, PUT, PATCH and DELETE route writes an audit entry (`audit()`
 * in its chain, middleware/audit.ts) unless it is listed here: UI state, a
 * person's own conveniences, previews and checks that change nothing, and
 * upkeep so frequent that the action it serves is audited instead. The guard
 * test (audit/__tests__/routes.test.ts) fails on a data-changing route that
 * is neither, and on an entry here that no longer names one.
 *
 * Keyed by the file under routes/, then 'METHOD path' as the router declares it.
 */
export const ROUTE_EXEMPTIONS: Record<string, Record<string, string>> = {
  'candidate.routes.ts': {
    'POST /me/resume/preview':
      "Renders the candidate's own resume as HTML for the resume builder's live preview; changes nothing",
    'POST /me/resume/gallery':
      "Renders the candidate's own resume in every template for the builder's gallery; changes nothing",
    'PUT /me/resume/designs/:id':
      "The resume builder saves a candidate's design choices (colour, fonts, sections) a moment after each change; creating and deleting versions and making PDFs are audited",
  },
  'admin.routes.ts': {
    'POST /locks': 'Edit lock taken while an admin has a record open; the edit itself is audited',
    'POST /locks/heartbeat': 'Edit lock heartbeat, every few seconds while a record is open',
    'POST /locks/release': 'Edit lock let go on leaving a record; the edit itself is audited',
    'POST /locks/batch':
      'Reads the lock state of a list of records (POST for the list); changes nothing',
    'POST /email-templates/preview': 'Renders a template preview; changes and sends nothing',
  },
  'alertmanager.routes.ts': {
    'POST /':
      "Alertmanager's in-cluster webhook: counted in the hourly webhook summary (WEBHOOKS_SUMMARY); the alerts are kept by the monitoring stack",
  },
  'agent-events.routes.ts': {
    'POST /':
      "The website's own server sending its batches of AI agent events (in the cluster, with its server mark): they are the AI agents dashboard's data, kept 90 days, not actions anyone took",
  },
  'auth.routes.ts': {
    'PUT /me/ui-preferences':
      "Display preferences (theme, layout) kept for the person's own screens",
    'POST /refresh-token':
      'Token refresh, every few minutes per open tab: the session it renews is in the session list, and signing in and out is audited',
  },
  'company-identity.routes.ts': {
    'POST /check':
      'Looks a company up by name or GSTIN before joining or creating it; changes nothing',
  },
  'contact.routes.ts': {
    'PATCH /:id/read': 'Marks a contact message read in the staff inbox',
  },
  'coupon.routes.ts': {
    'POST /validate':
      'Checks a coupon code at checkout (POST for the basket); changes nothing, using it is audited with the order',
  },
  'draft.routes.ts': {
    'POST /': 'Form drafts saved while typing; what is finally submitted is audited',
    'DELETE /:id': 'Form draft cleared after submitting or discarding it',
  },
  'notification.routes.ts': {
    'PATCH /read-all': "Marks the person's own notifications read",
    'PATCH /:id/read': "Marks one of the person's own notifications read",
  },
  'public.routes.ts': {
    'POST /jobs/landing-counts':
      'Counts jobs for a list of landing pages (POST for the list); changes nothing',
    'POST /search-history': "The person's own recent searches, kept for suggestions",
    'DELETE /search-history/:id': "Removes one of the person's own recent searches",
    'POST /search-history/migrate':
      "Moves a visitor's recent searches to their account on signing in",
    'POST /search-events':
      'Search insights telemetry: a page of results shown, a result opened, a relevance answer (always 202; counted, not audited)',
    'POST /job-shares':
      'Job share telemetry: a link shared, a shared link opened, a sign-in after one (always 202; counted, not audited)',
    'POST /track':
      "Conversion tracking: the pages' funnel steps, form events, clicks and conversions (always 202; counted, not audited)",
  },
  'recommendation.routes.ts': {
    'POST /jobs/:jobId/dismiss': "Hides a suggested job from the person's own suggestions",
    'PUT /priorities':
      "The candidate's own ranking priorities: the order of their own lists, never a score",
    'POST /employer/job-coach': 'Scores a job still being written for the coach; saves nothing',
  },
  'public-community.routes.ts': {
    'POST /live': "Reads posts' counts and what this browser chose; saves nothing",
    'POST /actions/:id/reaction': "A visitor's Useful or Not useful, with no account",
    'POST /actions/:id/vote': "A visitor's vote in a poll, with no account",
    'POST /actions/:id/contact': "Shows a visitor a post's contact details, and counts it",
    'POST /actions/:id/share': "Counts a visitor's shared link, with no account",
    'POST /actions/:id/report':
      "A visitor's report of a post, with no account; what staff do about it is audited",
    'POST /opened': 'Counts a shared link being opened',
    'POST /feedback': 'An answer to "How useful is this feed?", with nothing about the visitor',
    'POST /events': 'Counts views and clicks on community posts',
  },
  'report.routes.ts': {
    'POST /preview': "Previews a report's first rows; generating the report is audited",
  },
  'search.routes.ts': {
    'POST /history': "The person's own recent searches, kept for suggestions",
    'DELETE /history': "Clears the person's own recent searches",
    'POST /field-history/:field': 'Recent values typed in a search field, kept for suggestions',
    'DELETE /field-history/:field': 'Clears recent values typed in a search field',
  },
  'super-admin-assisted-hiring.routes.ts': {
    'POST /:id/deliver/preview': 'Previews the delivery email; sending it is audited',
  },
  'super-admin-community.routes.ts': {
    'POST /posts/preview': 'Draws a community post still being written; saves nothing',
    'POST /posts/check': 'Checks a community post still being written; saves nothing',
    'POST /smart-fill': 'Reads a pasted message for the community post form; saves nothing',
    'PUT /posts/:id/autosave':
      'Keeps a draft, or the unsaved edits to another post, while someone types; visitors never see them, and saving, updating and publishing are audited',
    'POST /schedule/plan':
      'Works out times for several posts to show before scheduling them; saves nothing',
    'POST /media/uploads':
      'Gets an address to send a video, audio clip or file to; the upload itself is audited once it has been sent',
    'POST /batches': 'Starts an empty Bulk Post batch; posting one is audited',
    'PATCH /batches/:id': 'Renames a Bulk Post batch; visitors never see its name',
    'POST /batches/:id/files': 'Reads a file for a Bulk Post batch; nothing is posted yet',
    'POST /batches/:id/text': 'Adds pasted text to a Bulk Post batch; nothing is posted yet',
    'PATCH /batches/:id/pictures':
      'Adds or removes a Bulk Post batch’s pictures; each upload is audited, and nothing is posted yet',
    'PUT /batches/:id/sources/:sourceId/setup':
      'Sets how a Bulk Post file becomes posts; nothing is posted yet',
    'DELETE /batches/:id/sources/:sourceId':
      'Takes a file out of a Bulk Post batch that hasn’t been posted',
    'POST /batches/:id/read': 'Makes a Bulk Post batch’s posts to check; nothing is posted yet',
    'POST /batches/:id/back': 'Goes back to a Bulk Post batch’s files; nothing has been posted',
    'POST /batches/:id/items/select': 'Ticks a Bulk Post batch’s posts; posting them is audited',
    'PUT /batches/:id/items/:itemId':
      'Changes a Bulk Post post before it’s posted; posting it is audited',
    'POST /batches/:id/plan':
      'Works out when a Bulk Post batch’s posts would go out; saves nothing',
    'POST /batches/:id/again': 'Opens a Bulk Post batch again; posting the rest of it is audited',
  },
  'super-admin-email.routes.ts': {
    'POST /templates/preview': 'Renders a template preview; changes and sends nothing',
    'POST /templates/lint': 'Checks a template for problems; changes nothing',
    'POST /templates/plain-text':
      "Works out a template's plain-text version for the editor; changes nothing",
    'POST /threads/:id/read': 'Marks a mail thread read for the staff member',
    'POST /threads/:id/snooze': 'Snoozes a mail thread in the staff inbox',
    'POST /mailbox/accounts/test':
      "Tests a mailbox's connection settings before saving; changes nothing (saving is audited)",
    'POST /mailbox/accounts/:id/test': "Tests a saved mailbox's connection; changes nothing",
    'POST /mailbox/accounts/:id/flags': 'Read and starred marks on mailbox messages',
    'POST /mailbox/accounts/:id/draft': 'Mailbox draft saved while typing; sending is audited',
  },
  'super-admin-external-jobs.routes.ts': {
    'POST /rules/mapping/test': 'Tries a mapping rule on sample text; changes nothing',
  },
  'super-admin-whatsapp.routes.ts': {
    'POST /conversations/:id/typing':
      'The "typing…" signal a customer sees while an agent writes, sent every few seconds; the reply itself is audited',
    'POST /campaigns/preview-audience':
      'Counts the audience and cost of a campaign not saved yet (POST for the filters); changes and sends nothing',
    'PATCH /routing/agents/me':
      'An agent switching their own availability (online, away, offline) for chat routing, many times a day like a presence signal; a manager changing someone else is audited',
    'POST /bot-flows/:id/simulate':
      'Plays sample replies through a bot flow in memory to show the path it takes; sends and saves nothing',
    'POST /groups/:id/refresh':
      "Reads a WhatsApp group again from WhatsApp (name, members, invite link) into the console's copy; changes nothing at WhatsApp",
    'POST /conversations/:id/follow-up/clear':
      'Clears the "follow up" flag a failed WhatsApp delivery left on a chat, once the customer was reached another way; changes nothing else',
    'POST /groups/:id/read':
      'Marks a group thread as seen (clears its unread count), like opening a chat; changes nothing else',
  },
  'upgrade.routes.ts': {
    'POST /preview':
      'Works out the price of an upgrade before paying; changes nothing (the upgrade is audited)',
  },
  'vendor-public.routes.ts': {
    'POST /match-preview': 'Shows which vendors a job would be sent to; changes nothing',
  },
  'webauthn.routes.ts': {
    'POST /register/options':
      'Starts adding a passkey (a one-time challenge); adding it is audited',
    'POST /login/options':
      'Starts a passkey sign-in (a one-time challenge); the sign-in is audited',
  },
};
