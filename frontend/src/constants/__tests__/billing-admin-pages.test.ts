/** @jest-environment node */
/**
 * The super-admin billing pages (constants/billing-admin-pages.ts): the list
 * the sidebar's Billing & Finance group is made from, the only way between
 * the billing pages since their header tab strip was removed (9 Dec 2026).
 * Every billing list page must be in it, and every billing page, detail
 * pages included, must light its own list's item.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PERM } from '@/constants/permissions';
import { BILLING_ADMIN_PAGES } from '@/constants/billing-admin-pages';
import { resolveActiveNavHref } from '@/lib/utils';

const APP = path.resolve(__dirname, '../../app');
const BILLING = path.join(APP, 'super-admin/billing');

/** Every page.tsx under a folder, as its address */
function pageAddresses(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return pageAddresses(full);
    if (entry.name !== 'page.tsx') return [];
    return [`/${path.relative(APP, dir).split(path.sep).join('/')}`];
  });
}

/** A list page: not a record's page ([id]), a form (new, edit), or a page reached from its list */
const REACHED_FROM_A_LIST = new Set(['/super-admin/billing/coupons/analytics']);
const isListPage = (address: string) =>
  !/\/\[[^\]]+\]|\/new$|\/edit$/.test(address) && !REACHED_FROM_A_LIST.has(address);

const ADDRESSES = pageAddresses(BILLING).sort();
const LIST_PAGES = ADDRESSES.filter(isListPage);

it('lists every billing list page, and only pages that exist', () => {
  expect(BILLING_ADMIN_PAGES.map((p) => p.href).sort()).toEqual(LIST_PAGES);
});

it('names each page once, under one key', () => {
  for (const field of ['key', 'label', 'href'] as const) {
    const values = BILLING_ADMIN_PAGES.map((p) => p[field]);
    expect([field, new Set(values).size]).toEqual([field, values.length]);
  }
});

it('guards each entry with a real permission', () => {
  const known = new Set<string>(Object.values(PERM));
  for (const page of BILLING_ADMIN_PAGES) {
    expect([page.key, known.has(page.permission)]).toEqual([page.key, true]);
  }
});

it('lights the right sidebar item on every billing page, detail pages included', () => {
  for (const address of ADDRESSES) {
    // A record's page, as a person opens it
    const opened = address.replace(/\[[^\]]+\]/g, 'abc123');
    // Its list: the billing section it sits in, or the Financial Centre itself
    const section = opened.split('/').slice(0, 4).join('/');
    expect([opened, resolveActiveNavHref(BILLING_ADMIN_PAGES, opened)]).toEqual([opened, section]);
  }
});

it('keeps the sidebar’s names (the owner’s choice, 9 Dec 2026)', () => {
  const label = (key: string) => BILLING_ADMIN_PAGES.find((p) => p.key === key)?.label;
  expect(label('dashboard')).toBe('Financial Centre');
  expect(label('plans')).toBe('Plan Catalog');
  expect(label('quotes')).toBe('Quote Requests');
  expect(label('fraud')).toBe('Fraud Queue');
  expect(label('settings')).toBe('Billing Settings');
});
