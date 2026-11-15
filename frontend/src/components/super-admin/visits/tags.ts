/**
 * A campaign tag as the API keeps it (backend tracking/visits/campaigns.ts
 * normaliseTag): trimmed, lower case, spaces as dashes, so the same campaign
 * always counts together.
 */
export const normaliseTag = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._~+-]/g, '')
    .slice(0, 150);
