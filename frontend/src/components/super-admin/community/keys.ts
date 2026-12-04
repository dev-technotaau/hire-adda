/** The panel's Community data, for React Query */
export const COMMUNITY_KEYS = {
  all: ['super-admin', 'community'],
  /** Every list; add the filters for one of them */
  lists: ['super-admin', 'community', 'lists'],
  options: ['super-admin', 'community', 'options'],
  calendar: ['super-admin', 'community', 'calendar'],
  post: (id: string) => ['super-admin', 'community', 'post', id],
  history: (id: string) => ['super-admin', 'community', 'history', id],
  shareKit: (id: string) => ['super-admin', 'community', 'share-kit', id],
  /** What the post form needs: its settings and the saved publishers */
  editor: ['super-admin', 'community', 'editor'],
  publishers: ['super-admin', 'community', 'publishers'],
  settings: ['super-admin', 'community', 'settings'],
  storage: ['super-admin', 'community', 'storage'],
  reports: ['super-admin', 'community', 'reports'],
  removable: (postId: string) => ['super-admin', 'community', 'removable', postId],
  blocked: ['super-admin', 'community', 'blocked'],
  insights: ['super-admin', 'community', 'insights'],
  imports: ['super-admin', 'community', 'imports'],
} as const;
