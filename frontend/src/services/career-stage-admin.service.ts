import api from '@/lib/api';

/**
 * The super admin's Career stage page (backend routes/super-admin-career-stage.routes.ts;
 * docs/candidate-career-stage/STAGE-FEATURES.md §9.2): career content drafted,
 * reviewed and approved, and the career-stage features' settings.
 */

export type CareerContentKind = 'PROJECT_BRIEF' | 'INTERVIEW_QUESTION';
export type CareerContentStatus = 'DRAFT' | 'APPROVED' | 'ARCHIVED';

export interface CareerContent {
  id: string;
  kind: CareerContentKind;
  /** The skill (a brief) or role family (a question) */
  topic: string;
  /** The project's name, or the question */
  title: string;
  /** The brief and its steps, or how to answer */
  body: string;
  /** The resume line, or why it's asked */
  extra: string | null;
  /** A project's time needed */
  note: string | null;
  sortOrder: number;
  status: CareerContentStatus;
  approvedAt: string | null;
  updatedAt: string;
}

export interface CareerContentList {
  rows: CareerContent[];
  counts: Record<CareerContentKind, Record<CareerContentStatus, number>>;
  /** Role family keys and their names */
  families: Record<string, string>;
}

export type CareerContentInput = Pick<CareerContent, 'kind' | 'topic' | 'title' | 'body'> & {
  extra?: string | null;
  note?: string | null;
  sortOrder?: number;
};

export const STAGE_FEATURE_SWITCHES = [
  'stageLists',
  'skillsCard',
  'fresherCompanies',
  'walkIns',
  'payInsights',
  'stageAlerts',
  'stageCoach',
  'projectBriefs',
  'interviewPrep',
  'anonymousProfile',
] as const;
export type StageFeatureSwitch = (typeof STAGE_FEATURE_SWITCHES)[number];

export interface StageSettings {
  enabled: Record<StageFeatureSwitch, boolean>;
  payMinJobs: number;
  cacheHours: number;
  walkInKm: number;
}

const BASE = '/super-admin/career-stage';
const data = <T>(p: Promise<{ data: { data: T } }>) => p.then((r) => r.data.data);

export const careerStageAdmin = {
  content: (q: { kind?: CareerContentKind; status?: CareerContentStatus; q?: string } = {}) =>
    data<CareerContentList>(api.get(`${BASE}/content`, { params: q })),
  create: (input: CareerContentInput) => data<CareerContent>(api.post(`${BASE}/content`, input)),
  update: (id: string, input: Partial<CareerContentInput>) =>
    data<CareerContent>(api.patch(`${BASE}/content/${id}`, input)),
  setStatus: (ids: string[], status: CareerContentStatus) =>
    data<{ changed: number }>(api.post(`${BASE}/content/status`, { ids, status })),
  remove: (id: string) => data<{ deleted: boolean }>(api.delete(`${BASE}/content/${id}`)),
  loadDrafts: () =>
    data<{ added: number; skipped: number }>(api.post(`${BASE}/content/load-drafts`)),
  settings: () => data<StageSettings>(api.get(`${BASE}/settings`)),
  saveSettings: (
    patch: { enabled?: Partial<Record<StageFeatureSwitch, boolean>> } & Partial<
      Omit<StageSettings, 'enabled'>
    >,
  ) => data<StageSettings>(api.put(`${BASE}/settings`, patch)),
};
