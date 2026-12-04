import { anonymousState } from './anonymous-profile.service';
import { stageFeatureOn } from './stage-settings.service';

/**
 * What a candidate's menus show besides the links everyone has (30 Nov 2026):
 * the pages that are only for some candidates, mostly by career stage
 * (docs/candidate-career-stage/STAGE-FEATURES.md). One small answer for the
 * sidebar, the mobile menu and the command palette. Each page checks its own
 * rule again.
 */
export interface CandidateMenu {
  /**
   * Requests to Connect, the anonymous profile's (EP4): for experienced
   * candidates, and anyone who has it on or has requests
   */
  connectRequests: boolean;
  /** Interview Prep, for a first job (FP4): for freshers, while the site offers it */
  interviewPrep: boolean;
}

export async function candidateMenu(userId: string): Promise<CandidateMenu> {
  const [anonymous, interviewPrepOn] = await Promise.all([
    anonymousState(userId),
    stageFeatureOn('interviewPrep'),
  ]);
  return {
    connectRequests: anonymous.showRequests,
    interviewPrep: interviewPrepOn && !anonymous.experienced,
  };
}
