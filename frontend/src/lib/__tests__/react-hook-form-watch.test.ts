/**
 * No form reads its fields with react-hook-form's `watch()` (3 Dec 2026).
 *
 * React Compiler, on for the whole site, may keep what a call returned on a
 * component's first draw while the call's arguments stay the same, and
 * `watch('roles.0')` keeps them. It kept it in the Assisted Hiring quote's
 * role card: opened from Pricing, the first role was drawn before the form
 * had mounted, so it kept that first draw's empty values for good, and
 * nothing typed or chosen in the first role showed. The compiler's lint
 * can't see it there (the card is handed the form, so it can't tell the call
 * is react-hook-form's).
 *
 * Forms read what they show with `useWatch` (a subscription the compiler
 * leaves alone) and, in handlers, `getValues`.
 */
import fs from 'fs';
import path from 'path';

const SRC = path.resolve(__dirname, '../..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === '__tests__' || entry.name === 'node_modules' ? [] : sourceFiles(full);
    }
    return /\.(tsx?|jsx?)$/.test(entry.name) && !/\.test\./.test(entry.name) ? [full] : [];
  });
}

/** The code without its comments (a comment may name `watch()`) */
const withoutComments = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

it("reads no form's fields with watch()", () => {
  const offenders = sourceFiles(SRC)
    .filter((file) => {
      const code = fs.readFileSync(file, 'utf8');
      if (!code.includes('react-hook-form')) return false;
      return /(^|[^\w$])watch\s*\(/.test(withoutComments(code));
    })
    .map((file) => path.relative(SRC, file).split(path.sep).join('/'));
  expect(offenders).toEqual([]);
});

it('finds watch() where it is', () => {
  const sample = "import { useForm } from 'react-hook-form';\nconst a = form.watch('x');";
  expect(/(^|[^\w$])watch\s*\(/.test(withoutComments(sample))).toBe(true);
  // useWatch and a comment are fine
  const fine = "const a = useWatch({ control, name: 'x' }); // never watch() here";
  expect(/(^|[^\w$])watch\s*\(/.test(withoutComments(fine))).toBe(false);
});
