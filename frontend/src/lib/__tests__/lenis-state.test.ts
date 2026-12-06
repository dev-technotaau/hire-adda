/**
 * Lenis's "scrolling now" as attributes, not classes on <html>
 * (lib/lenis-state.ts): a class change there made the browser recheck every
 * element's styles at the start and end of each scroll.
 *
 * Lenis only loads as an ES module, which these tests can't run, so a stand-in
 * has the parts this relies on, and the installed Lenis is read to check it
 * still works that way: an update that renames them fails here.
 */
import fs from 'fs';
import path from 'path';
import type Lenis from 'lenis';
import { keepScrollStateOffClasses } from '../lenis-state';

const root = document.documentElement;

/** Lenis as far as this goes: each state's setter rewrites the root's classes through one method */
class StandIn {
  rootElement = root;
  private scrolling: false | 'native' | 'smooth' = false;
  private stopped = false;
  private locked = false;
  constructor() {
    this.updateClassName();
  }
  get isScrolling() {
    return this.scrolling;
  }
  set isScrolling(value) {
    if (this.scrolling !== value) {
      this.scrolling = value;
      this.updateClassName();
    }
  }
  get isStopped() {
    return this.stopped;
  }
  get isLocked() {
    return this.locked;
  }
  stop() {
    this.stopped = true;
    this.updateClassName();
  }
  start() {
    this.stopped = false;
    this.updateClassName();
  }
  updateClassName() {
    let name = 'lenis';
    if (this.stopped) name += ' lenis-stopped';
    if (this.locked) name += ' lenis-locked';
    if (this.scrolling) name += ' lenis-scrolling';
    if (this.scrolling === 'smooth') name += ' lenis-smooth';
    this.destroy();
    root.className = `${root.className} ${name}`.trim();
  }
  destroy() {
    root.className = root.className.replace(/lenis(-\w+)?/g, '').trim();
  }
}

describe('Lenis scroll state', () => {
  let lenis: StandIn;
  let undo: () => void;

  beforeEach(() => {
    lenis = new StandIn();
    undo = keepScrollStateOffClasses(lenis as unknown as Lenis);
  });

  afterEach(() => {
    undo();
    lenis.destroy();
  });

  it('marks a scroll as it starts and stops with attributes, never with classes', () => {
    const watch = new MutationObserver(() => undefined);
    watch.observe(root, { attributes: true, attributeFilter: ['class'] });

    lenis.isScrolling = 'smooth';
    expect(root.hasAttribute('data-lenis-smooth')).toBe(true);
    expect(root.hasAttribute('data-lenis-scrolling')).toBe(true);
    lenis.isScrolling = 'native';
    expect(root.hasAttribute('data-lenis-smooth')).toBe(false);
    expect(root.hasAttribute('data-lenis-scrolling')).toBe(true);
    lenis.isScrolling = false;
    expect(root.hasAttribute('data-lenis-scrolling')).toBe(false);

    expect(watch.takeRecords()).toHaveLength(0);
    watch.disconnect();
    expect(root.classList.contains('lenis')).toBe(true);
    expect(root.className).not.toMatch(/lenis-(smooth|scrolling)/);
  });

  it('keeps stopped as a class, for while a dialog is open', () => {
    lenis.stop();
    expect(root.classList.contains('lenis-stopped')).toBe(true);
    lenis.start();
    expect(root.classList.contains('lenis-stopped')).toBe(false);
  });

  it('leaves no attribute behind once Lenis goes', () => {
    lenis.isScrolling = 'smooth';
    undo();
    expect(root.hasAttribute('data-lenis-smooth')).toBe(false);
    expect(root.hasAttribute('data-lenis-scrolling')).toBe(false);
  });

  it('leaves a Lenis that marks its state another way as it is', () => {
    const other = { rootElement: root } as unknown as Lenis;
    expect(() => keepScrollStateOffClasses(other)()).not.toThrow();
  });
});

describe('the installed Lenis', () => {
  const source = fs.readFileSync(
    path.resolve(process.cwd(), 'node_modules/lenis/dist/lenis.mjs'),
    'utf8',
  );

  it('still marks each state through the one method this replaces', () => {
    for (const state of ['isScrolling', 'isStopped', 'isLocked']) {
      expect(source).toMatch(
        new RegExp(`set ${state}\\(value\\) \\{[^}]*this\\.updateClassName\\(\\)`),
      );
    }
    expect(source).toMatch(/^\s*updateClassName\(\) \{/m);
    expect(source).toMatch(/get rootElement\(\)/);
  });
});
