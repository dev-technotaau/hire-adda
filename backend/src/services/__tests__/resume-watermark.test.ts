/**
 * The watermark on a CV is what the settings say (26 Dec 2026): read back from
 * the stamped PDF itself, on ordinary pages, and on ones stored on their side or
 * cropped. And the settings window's preview follows the same rules.
 */
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import ts from 'typescript';
import {
  decodePDFRawStream,
  degrees,
  type PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  type PDFRawStream,
} from 'pdf-lib';

const saved = jest.fn();
jest.mock('../../config/prisma', () => ({
  prisma: { systemConfig: { findUnique: () => saved() } },
}));
jest.mock('../storage.service', () => ({}));

import {
  WATERMARK_POSITIONS,
  watermarkResume,
  type WatermarkConfig,
} from '../resume-watermark.service';
import { markPlaces, markWidth } from '../watermark-places';

const USUAL: WatermarkConfig = {
  enabled: true,
  position: 'background',
  opacity: 0.12,
  scale: 0.5,
  rotation: -30,
};
const save = (settings: Partial<WatermarkConfig>) =>
  saved.mockResolvedValue({ value: { ...USUAL, ...settings } });

type Page = ReturnType<PDFDocument['getPages']>[number];
const cv = async (prepare: (page: Page) => void = () => {}): Promise<Buffer> => {
  const pdf = await PDFDocument.create();
  prepare(pdf.addPage([595, 842]));
  return Buffer.from(await pdf.save());
};

interface Mark {
  x: number;
  y: number;
  width: number;
  /** Clockwise, as in the settings */
  angle: number;
  opacity: number;
}

/** The marks drawn on the first page: the last thing in it */
async function marksOn(pdf: Buffer): Promise<Mark[]> {
  const [page] = (await PDFDocument.load(pdf)).getPages();
  const contents = page.node.Contents() as PDFArray;
  const drawn = contents.lookup(contents.size() - 1) as PDFRawStream;
  const text = Buffer.from(decodePDFRawStream(drawn).decode()).toString('latin1');
  const states = page.node.Resources()!.lookup(PDFName.of('ExtGState'), PDFDict);
  const cm =
    /\/(\S+) gs\s+1 0 0 1 (\S+) (\S+) cm\s+(\S+) (\S+) \S+ \S+ 0 0 cm\s+(\S+) 0 0 (\S+) 0 0 cm/g;
  return [...text.matchAll(cm)].map(([, state, ...numbers]) => {
    const [x, y, cos, sin, width, height] = numbers.map(Number);
    return {
      x: Math.round(x + (width * cos - height * sin) / 2),
      y: Math.round(y + (width * sin + height * cos) / 2),
      width: Math.round(width),
      angle: Math.round((-Math.atan2(sin, cos) * 180) / Math.PI) || 0,
      opacity: states
        .lookup(PDFName.of(state), PDFDict)
        .lookup(PDFName.of('ca'), PDFNumber)
        .asNumber(),
    };
  });
}

const stamped = async (settings: Partial<WatermarkConfig>, source?: Buffer) => {
  save(settings);
  const { buffer } = await watermarkResume(source ?? (await cv()), 'application/pdf', 'cv.pdf');
  return marksOn(buffer);
};

describe('what is saved is what a CV gets', () => {
  it('its place, size, angle and faintness', async () => {
    expect(await stamped({})).toEqual([{ x: 298, y: 421, width: 298, angle: -30, opacity: 0.12 }]);
    expect(await stamped({ position: 'top-left', scale: 0.2, rotation: 0, opacity: 0.4 })).toEqual([
      { x: 84, y: 752, width: 119, angle: 0, opacity: 0.4 },
    ]);
    expect(await stamped({ position: 'bottom-right', scale: 0.35, rotation: 0 })).toMatchObject([
      { x: 467, y: 140, width: 208 },
    ]);
  });

  it('the angle in every position, and none when it is 0', async () => {
    for (const position of WATERMARK_POSITIONS) {
      for (const rotation of [-45, 0, 15]) {
        const marks = await stamped({ position, rotation });
        expect(new Set(marks.map(({ angle }) => angle))).toEqual(new Set([rotation]));
      }
    }
  });

  it('a grid when it is tiled, not one large mark', async () => {
    const marks = await stamped({ position: 'tiled' });
    const whole = marks.filter(({ x, y }) => x > 60 && x < 535 && y > 70 && y < 772);
    expect(whole).toHaveLength(9);
    expect(marks[0].width).toBe(119);
  });

  it('nothing at all when it is switched off', async () => {
    save({ enabled: false });
    const source = await cv();
    const { buffer } = await watermarkResume(source, 'application/pdf', 'cv.pdf');
    expect(buffer).toBe(source);
  });
});

describe('the page as it is read', () => {
  it('is the right way up when it is stored on its side', async () => {
    const top = { position: 'top-left', scale: 0.2, rotation: 0 } as const;
    // 842 wide as it is read: the mark is a fifth of that, by the top left corner
    const [side] = await stamped(top, await cv((page) => page.setRotation(degrees(90))));
    expect(side).toMatchObject({ x: 117, y: 108, width: 168, angle: -90 });
    const [upside] = await stamped(top, await cv((page) => page.setRotation(degrees(180))));
    expect(upside).toMatchObject({ x: 512, y: 90, width: 119 });
    expect(Math.abs(upside.angle)).toBe(180);
  });

  it('is only the part that shows when it is cropped', async () => {
    const crop = (page: Page) => {
      page.setMediaBox(-80, -120, 900, 1200);
      page.setCropBox(40, 60, 500, 700);
    };
    expect(await stamped({}, await cv(crop))).toMatchObject([{ x: 290, y: 410, width: 250 }]);
  });
});

it('shows in the settings window as it goes on a CV', () => {
  const file = path.resolve(
    __dirname,
    '../../../../frontend/src/components/super-admin/resume-watermark/watermark-places.ts'
  );
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const preview: { markPlaces: typeof markPlaces; markWidth: typeof markWidth } = {} as never;
  vm.runInNewContext(outputText, { exports: preview });

  for (const position of WATERMARK_POSITIONS) {
    for (const scale of [0.05, 0.2, 0.5, 1]) {
      for (const rotation of [-90, -30, 0, 45]) {
        const settings = { position, scale, rotation };
        for (const page of [
          { width: 595, height: 842 },
          { width: 842, height: 595 },
        ]) {
          expect(preview.markPlaces(page, 1.11, settings)).toEqual(
            markPlaces(page, 1.11, settings)
          );
          expect(preview.markWidth(page.width, settings)).toBe(markWidth(page.width, settings));
        }
      }
    }
  }
});
