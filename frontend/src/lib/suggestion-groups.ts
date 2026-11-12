/**
 * The contextual suggestion lists, as admins keep them (11 Nov 2026)
 * ═══════════════════════════════════════════════════════════════════════
 *
 * The forms show some suggestions first because of an earlier answer: the
 * degrees an education level offers, the branches a degree offers, the
 * issuers of a certification, an industry's usual tech stack. Which list
 * applies is decided here in code (constants/education-suggestions.ts,
 * company-suggestions.ts, profile-suggestions.ts); what each list holds is
 * edited by admins (/super-admin/suggestions → Contextual lists) and served by
 * GET /search/suggest/groups.
 *
 * Until that answer arrives (or when it can't), each list is the one written
 * in code. `useSuggestionGroups()` (hooks/use-suggestion-groups.ts) loads the
 * lists and re-renders the component that calls it when they arrive.
 */

type Groups = Readonly<Record<string, readonly string[]>>;

let groups: Groups | null = null;
let loadedAt = 0;
let version = 0;
const listeners = new Set<() => void>();

/** A contextual list by its key: the admins' version once loaded, else the code's. */
export function groupList(key: string, fallback: readonly string[]): readonly string[] {
  return groups?.[key] ?? fallback;
}

/** Keep the lists the server sent, and tell the components that read them. */
export function setSuggestionGroups(next: Groups): void {
  groups = next;
  loadedAt = Date.now();
  version += 1;
  for (const listener of listeners) listener();
}

/** When the lists were last loaded (0: never). */
export const suggestionGroupsLoadedAt = () => loadedAt;

export function subscribeSuggestionGroups(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const suggestionGroupsVersion = () => version;
