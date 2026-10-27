/**
 * Workplace policies as a list of `{ title, description }`.
 *
 * They are saved as that list (onboarding and the profile editor convert
 * their title → text form before saving); older rows may still hold a
 * `{ title: text }` object. Viewers that walked the saved list as an object
 * put each `{ title, description }` where React expects text, which crashed
 * the page (React error #31 on the admin Profile tab).
 */
export function workplacePolicyList(value: unknown): Array<{ title: string; description: string }> {
  const asText = (v: unknown) => (typeof v === 'string' ? v : '');
  let list: Array<{ title: string; description: string }> = [];
  if (Array.isArray(value)) {
    list = value.map((p) =>
      p && typeof p === 'object'
        ? {
            title: asText((p as Record<string, unknown>).title),
            description: asText((p as Record<string, unknown>).description),
          }
        : { title: asText(p), description: '' },
    );
  } else if (value && typeof value === 'object') {
    list = Object.entries(value as Record<string, unknown>).map(([title, description]) => ({
      title,
      description: asText(description),
    }));
  }
  return list.filter((p) => p.title.trim() || p.description.trim());
}

/** "remoteWorkPolicy" → "Remote Work Policy"; a title with spaces stays as typed. */
export function policyTitle(title: string): string {
  if (/\s/.test(title)) return title;
  return title
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (s) => s.toUpperCase())
    .trim();
}
