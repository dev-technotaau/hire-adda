/**
 * Tests for WhatsApp's formatting bar (src/lib/wa-format.ts): all eight of
 * WhatsApp's formats, as the composer and every editor apply them.
 *
 * A wrong marker reaches the customer as stray asterisks or a broken list, so
 * each format is checked by the exact text it leaves and where the caret goes.
 */

import {
  WA_FORMATS,
  applyWaFormat,
  hasWaFormatting,
  stripWhatsAppFormatting,
  waFormatForKey,
  waFormatShortcutLabel,
} from './wa-format';

const key = (
  code: string,
  opts: { shift?: boolean; meta?: boolean; alt?: boolean; ctrl?: boolean } = {},
) => ({
  ctrlKey: opts.ctrl ?? !opts.meta,
  metaKey: !!opts.meta,
  altKey: !!opts.alt,
  shiftKey: !!opts.shift,
  key: code.startsWith('Key') ? code.slice(3).toLowerCase() : code.slice(5),
  code,
});

describe('WA_FORMATS', () => {
  it('has all eight of WhatsApp formats, once each', () => {
    expect(WA_FORMATS.map((f) => f.label)).toEqual([
      'Bold',
      'Italic',
      'Strikethrough',
      'Monospace',
      'Inline code',
      'Bulleted list',
      'Numbered list',
      'Quote',
    ]);
    expect(new Set(WA_FORMATS.map((f) => f.marker)).size).toBe(8);
  });

  it('labels each shortcut the way a tooltip shows it', () => {
    const label = (name: string) =>
      waFormatShortcutLabel(WA_FORMATS.find((f) => f.label === name)!);
    expect(label('Bold')).toBe('Ctrl+B');
    expect(label('Strikethrough')).toBe('Ctrl+Shift+X');
    expect(label('Bulleted list')).toBe('Ctrl+Shift+8');
  });
});

describe('waFormatForKey', () => {
  it('maps every shortcut to its format', () => {
    expect(waFormatForKey(key('KeyB'))?.label).toBe('Bold');
    expect(waFormatForKey(key('KeyI'))?.label).toBe('Italic');
    expect(waFormatForKey(key('KeyX', { shift: true }))?.label).toBe('Strikethrough');
    expect(waFormatForKey(key('KeyM', { shift: true }))?.label).toBe('Monospace');
    expect(waFormatForKey(key('KeyE'))?.label).toBe('Inline code');
    expect(waFormatForKey(key('Digit8', { shift: true }))?.label).toBe('Bulleted list');
    expect(waFormatForKey(key('Digit7', { shift: true }))?.label).toBe('Numbered list');
    expect(waFormatForKey(key('Digit9', { shift: true }))?.label).toBe('Quote');
  });

  it('takes Cmd on a Mac', () => {
    expect(waFormatForKey(key('KeyB', { meta: true }))?.label).toBe('Bold');
  });

  it('reads Shift+8 by its key, whatever character the layout types', () => {
    expect(
      waFormatForKey({
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: true,
        key: '(',
        code: 'Digit8',
      })?.label,
    ).toBe('Bulleted list');
  });

  it('ignores plain typing, Alt chords and a missing or extra Shift', () => {
    expect(waFormatForKey(key('KeyB', { ctrl: false }))).toBeUndefined();
    expect(waFormatForKey(key('KeyB', { alt: true }))).toBeUndefined();
    expect(waFormatForKey(key('KeyB', { shift: true }))).toBeUndefined();
    expect(waFormatForKey(key('KeyX'))).toBeUndefined();
    expect(waFormatForKey(key('KeyC'))).toBeUndefined();
  });
});

