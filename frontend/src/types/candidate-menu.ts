/**
 * What a candidate's menus show besides the links everyone has: GET
 * /candidates/me/menu (backend services/candidate-menu.service.ts). The server
 * decides, mostly by career stage; each page checks its own rule again.
 */
export interface CandidateMenu {
  /**
   * Requests to Connect, the anonymous profile's: for experienced candidates,
   * and anyone who has it on or has requests
   */
  connectRequests: boolean;
  /** Interview Prep, for a first job: for freshers, while the site offers it */
  interviewPrep: boolean;
}
