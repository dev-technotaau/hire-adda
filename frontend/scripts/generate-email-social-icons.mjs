/**
 * The social profile icons in the footer of every email (backend
 * templates/email/_layout.ts `socialLinks`).
 *
 * Email clients such as Gmail and Outlook don't show SVG, so emails need
 * images on the site. This draws each icon as the site footer shows it: the
 * brand's mark (the same glyph BrandIcon uses) in the brand's colour, on a
 * white disc with a light grey ring. The white disc keeps a black mark like
 * X's visible when a mail app turns dark. Each PNG is 96 px, three times the
 * 32 px it is shown at, so it stays sharp on high-density screens.
 *
 * Run from the frontend folder after changing a mark or a colour:
 *   node scripts/generate-email-social-icons.mjs
 * then keep the backend's list (SOCIAL_PROFILES in _layout.ts) in step.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FaLinkedinIn } from 'react-icons/fa6';
import { SiFacebook, SiInstagram, SiX } from 'react-icons/si';
import sharp from 'sharp';

const OUT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../public/icons/social',
);

/** The PNG's width and height */
const SIZE = 96;
/** The mark's box against the disc, as the site footer has it (an 18 px mark on a 40 px circle) */
const MARK_RATIO = 0.45;
/** The ring: Tailwind gray-200, the emails' border colour; 3 px here shows as 1 px */
const RING = '#E5E7EB';
const RING_WIDTH = 3;

/** Same glyphs as components/common/BrandIcon.tsx, colours as components/common/brand-colours.ts */
const ICONS = [
  { file: 'linkedin', Icon: FaLinkedinIn, colour: '#0A66C2' },
  { file: 'x', Icon: SiX, colour: '#000000' },
  { file: 'facebook', Icon: SiFacebook, colour: '#1877F2' },
  { file: 'instagram', Icon: SiInstagram, colour: '#E4405F' },
];

function iconSvg(Icon, colour) {
  const markup = renderToStaticMarkup(createElement(Icon));
  const viewBox = /viewBox="([^"]+)"/.exec(markup)?.[1];
  if (!viewBox) throw new Error(`No viewBox in ${markup.slice(0, 80)}`);
  const [minX, minY, width, height] = viewBox.trim().split(/\s+/).map(Number);
  const inner = markup.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  // Fit the mark's longer side to the box and centre it on the disc
  const scale = (SIZE * MARK_RATIO) / Math.max(width, height);
  const x = SIZE / 2 - (width * scale) / 2 - minX * scale;
  const y = SIZE / 2 - (height * scale) / 2 - minY * scale;
  const radius = SIZE / 2 - RING_WIDTH / 2 - 0.25;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <circle cx="${SIZE / 2}" cy="${SIZE / 2}" r="${radius}" fill="#FFFFFF" stroke="${RING}" stroke-width="${RING_WIDTH}"/>
  <g fill="${colour}" transform="translate(${x} ${y}) scale(${scale})">${inner}</g>
</svg>`;
}

await mkdir(OUT_DIR, { recursive: true });
for (const { file, Icon, colour } of ICONS) {
  const out = path.join(OUT_DIR, `${file}.png`);
  // Drawn at four times the size, then scaled down, for smooth edges
  await sharp(Buffer.from(iconSvg(Icon, colour)), { density: 72 * 4 })
    .resize(SIZE, SIZE)
    .png({ compressionLevel: 9, palette: true, quality: 100, effort: 10 })
    .toFile(out);
  console.log(`wrote ${path.relative(process.cwd(), out)}`);
}
