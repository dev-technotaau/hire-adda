/**
 * React updating a page that page translation rewrote (Sentry HIRE-ADDA-WEB-16,
 * 7 Dec 2026): lib/dom-move-guard.ts.
 */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { guardDomMoves, type DomMove } from '../dom-move-guard';

// What translation does: put the text node inside a <font> it adds
function wrapInFont(node: Node): HTMLElement {
  const font = document.createElement('font');
  node.parentNode!.insertBefore(font, node);
  font.appendChild(node);
  return font;
}

// A salary line React renders; hide() makes React remove its text
function renderSalary() {
  const errors: unknown[] = [];
  function Salary({ show }: { show: boolean }) {
    return (
      <p>
        {show ? 'Up to 40,000' : null}
        <span>per month</span>
      </p>
    );
  }
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host, {
    onUncaughtError: (e) => errors.push(e),
    onCaughtError: (e) => errors.push(e),
  });
  act(() => root.render(<Salary show />));
  return {
    errors,
    p: host.querySelector('p')!,
    hide: () => act(() => root.render(<Salary show={false} />)),
    unmount: () => act(() => root.unmount()),
  };
}

// Runs before the guard is installed below: the crash this file is about
describe('without the guard', () => {
  it('React fails to remove text that translation wrapped', () => {
    const { errors, p, hide } = renderSalary();
    wrapInFont(p.firstChild!);
    // act() rethrows it here; in a browser React reports it to the root instead
    let thrown: unknown;
    try {
      hide();
    } catch (e) {
      thrown = e;
    }
    expect(String(thrown ?? errors[0])).toMatch(/not a child of this node/);
  });
});

describe('guardDomMoves', () => {
  const moves: DomMove[] = [];
  beforeAll(() => guardDomMoves((m) => moves.push(m)));
  beforeEach(() => {
    moves.length = 0;
    document.body.replaceChildren();
  });

  it('leaves calls on nodes where the browser expects them alone', () => {
    const parent = document.createElement('div');
    const a = parent.appendChild(document.createElement('span'));
    const b = document.createElement('b');
    expect(parent.insertBefore(b, a)).toBe(b);
    expect(parent.firstChild).toBe(b);
    expect(parent.removeChild(a)).toBe(a);
    expect(parent.childNodes).toHaveLength(1);
    expect(moves).toEqual([]);
  });

  it('removes a node from the wrapper something else put it in', () => {
    const parent = document.createElement('p');
    const text = parent.appendChild(document.createTextNode('Hello'));
    const font = wrapInFont(text);
    expect(parent.removeChild(text)).toBe(text);
    expect(font.childNodes).toHaveLength(0);
    expect(moves).toEqual(['removeChild']);
  });

  it('leaves a node that is gone already, without throwing', () => {
    const parent = document.createElement('p');
    const gone = document.createTextNode('gone');
    expect(parent.removeChild(gone)).toBe(gone);
    const elsewhere = document.createElement('div').appendChild(document.createElement('i'));
    expect(parent.removeChild(elsewhere)).toBe(elsewhere);
    expect(elsewhere.parentNode).not.toBeNull();
  });

  it('inserts before the wrapper that now holds the reference node', () => {
    const parent = document.createElement('p');
    const text = parent.appendChild(document.createTextNode('Hello'));
    const font = wrapInFont(text);
    const added = document.createElement('em');
    parent.insertBefore(added, text);
    expect(parent.firstChild).toBe(added);
    expect(added.nextSibling).toBe(font);
    expect(moves).toEqual(['insertBefore']);
  });

  it('appends when the reference node left the parent', () => {
    const parent = document.createElement('p');
    parent.appendChild(document.createElement('span'));
    const added = document.createElement('em');
    parent.insertBefore(added, document.createElement('i'));
    expect(parent.lastChild).toBe(added);
  });

  it("still throws the browser's own error for something that is not a node", () => {
    const parent = document.createElement('p');
    expect(() => parent.removeChild(null as unknown as Node)).toThrow(TypeError);
  });

  it('wraps only once', () => {
    const wrapped = Node.prototype.removeChild;
    guardDomMoves(() => undefined);
    expect(Node.prototype.removeChild).toBe(wrapped);
  });

  it('lets React update text that translation wrapped, instead of crashing', () => {
    const { errors, p, hide, unmount } = renderSalary();
    wrapInFont(p.firstChild!);
    expect(hide).not.toThrow();
    expect(errors).toEqual([]);
    expect(p.textContent).toBe('per month');
    expect(moves).toContain('removeChild');
    unmount();
  });
});
