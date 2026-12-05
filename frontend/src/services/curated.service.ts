/**
 * Frontend client for /api/v1/public/curated.
 * Drives header mega-menu, footer mega-section, and SEO landing pages.
 */
import api from '@/lib/api';
import { CURATED_TAG } from '@/lib/cache-tags';
import { serverRenderHeaders } from '@/lib/server-api';

export type CuratedType =
  | 'JOB_CATEGORY'
  | 'JOB_DEMAND'
  | 'JOB_LOCATION'
  | 'JOB_QUALIFICATION'
  | 'JOB_DEPARTMENT'
  | 'JOB_COLLECTION'
  | 'COMPANY_CATEGORY'
  | 'COMPANY_COLLECTION';

export interface CuratedListing {
  id: string;
  slug: string;
  type: CuratedType;
  label: string;
  filterPreset: Record<string, unknown>;
  iconKey?: string | null;
  displayOrder: number;
  isFeatured: boolean;
  metaTitle?: string | null;
  metaDescription?: string | null;
  heroH1?: string | null;
  heroSubtitle?: string | null;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

interface BackendEnvelope<T> {
  status?: string;
  data: T;
}

/** What a curated link needs: its id, its address's parts and its words (lib/curated-href.ts) */
export type CuratedLink = Pick<CuratedListing, 'id' | 'slug' | 'type' | 'label'>;

/** Curated links by type, as the menu and footer endpoints group them */
export type CuratedLinks = Partial<Record<CuratedType, CuratedLink[]>>;

/**
 * The header's, footer's and homepage's curated links as the server read
 * them for a page (5 Dec 2026, lib/site-links.ts): in its HTML from the
 * start, where search engines read them, and each list's first data.
 */
export interface SiteLinks {
  /** The header menu's types, the first `MENU_LINKS_PER_TYPE` of each */
  menu: CuratedLinks;
  /** The footer's types, all of them */
  footer: CuratedLinks;
}

/** The menu's links of each type a page carries: the most any list shows (the phone menu's 12) */
export const MENU_LINKS_PER_TYPE = 12;

/** Curated rows as links only (a page carries no more than it shows), at most `perType` each */
export function slimCuratedLinks(
  groups: Partial<Record<CuratedType, CuratedListing[]>> | null | undefined,
  perType?: number,
): CuratedLinks {
  const out: CuratedLinks = {};
  for (const [type, rows] of Object.entries(groups ?? {}) as Array<
    [CuratedType, CuratedListing[] | undefined]
  >) {
    if (!Array.isArray(rows)) continue;
    out[type] = rows
      .slice(0, perType ?? rows.length)
      .map(({ id, slug, type: kind, label }) => ({ id, slug, type: kind, label }));
  }
  return out;
}

/** Links worth starting a list with: some of them; else none, and the list fetches its own */
export function someCuratedLinks(links: CuratedLinks | null | undefined): CuratedLinks | undefined {
  return links && Object.values(links).some((rows) => (rows?.length ?? 0) > 0) ? links : undefined;
}

/** Per page (null: couldn't be read), and everything there is to compare them with. */
export interface CuratedCounts {
  counts: Record<string, number | null>;
  allJobs: number | null;
  allCompanies: number | null;
}

export const curatedService = {
  async listByType(type: CuratedType, opts: { featured?: boolean; limit?: number } = {}) {
    const { data } = await api.get<BackendEnvelope<{ items: CuratedListing[] }>>(
      `/public/curated/${type}`,
      { params: { featured: opts.featured, limit: opts.limit } },
    );
    return data?.data?.items ?? [];
  },

  async getBySlug(slug: string): Promise<CuratedListing | null> {
    try {
      const { data } = await api.get<BackendEnvelope<CuratedListing>>(
        `/public/curated/by-slug/${encodeURIComponent(slug)}`,
      );
      return data?.data ?? null;
    } catch {
      return null;
    }
  },

  async menu(): Promise<Record<CuratedType, CuratedListing[]>> {
    const { data } =
      await api.get<BackendEnvelope<Record<CuratedType, CuratedListing[]>>>('/public/curated/menu');
    return data?.data ?? ({} as Record<CuratedType, CuratedListing[]>);
  },

  /** How many results each page shows, from its own saved filter. */
  async counts(slugs: string[]): Promise<CuratedCounts> {
    const { data } = await api.get<BackendEnvelope<CuratedCounts>>('/public/curated/counts', {
      params: { slugs: slugs.join(',') },
    });
    return data.data;
  },

  async footer(): Promise<Record<CuratedType, CuratedListing[]>> {
    const { data } =
      await api.get<BackendEnvelope<Record<CuratedType, CuratedListing[]>>>(
        '/public/curated/footer',
      );
    return data?.data ?? ({} as Record<CuratedType, CuratedListing[]>);
  },
};

/**
 * Server-side fetch helper for use in App Router pages with `revalidate`.
 * Goes via BACKEND_INTERNAL_URL when set (k8s server-to-server), falls
 * back to NEXT_PUBLIC_API_URL otherwise. The tag drops the menu and footer
 * from every pod's cache the moment a curated listing is edited
 * (cache-handler.cjs).
 */
export async function fetchCuratedMenu(): Promise<Record<CuratedType, CuratedListing[]>> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/curated/menu`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600, tags: [CURATED_TAG] },
    });
    if (!res.ok) return {} as Record<CuratedType, CuratedListing[]>;
    const body = await res.json();
    return body?.data ?? ({} as Record<CuratedType, CuratedListing[]>);
  } catch {
    return {} as Record<CuratedType, CuratedListing[]>;
  }
}

/** The public listing with this slug, or null: drives a landing page's heading and canonical. */
export async function fetchCuratedListing(slug: string): Promise<CuratedListing | null> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/curated/by-slug/${encodeURIComponent(slug)}`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 300, tags: [CURATED_TAG] },
    });
    if (!res.ok) return null;
    const row = (await res.json())?.data as CuratedListing | undefined;
    return row?.isPublic ? row : null;
  } catch {
    return null;
  }
}

