import api from '@/lib/api';
import { API } from '@/constants/api';
import type { ApiResponse } from '@/types/api';
import type {
  AutocompleteResult,
  PlaceLabel,
  PlaceScope,
  PlaceSuggestion,
  SuggestionItem,
  SearchHistoryItem,
  PopularSearch,
  UnifiedSuggestion,
  FieldHistoryItem,
} from '@/types/search';

export const searchService = {
  async autocomplete(
    q: string,
    type: 'jobs' | 'candidates' | 'companies' | 'all' = 'all',
    limit: number = 10,
  ): Promise<ApiResponse<{ suggestions: AutocompleteResult[] }>> {
    const res = await api.get(API.SEARCH.AUTOCOMPLETE, { params: { q, type, limit } });
    return res.data;
  },

  async suggestSkills(
    q: string,
    limit: number = 15,
  ): Promise<ApiResponse<{ suggestions: SuggestionItem[] }>> {
    const res = await api.get(API.SEARCH.SUGGEST_SKILLS, { params: { q, limit } });
    return res.data;
  },

  /** The skills jobs with this title ask for most (job posting; a candidate's role). */
  async skillsForTitle(
    q: string,
    limit: number = 20,
  ): Promise<ApiResponse<{ suggestions: SuggestionItem[] }>> {
    const res = await api.get(API.SEARCH.SUGGEST_SKILLS_FOR_TITLE, { params: { q, limit } });
    return res.data;
  },

  /** The approved roles a job title names (the Roles list, as admins keep it). */
  async rolesForTitle(
    q: string,
    limit: number = 8,
  ): Promise<ApiResponse<{ suggestions: SuggestionItem[] }>> {
    const res = await api.get(API.SEARCH.SUGGEST_ROLES_FOR_TITLE, { params: { q, limit } });
    return res.data;
  },

  /** The contextual lists the forms show first, by key, as admins keep them. */
  async suggestionGroups(): Promise<ApiResponse<{ groups: Record<string, string[]> }>> {
    const res = await api.get(API.SEARCH.SUGGEST_GROUPS);
    return res.data;
  },

  async suggestLocations(
    q: string,
    limit: number = 10,
  ): Promise<ApiResponse<{ suggestions: SuggestionItem[] }>> {
    const res = await api.get(API.SEARCH.SUGGEST_LOCATIONS, { params: { q, limit } });
    return res.data;
  },

  /**
   * The place search's suggestions (backend services/places): states,
   * districts, cities, neighbourhoods, regions, India, Remote, pincodes and
   * areas matching what's typed, with what each holds in the search the box
   * is for (`scope`).
   */
  async suggestPlaces(
    q: string,
    scope: PlaceScope,
    limit: number = 10,
  ): Promise<ApiResponse<{ suggestions: PlaceSuggestion[] }>> {
    const res = await api.get(API.SEARCH.SUGGEST_PLACES, { params: { q, scope, limit } });
    return res.data;
  },

  /** Picked places' names, for a location box opened from a link that names them by id */
  async placeLabels(ids: string[]): Promise<ApiResponse<{ places: PlaceLabel[] }>> {
    const res = await api.get(API.SEARCH.PLACES, { params: { ids: ids.join('|') } });
    return res.data;
  },

  async suggestCompanies(
    q: string,
    limit: number = 10,
  ): Promise<ApiResponse<{ suggestions: SuggestionItem[] }>> {
    const res = await api.get(API.SEARCH.SUGGEST_COMPANIES, { params: { q, limit } });
    return res.data;
  },

  async suggestJobTitles(
    q: string,
    limit: number = 10,
  ): Promise<ApiResponse<{ suggestions: SuggestionItem[] }>> {
    const res = await api.get(API.SEARCH.SUGGEST_TITLES, { params: { q, limit } });
    return res.data;
  },

  async didYouMean(
    q: string,
    index: 'jobs' | 'candidates' | 'companies' = 'jobs',
  ): Promise<ApiResponse<{ suggestion: string | null }>> {
    const res = await api.get(API.SEARCH.DID_YOU_MEAN, { params: { q, index } });
    return res.data;
  },

  async getSearchHistory(
    limit: number = 10,
  ): Promise<ApiResponse<{ history: SearchHistoryItem[] }>> {
    const res = await api.get(API.SEARCH.HISTORY, { params: { limit } });
    return res.data;
  },

  async addToSearchHistory(query: string, type: 'job' | 'candidate'): Promise<void> {
    await api.post(API.SEARCH.HISTORY, { query, type });
  },

  async clearSearchHistory(): Promise<void> {
    await api.delete(API.SEARCH.HISTORY);
  },

  // ─── Field History (generic per-field, per-user) ──────────────────

  async getFieldHistory(
    field: string,
    limit: number = 10,
  ): Promise<ApiResponse<{ history: FieldHistoryItem[] }>> {
    const res = await api.get(API.SEARCH.FIELD_HISTORY(field), { params: { limit } });
    return res.data;
  },

  async addToFieldHistory(field: string, value: string): Promise<void> {
    await api.post(API.SEARCH.FIELD_HISTORY(field), { value });
  },

  async clearFieldHistory(field: string): Promise<void> {
    await api.delete(API.SEARCH.FIELD_HISTORY(field));
  },

  async getPopularSearches(
    limit: number = 10,
  ): Promise<ApiResponse<{ searches: PopularSearch[] }>> {
    const res = await api.get(API.SEARCH.POPULAR, { params: { limit } });
    return res.data;
  },

  async suggest(
    q: string,
    category: string,
    limit: number = 15,
    region?: string,
  ): Promise<ApiResponse<{ suggestions: UnifiedSuggestion[] }>> {
    const res = await api.get(API.SEARCH.SUGGEST, {
      params: { q, category, limit, ...(region && { region }) },
    });
    return res.data;
  },
};
