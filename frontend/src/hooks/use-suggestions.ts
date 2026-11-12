'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { searchService } from '@/services/search.service';
import { SEED_SUGGESTIONS_MAP } from '@/constants/suggestions';

const KEYS = {
  SUGGEST: (category: string, query: string, region?: string) =>
    ['suggest', category, query, ...(region ? [region] : [])] as const,
};

interface UseSuggestOptions {
  category: string;
  query: string;
  limit?: number;
  region?: string;
  minChars?: number;
  enabled?: boolean;
}

function filterStaticFallback(category: string, query: string): string[] {
  const items = SEED_SUGGESTIONS_MAP[category];
  if (!items) return [];
  if (!query) return items.slice(0, 50);
  const lower = query.toLowerCase();
  return items.filter((s) => s.toLowerCase().includes(lower)).slice(0, 50);
}

/**
 * Generic suggestion hook — queries the unified `/search/suggest` endpoint:
 * the suggestion lists as admins keep them (backend services/suggestions).
 * What the server doesn't offer (a value an admin rejected) isn't shown;
 * the starter lists written here only stand in when it can't answer.
 */
export function useSuggest({
  category,
  query,
  limit = 15,
  region,
  minChars = 0,
  enabled = true,
}: UseSuggestOptions) {
  const trimmed = query.trim();
  const shouldFetch = enabled && trimmed.length >= minChars;

  const { data, isLoading, isError } = useQuery({
    queryKey: KEYS.SUGGEST(category, trimmed, region),
    queryFn: () => searchService.suggest(trimmed, category, limit, region),
    enabled: shouldFetch,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    placeholderData: (prev) => prev,
  });

  const serverItems = data?.data?.suggestions ?? [];

  // The server's answer is the list; the starter data only when it can't answer
  const suggestions: string[] = isError
    ? filterStaticFallback(category, trimmed)
    : serverItems.map((s) => s.text);

  return { suggestions, isLoading: shouldFetch && isLoading, isError };
}

/**
 * For small fixed-size lists (visa_status, revenue_range, indian_state, etc.)
 * Fetches the full list once with q='', cached for a long time.
 */
export function useStaticSuggestions(category: string, limit: number = 100) {
  const { data, isLoading, isError } = useQuery({
    queryKey: KEYS.SUGGEST(category, '', undefined),
    queryFn: () => searchService.suggest('', category, limit),
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
  });

  const serverItems = data?.data?.suggestions ?? [];
  // As admins keep the list; the starter data only when the server can't answer
  const suggestions: string[] = isError
    ? (SEED_SUGGESTIONS_MAP[category] ?? []).slice(0, limit)
    : serverItems.map((s) => s.text);

  return { suggestions, isLoading };
}

const NO_SKILLS: string[] = [];

/**
 * The skills jobs with this title ask for most, most asked first (a job's
 * skills from its title, a candidate's from their current role). Fetched once
 * typing pauses, and kept: titles repeat. Without a title, none.
 */
export function useSkillsForTitle(title: string | undefined, limit = 20) {
  const wanted = (title ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  const [settled, setSettled] = useState(wanted);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(wanted), 400);
    return () => clearTimeout(timer);
  }, [wanted]);

  const enabled = settled.length >= 3;
  const { data, isLoading } = useQuery({
    queryKey: ['skills-for-title', settled, limit] as const,
    queryFn: () => searchService.skillsForTitle(settled, limit),
    enabled,
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
    placeholderData: (prev) => prev,
  });

  const skills = enabled ? (data?.data?.suggestions ?? []).map((s) => s.text) : NO_SKILLS;
  return { skills, isLoading: enabled && isLoading };
}

/**
 * The standard roles a job title names, the most specific first ("Senior
 * Backend Developer (Node.js)" → "Backend Developer"): from the Roles list as
 * admins keep it. Until the server answers (or when it can't), the roles
 * the code's own list names.
 */
export function useRolesForTitle(title: string | undefined, fallback: readonly string[]) {
  const wanted = (title ?? '').trim().replace(/\s+/g, ' ');
  const [settled, setSettled] = useState(wanted);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(wanted), 400);
    return () => clearTimeout(timer);
  }, [wanted]);

  const enabled = settled.length >= 2;
  const { data, isError } = useQuery({
    queryKey: ['roles-for-title', settled.toLowerCase()] as const,
    queryFn: () => searchService.rolesForTitle(settled),
    enabled,
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
    placeholderData: (prev) => prev,
  });

  if (!enabled) return NO_SKILLS;
  if (isError || !data) return fallback;
  return (data.data?.suggestions ?? []).map((s) => s.text);
}
