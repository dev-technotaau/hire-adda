/**
 * The fields the API sends people to on the candidate profile (its ?focus=:
 * profile completeness, the resume check-up) are there to be found (30 Nov
 * 2026). They were found by their labels' words, until a field's id became its
 * own; `current-location` never was found, as that field had no id.
 */
import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '../../..');
const API = path.resolve(SRC, '../../backend/src/services');
const SENDERS = ['profile-completeness.ts', 'resume-checkup.ts'].map((f) => path.join(API, f));
/** Where the profile page's fields and cards are */
const PLACES = ['app/candidate/profile', 'components/profile', 'components/candidate/career'];

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return entry.name.endsWith('.tsx') ? [fs.readFileSync(full, 'utf8')] : [];
  });
}

// A checkout of the frontend alone has no backend to compare with
const withBackend = SENDERS.every((file) => fs.existsSync(file)) ? it : it.skip;

withBackend('every field the API sends people to has that id, once', () => {
  const sent = new Set(
    SENDERS.flatMap((file) =>
      [...fs.readFileSync(file, 'utf8').matchAll(/focus: '([a-z-]+)'/g)].map((m) => m[1]),
    ),
  );
  expect(sent.size).toBeGreaterThan(5);

  const page = PLACES.flatMap((place) => sources(path.join(SRC, place))).join('\n');
  const found = [...sent].map((id) => [id, page.split(`id="${id}"`).length - 1]);
  expect(found).toEqual([...sent].map((id) => [id, 1]));
});
