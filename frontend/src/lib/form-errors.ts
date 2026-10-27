/**
 * Field messages from an API validation error, keyed by the last part of
 * the field path ("body.subject" → "subject"). Handles both shapes the API
 * client produces: an array of `{ field, message }` and a record of
 * message lists.
 */
export function apiFieldErrors(err: unknown): Record<string, string> {
  const e = err as { errors?: unknown; details?: unknown } | null | undefined;
  const out: Record<string, string> = {};
  const source = e?.errors ?? e?.details;
  if (Array.isArray(source)) {
    for (const d of source as Array<{ field?: string; path?: string; message?: string }>) {
      const key = (d.field ?? d.path ?? '').split('.').pop();
      if (key && d.message && !out[key]) out[key] = d.message;
    }
  } else if (source && typeof source === 'object') {
    for (const [field, messages] of Object.entries(source as Record<string, unknown>)) {
      const key = field.split('.').pop();
      const message = Array.isArray(messages) ? messages[0] : messages;
      if (key && typeof message === 'string' && !out[key]) out[key] = message;
    }
  }
  return out;
}
