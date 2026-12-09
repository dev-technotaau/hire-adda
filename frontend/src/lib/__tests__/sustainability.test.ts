/**
 * /carbon.txt and /sustainability (lib/sustainability.ts, 9 Dec 2026): the
 * carbon.txt format's syntax 0.6 (TOML), and none of the old file's mistakes.
 */
import {
  carbonTxt,
  NOT_YET,
  PRACTICES,
  PROVIDERS,
  SUSTAINABILITY_CONTACT,
  SUSTAINABILITY_REVIEWED,
} from '@/lib/sustainability';

const TEXT = carbonTxt('https://hireadda.in');
/** The TOML without its comments */
const BODY = TEXT.split('\n')
  .filter((line) => !line.startsWith('#'))
  .join('\n');

describe('carbon.txt', () => {
  it('is syntax 0.6, with the date the facts were checked', () => {
    expect(BODY).toMatch(/^version = "0\.6"$/m);
    expect(BODY).toMatch(new RegExp(`^last_updated = ${SUSTAINABILITY_REVIEWED}$`, 'm'));
    expect(SUSTAINABILITY_REVIEWED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('discloses our sustainability page, as the format requires', () => {
    expect(BODY).toContain('[org]');
    expect(BODY).toContain(
      '{ doc_type = "sustainability-page", url = "https://hireadda.in/sustainability", domain = "hireadda.in",',
    );
  });

  it('names every provider upstream', () => {
    const upstream = BODY.slice(BODY.indexOf('[upstream]'));
    for (const p of PROVIDERS) {
      expect(upstream).toContain(`{ domain = "${p.domain}", service_type = `);
    }
    expect(upstream).toContain('service_type = ["cdn", "dns", "object-storage"]');
  });

  it('has none of the old file’s mistakes: Hetzner, a dark mode, unmeasured figures, a personal address', () => {
    const all = [TEXT, ...PROVIDERS.map((p) => p.what), ...PRACTICES, ...NOT_YET].join('\n');
    expect(all).not.toMatch(/Hetzner|Helsinki|Falkenstein|Finland|Germany|dark mode|dark-mode/i);
    expect(all).not.toMatch(/\d+\s*%|10.24 ?h/);
    const emails = all.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) ?? [];
    expect([...new Set(emails)]).toEqual([SUSTAINABILITY_CONTACT]);
    expect(SUSTAINABILITY_CONTACT).toBe('support@hireadda.in');
  });

  it('balances its brackets and quotes on every line (valid TOML arrays and strings)', () => {
    for (const line of BODY.split('\n')) {
      expect((line.match(/"/g) ?? []).length % 2).toBe(0);
      expect((line.match(/\{/g) ?? []).length).toBe((line.match(/\}/g) ?? []).length);
    }
    expect((BODY.match(/\[/g) ?? []).length).toBe((BODY.match(/\]/g) ?? []).length);
  });
});