describe('applyWaFormat: around a selection', () => {
  it.each([
    ['*', '*sale*'],
    ['_', '_sale_'],
    ['~', '~sale~'],
    ['```', '```sale```'],
    ['`', '`sale`'],
  ])('wraps the selection in %s', (marker, wrapped) => {
    const r = applyWaFormat('big sale today', 4, 8, marker);
    expect(r.value).toBe(`big ${wrapped} today`);
    // The words stay selected, inside the markers
    expect(r.value.slice(r.selectionStart, r.selectionEnd)).toBe('sale');
  });

  it('unwraps a selection that is already wrapped (no **double** markers)', () => {
    const once = applyWaFormat('big sale', 4, 8, '*');
    const twice = applyWaFormat(once.value, once.selectionStart, once.selectionEnd, '*');
    expect(twice.value).toBe('big sale');
    expect(twice.value.slice(twice.selectionStart, twice.selectionEnd)).toBe('sale');
  });

  it('unwraps when the markers are selected too', () => {
    const r = applyWaFormat('big *sale*', 4, 10, '*');
    expect(r.value).toBe('big sale');
  });

  it('puts the caret between the markers when nothing is selected', () => {
    const r = applyWaFormat('Hi ', 3, 3, '_');
    expect(r.value).toBe('Hi __');
    expect(r.selectionStart).toBe(4);
    expect(r.selectionEnd).toBe(4);
  });

  it('wraps inline code inside a monospace block rather than unwrapping its fence', () => {
    const r = applyWaFormat('```x```', 3, 4, '`');
    expect(r.value).toBe('```' + '`x`' + '```');
  });
});

describe('applyWaFormat: lists and quotes', () => {
  it('starts a bulleted list on the line the caret is in', () => {
    const r = applyWaFormat('Milk', 2, 2, '- ');
    expect(r.value).toBe('- Milk');
    expect(r.selectionStart).toBe(r.value.length);
  });

  it('bullets every selected line and keeps blank lines blank', () => {
    const text = 'Milk\n\nEggs\nBread';
    const r = applyWaFormat(text, 0, text.length, '- ');
    expect(r.value).toBe('- Milk\n\n- Eggs\n- Bread');
  });

  it('numbers the selected lines 1, 2, 3', () => {
    const text = 'Apply\nUpload your CV\nWait for a call';
    const r = applyWaFormat(text, 0, text.length, '1. ');
    expect(r.value).toBe('1. Apply\n2. Upload your CV\n3. Wait for a call');
  });

  it('quotes the selected lines', () => {
    const r = applyWaFormat('You said\nthis', 0, 13, '> ');
    expect(r.value).toBe('> You said\n> this');
  });

  it('takes the prefix off again when every line has it', () => {
    const r = applyWaFormat('- Milk\n- Eggs', 0, 13, '- ');
    expect(r.value).toBe('Milk\nEggs');
  });

  it('swaps one list for another instead of stacking prefixes', () => {
    const text = '- Milk\n- Eggs';
    const numbered = applyWaFormat(text, 0, text.length, '1. ');
    expect(numbered.value).toBe('1. Milk\n2. Eggs');
    const quoted = applyWaFormat(numbered.value, 0, numbered.value.length, '> ');
    expect(quoted.value).toBe('> Milk\n> Eggs');
  });

  it('touches only the lines the selection reaches', () => {
    const text = 'Title\nOne\nTwo\nEnd';
    const start = text.indexOf('One');
    const end = text.indexOf('Two') + 3;
    const r = applyWaFormat(text, start, end, '- ');
    expect(r.value).toBe('Title\n- One\n- Two\nEnd');
  });

  it('stops at a line that the selection only ends in front of', () => {
    const text = 'One\nTwo';
    // "One\n" selected: the caret sits at the start of "Two"
    const r = applyWaFormat(text, 0, 4, '- ');
    expect(r.value).toBe('- One\nTwo');
  });
});

describe('hasWaFormatting / stripWhatsAppFormatting', () => {
  it('sees every format, inline and per line', () => {
    expect(hasWaFormatting('*bold*')).toBe(true);
    expect(hasWaFormatting('`code`')).toBe(true);
    expect(hasWaFormatting('- item')).toBe(true);
    expect(hasWaFormatting('1. first')).toBe(true);
    expect(hasWaFormatting('> quoted')).toBe(true);
    expect(hasWaFormatting('Plain words.')).toBe(false);
  });

  it('strips markers for a one-line snippet', () => {
    expect(stripWhatsAppFormatting('*Sale* ends `today`\n> quoted\n- item')).toBe(
      'Sale ends today\nquoted\nitem',
    );
  });
});
