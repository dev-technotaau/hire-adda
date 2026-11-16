import { NO_EDGES, fadeMask, rowEdges, wheelStep } from './sideways-scroll';

describe('rowEdges', () => {
  it('reports nothing hidden when the row fits', () => {
    expect(rowEdges(0, 500, 500)).toEqual(NO_EDGES);
    expect(rowEdges(0, 500, 500.6)).toEqual(NO_EDGES);
  });

  it('follows the scroll position across an overflowing row', () => {
    expect(rowEdges(0, 300, 900)).toEqual({ left: false, right: true });
    expect(rowEdges(200, 300, 900)).toEqual({ left: true, right: true });
    expect(rowEdges(600, 300, 900)).toEqual({ left: true, right: false });
    // A fractional end position still counts as the end
    expect(rowEdges(599.5, 300, 900)).toEqual({ left: true, right: false });
  });

  it('reads a right-to-left row from its negative scroll position', () => {
    expect(rowEdges(0, 300, 900, true)).toEqual({ left: true, right: false });
    expect(rowEdges(-300, 300, 900, true)).toEqual({ left: true, right: true });
    expect(rowEdges(-600, 300, 900, true)).toEqual({ left: false, right: true });
  });
});

describe('wheelStep', () => {
  const both = { left: true, right: true };

  it('turns an up-and-down turn into a sideways move', () => {
    expect(wheelStep({ deltaX: 0, deltaY: 100, deltaMode: 0 }, both, false, 300)).toBe(100);
    expect(wheelStep({ deltaX: 0, deltaY: -100, deltaMode: 0 }, both, false, 300)).toBe(-100);
  });

  it('leaves sideways gestures to the browser', () => {
    expect(wheelStep({ deltaX: 80, deltaY: 10, deltaMode: 0 }, both, false, 300)).toBe(0);
    expect(wheelStep({ deltaX: 50, deltaY: 50, deltaMode: 0 }, both, false, 300)).toBe(0);
  });

  it('lets the page scroll once the row is at that end', () => {
    expect(
      wheelStep({ deltaX: 0, deltaY: 100, deltaMode: 0 }, { left: true, right: false }, false, 300),
    ).toBe(0);
    expect(
      wheelStep(
        { deltaX: 0, deltaY: -100, deltaMode: 0 },
        { left: false, right: true },
        false,
        300,
      ),
    ).toBe(0);
    expect(wheelStep({ deltaX: 0, deltaY: 100, deltaMode: 0 }, NO_EDGES, false, 300)).toBe(0);
  });

  it('scales line and page wheel steps to pixels', () => {
    expect(wheelStep({ deltaX: 0, deltaY: 3, deltaMode: 1 }, both, false, 300)).toBe(48);
    expect(wheelStep({ deltaX: 0, deltaY: 1, deltaMode: 2 }, both, false, 300)).toBe(300);
  });

  it('moves a right-to-left row toward its end on the left', () => {
    expect(wheelStep({ deltaX: 0, deltaY: 100, deltaMode: 0 }, both, true, 300)).toBe(-100);
    expect(
      wheelStep({ deltaX: 0, deltaY: 100, deltaMode: 0 }, { left: false, right: true }, true, 300),
    ).toBe(0);
  });
});

describe('fadeMask', () => {
  it('fades only the sides that hide content', () => {
    expect(fadeMask(NO_EDGES)).toBeUndefined();
    expect(fadeMask({ left: true, right: false })).toBe(
      'linear-gradient(to right, transparent 0, #000 40px)',
    );
    expect(fadeMask({ left: false, right: true })).toBe(
      'linear-gradient(to left, transparent 0, #000 40px)',
    );
    expect(fadeMask({ left: true, right: true }, 24)).toContain('calc(100% - 24px)');
  });
});
