/**
 * A small in-memory cache with a time limit and a size limit. The engine meets
 * thousands of hosts a day, and a plain Map keeps every one of them for the life
 * of the process. Entries share one time limit, so the oldest entry set is also
 * the first to expire, and setting a value drops whatever has expired.
 */
export class TtlCache<V> {
  private readonly entries = new Map<string, { at: number; value: V }>();

  constructor(
    private readonly ttlMs: number,
    private readonly maxEntries: number
  ) {}

  get(key: string): V | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (Date.now() - hit.at < this.ttlMs) return hit.value;
    this.entries.delete(key);
    return undefined;
  }

  set(key: string, value: V): void {
    const now = Date.now();
    // Deleted first, so a refreshed key moves to the young end of the order.
    this.entries.delete(key);
    this.entries.set(key, { at: now, value });
    for (const [oldest, entry] of this.entries) {
      if (this.entries.size <= this.maxEntries && now - entry.at < this.ttlMs) break;
      this.entries.delete(oldest);
    }
  }

  delete(key: string): void {
    this.entries.delete(key);
  }
}
