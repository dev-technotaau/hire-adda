/**
 * What an employer or staff get about resumes in an application: whether one
 * was sent with it, and whether the profile has one, never the files'
 * addresses. They open them through the resume route, which checks who is
 * asking (sent-resume.ts). The application lists, the dashboard and the
 * answers to a status change sent the addresses until 23 Dec 2026.
 */

/** An application row on its own, as after a status change. */
export function withoutSentAddress<T extends { resumeSnapshot: string | null }>(app: T) {
  return { ...app, resumeSnapshot: app.resumeSnapshot ? true : null };
}

/** An application with its candidate's profile. */
export function withoutResumeAddresses<
  T extends {
    resumeSnapshot: string | null;
    candidate: { resume: string | null; generatedResumeUrl: string | null };
  },
>(app: T) {
  return {
    ...withoutSentAddress(app),
    candidate: {
      ...app.candidate,
      resume: app.candidate.resume ? true : null,
      generatedResumeUrl: app.candidate.generatedResumeUrl ? true : null,
    },
  };
}
