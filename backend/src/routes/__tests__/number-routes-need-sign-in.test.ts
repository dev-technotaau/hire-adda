/**
 * A confirmed mobile or WhatsApp number can reset the password by text, so
 * every route that confirms one, or sends the code for it, takes a signed-in
 * account (26 Dec 2026: `/verify-mobile` and `/resend-mobile-otp` were open to
 * anyone). Read from the route file, like the audit's own check.
 */
import fs from 'fs';
import path from 'path';

const source = fs.readFileSync(path.resolve(__dirname, '../auth.routes.ts'), 'utf8');
const routes = [
  ...source.matchAll(/router\.(?:post|put|patch)\(\s*'([^']+)',([\s\S]*?)\n\);/g),
].map(([, address, chain]) => ({
  address,
  steps: chain.split(',').map((step) => step.trim()),
}));

it('finds the auth routes', () => {
  expect(routes.length).toBeGreaterThan(25);
  expect(routes.map((r) => r.address)).toEqual(
    expect.arrayContaining(['/verify-mobile', '/resend-mobile-otp', '/verify-whatsapp-otp'])
  );
});

it('asks for sign-in first on every route about a number', () => {
  const open = routes
    .filter((r) => /mobile|whatsapp|phone/.test(r.address))
    .filter((r) => r.steps[0] !== 'protect')
    .map((r) => r.address);
  expect(open).toEqual([]);
});