/** Result counts for server renders; nulls throughout when they can't be read. */
export async function fetchCuratedCounts(slugs: string[]): Promise<CuratedCounts> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  const unread: CuratedCounts = { counts: {}, allJobs: null, allCompanies: null };
  try {
    const res = await fetch(
      `${apiBase}/public/curated/counts?slugs=${encodeURIComponent(slugs.join(','))}`,
      { headers: serverRenderHeaders(), next: { revalidate: 600, tags: [CURATED_TAG] } },
    );
    if (!res.ok) return unread;
    return ((await res.json())?.data as CuratedCounts | undefined) ?? unread;
  } catch {
    return unread;
  }
}

export async function fetchCuratedFooter(): Promise<Record<CuratedType, CuratedListing[]>> {
  const apiBase =
    process.env.BACKEND_INTERNAL_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000/api/v1';
  try {
    const res = await fetch(`${apiBase}/public/curated/footer`, {
      headers: serverRenderHeaders(),
      next: { revalidate: 600, tags: [CURATED_TAG] },
    });
    if (!res.ok) return {} as Record<CuratedType, CuratedListing[]>;
    const body = await res.json();
    return body?.data ?? ({} as Record<CuratedType, CuratedListing[]>);
  } catch {
    return {} as Record<CuratedType, CuratedListing[]>;
  }
}

// ==========================================================
//   Super-admin editorial CMS — /super-admin/curated-listings
// ==========================================================

export interface CuratedAdminListInput {
  type?: CuratedType;
  isPublic?: boolean;
  isFeatured?: boolean;
  q?: string;
  page?: number;
  pageSize?: number;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface CuratedAdminListResult {
  items: CuratedListing[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}

export type CuratedUpsertInput = {
  slug: string;
  type: CuratedType;
  label: string;
  filterPreset: Record<string, unknown>;
  iconKey?: string | null;
  displayOrder?: number;
  isFeatured?: boolean;
  metaTitle?: string | null;
  metaDescription?: string | null;
  heroH1?: string | null;
  heroSubtitle?: string | null;
  isPublic?: boolean;
};

export const curatedAdminService = {
  async list(input: CuratedAdminListInput = {}): Promise<CuratedAdminListResult> {
    const { data } = await api.get<BackendEnvelope<CuratedAdminListResult>>(
      '/super-admin/curated-listings',
      { params: input },
    );
    return data.data;
  },

  async getById(id: string): Promise<CuratedListing> {
    const { data } = await api.get<BackendEnvelope<CuratedListing>>(
      `/super-admin/curated-listings/${id}`,
    );
    return data.data;
  },

  async create(input: CuratedUpsertInput): Promise<CuratedListing> {
    const { data } = await api.post<BackendEnvelope<CuratedListing>>(
      '/super-admin/curated-listings',
      input,
    );
    return data.data;
  },

  async update(id: string, input: Partial<CuratedUpsertInput>): Promise<CuratedListing> {
    const { data } = await api.patch<BackendEnvelope<CuratedListing>>(
      `/super-admin/curated-listings/${id}`,
      input,
    );
    return data.data;
  },

  async remove(id: string): Promise<void> {
    await api.delete(`/super-admin/curated-listings/${id}`);
  },

  async reorder(items: Array<{ id: string; displayOrder: number }>): Promise<void> {
    await api.post('/super-admin/curated-listings/reorder', { items });
  },
};
