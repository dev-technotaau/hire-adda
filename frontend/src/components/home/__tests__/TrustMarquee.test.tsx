/** The features on the homepage: only what we have, each with its icon, and a way to read them all */
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import TrustMarquee, { GROUPS } from '../TrustMarquee';

const features = GROUPS.flatMap((group) => group.features);
const labels = features.map(([, label]) => label);
const wall = () =>
  document.getElementById(screen.getByRole('button').getAttribute('aria-controls')!)!;

beforeEach(() => {
  // jsdom doesn't scroll
  Element.prototype.scrollIntoView = jest.fn();
});

describe('what it says', () => {
  it('names nothing that we don’t have', () => {
    // marketing_features.md: "Rules for claims" and "Not available, so don't mention"
    const notOurs =
      /chat|messag|sms|interview|video call|\bvoice|app store|play store|android|iphone|skill test|assessment|trust score|estimate|auto-?apply|auto-?renew|guarantee|verified employers|encrypted|toll-free|dark mode|blog|refund/i;
    expect(labels.filter((label) => notOurs.test(label))).toEqual([]);
  });

  it('says AI only for reading a resume, and for the assistants of others', () => {
    expect(labels.filter((label) => /\bAI\b/.test(label))).toEqual([
      'AI reads your resume',
      'Works with AI assistants',
    ]);
  });

  it('says each thing once', () => {
    expect(labels.filter((label, i) => labels.indexOf(label) !== i)).toEqual([]);
  });
});

it('finds every icon in its file, which holds no others', () => {
  const file = readFileSync(join(process.cwd(), 'public/icons/features.svg'), 'utf8');
  const drawn = [...file.matchAll(/<symbol id="([^"]+)"/g)].map(([, name]) => name);
  expect(drawn.sort()).toEqual([...new Set(features.map(([icon]) => icon))].sort());
});

it('has each feature in the page once, by group, whether or not they move', () => {
  render(<TrustMarquee />);
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
    GROUPS.map(({ title }) => title),
  );
  const lists = screen.getAllByRole('list');
  expect(lists).toHaveLength(GROUPS.length);
  GROUPS.forEach((group, i) => {
    const items = within(lists[i]).getAllByRole('listitem');
    expect(items.map((li) => li.textContent)).toEqual(group.features.map(([, label]) => label));
  });
});

it('lays them all out on request, and comes back to the rows after', async () => {
  render(<TrustMarquee />);
  const button = screen.getByRole('button', { name: 'See all features' });
  expect(button).toHaveAttribute('aria-expanded', 'false');
  expect(wall()).not.toHaveAttribute('data-all');

  fireEvent.click(button);
  expect(button).toHaveAttribute('aria-expanded', 'true');
  expect(button).toHaveTextContent('Show less');
  expect(wall()).toHaveAttribute('data-all');
  expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();

  fireEvent.click(button);
  expect(wall()).not.toHaveAttribute('data-all');
  // The page got shorter under the reader: the rows come back into view
  await act(() => new Promise((next) => requestAnimationFrame(() => next())));
  expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
});
