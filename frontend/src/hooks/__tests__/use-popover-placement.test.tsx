/**
 * Where a dropdown opens (4 Dec 2026): below its field when it fits, above
 * when it fits there, else on the roomier side, no taller than the room. The
 * room is what can be seen: the window, and every box around the field that
 * cuts off what overflows it. The community post form's pane cut off the
 * "Where it came from" list, which had measured only the window.
 *
 * jsdom lays nothing out: `place` puts each box where the test needs it.
 */
import { act, fireEvent, render, renderHook, screen } from '@/test/utils';
import SuggestionInput from '@/components/onboarding/SuggestionInput';
import CompanySelector from '@/components/super-admin/CompanySelector';
import {
  alignIn,
  placeIn,
  roomStyle,
  usePopoverPlacement,
  visibleSpan,
  visibleSpanX,
  widthStyle,
} from '../use-popover-placement';

/** Puts a box on the screen at `top`, `height` tall, with a `border` */
function place(el: Element, top: number, height: number, border = 0) {
  el.getBoundingClientRect = () =>
    ({
      top,
      bottom: top + height,
      left: 0,
      right: 300,
      width: 300,
      height,
      x: 0,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(el, 'clientTop', { configurable: true, value: border });
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: height - 2 * border });
}

/** A box in `parent`, with these styles */
function box(style: string, parent: Element = document.body): HTMLDivElement {
  const el = document.createElement('div');
  el.setAttribute('style', style);
  parent.append(el);
  return el;
}

/** jsdom's window: 768px tall */
const WINDOW = { top: 0, bottom: 768 };

afterEach(() => document.body.replaceChildren());

describe('choosing the side', () => {
  const field = { top: 300, bottom: 340 };

  it('opens below when it fits there', () => {
    expect(placeIn(field, { top: 0, bottom: 600 }, 200)).toEqual({ side: 'bottom' });
    // Exactly enough, with the gap kept from the edge
    expect(placeIn(field, { top: 0, bottom: 548 }, 200)).toEqual({ side: 'bottom' });
  });

  it('opens above when only that side has room', () => {
    expect(placeIn(field, { top: 0, bottom: 400 }, 200)).toEqual({ side: 'top' });
  });

  it('takes the roomier side, as tall as the room there, when neither has enough', () => {
    // 192 above and 52 below, less the gap
    expect(placeIn(field, { top: 100, bottom: 400 }, 300)).toEqual({ side: 'top', room: 192 });
    expect(placeIn(field, { top: 250, bottom: 600 }, 300)).toEqual({ side: 'bottom', room: 252 });
  });

  it('never squeezes it below 120px', () => {
    expect(placeIn(field, { top: 250, bottom: 400 }, 300)).toEqual({ side: 'bottom', room: 120 });
  });

  it('gives the list its room as a max-height, never more than its own', () => {
    expect(roomStyle(undefined, '12rem')).toBeUndefined();
    expect(roomStyle(150)).toEqual({ maxHeight: '150px' });
    expect(roomStyle(150, '12rem')).toEqual({ maxHeight: 'min(12rem, 150px)' });
  });
});

describe('what can be seen', () => {
  it('is the window when nothing around the field cuts anything off', () => {
    const field = box('position: relative');
    expect(visibleSpan(field)).toEqual(WINDOW);
  });

  it('ends where the pane the field scrolls in ends', () => {
    const pane = box('overflow-y: auto; position: relative');
    place(pane, 100, 500);
    const field = box('position: relative', box('', pane));
    expect(visibleSpan(field)).toEqual({ top: 100, bottom: 600 });
    // Inside the pane's border
    place(pane, 100, 500, 2);
    expect(visibleSpan(field)).toEqual({ top: 102, bottom: 598 });
  });

  it('is what every pane around it leaves', () => {
    const outer = box('overflow-y: auto');
    place(outer, 50, 600);
    const inner = box('overflow-y: hidden; position: relative', outer);
    place(inner, 100, 600);
    const field = box('position: relative', inner);
    expect(visibleSpan(field)).toEqual({ top: 100, bottom: 650 });
  });

  it('leaves out a pane an absolute panel hangs out of, as the browser does', () => {
    const pane = box('overflow-y: auto');
    place(pane, 100, 300);
    const panel = box('position: absolute', pane);
    const field = box('position: relative', panel);
    // The panel is placed against the page, past the pane: not cut off by it
    expect(visibleSpan(field)).toEqual(WINDOW);
    // Placed against the pane, it is
    pane.style.position = 'relative';
    expect(visibleSpan(field)).toEqual({ top: 100, bottom: 400 });
  });

  it('leaves out what’s around a fixed dialog, unless the dialog is placed against it', () => {
    const page = box('overflow-y: auto');
    place(page, 0, 300);
    const dialog = box('position: fixed; overflow-y: auto', page);
    place(dialog, 200, 500);
    const field = box('position: relative', dialog);
    expect(visibleSpan(field)).toEqual({ top: 200, bottom: 700 });
    page.style.transform = 'translateX(0)';
    expect(visibleSpan(field)).toEqual({ top: 200, bottom: 300 });
  });

  it('is the window for a list drawn in a portal, whatever the field is in', () => {
    const pane = box('overflow-y: auto; position: relative');
    place(pane, 100, 300);
    const field = box('position: relative', pane);
    expect(visibleSpan(field, true)).toEqual(WINDOW);
  });
});

describe('the hook', () => {
  /** A field 40px tall at `top`, in a pane from 100 to 400 */
  const fieldInPane = (top: number) => {
    const pane = box('overflow-y: auto; position: relative');
    place(pane, 100, 300);
    const field = box('position: relative', pane);
    place(field, top, 40);
    return { current: field };
  };

  it('measures as the list opens: up from a field at the bottom of a pane', () => {
    const ref = fieldInPane(330);
    const { result, rerender } = renderHook(({ open }) => usePopoverPlacement(ref, open, 220), {
      initialProps: { open: false },
    });
    expect(result.current).toEqual({ side: 'bottom', align: 'left' });
    rerender({ open: true });
    // 222px above it in the pane, 22 below: the window's 390 below don't count
    expect(result.current).toEqual({ side: 'top', align: 'left' });
  });

  it('measures against the window only for a list drawn in a portal', () => {
    const ref = fieldInPane(330);
    const { result } = renderHook(() => usePopoverPlacement(ref, true, 220, { fixed: true }));
    expect(result.current).toEqual({ side: 'bottom', align: 'left' });
  });
});

/** Puts a box on the screen from `left`, `width` wide, with a `border` */
function placeX(el: Element, left: number, width: number, border = 0) {
  const rect = el.getBoundingClientRect();
  el.getBoundingClientRect = () =>
    ({
      ...rect,
      left,
      right: left + width,
      width,
      x: left,
      toJSON: () => ({}),
    }) as DOMRect;
  Object.defineProperty(el, 'clientLeft', { configurable: true, value: border });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: width - 2 * border });
}

/** A 375px phone's screen */
const PHONE = { left: 0, right: 375 };

describe('choosing the edge it hangs from (a phone’s screen, 6 Dec 2026)', () => {
  it('hangs from the edge asked for when it fits from there', () => {
    expect(alignIn({ left: 20, right: 340 }, PHONE, 300, 'left')).toEqual({ align: 'left' });
    expect(alignIn({ left: 300, right: 360 }, PHONE, 192, 'right')).toEqual({ align: 'right' });
  });

  it('hangs from the other edge when only from there does it fit', () => {
    // A Contact button that wrapped to the left of a card: its menu grows rightwards
    expect(alignIn({ left: 16, right: 100 }, PHONE, 192, 'right')).toEqual({ align: 'left' });
    // A field on the right of the screen: its list grows leftwards
    expect(alignIn({ left: 250, right: 360 }, PHONE, 224, 'left')).toEqual({ align: 'right' });
  });

  it('is as wide as the room on the roomier edge when it fits from neither', () => {
    // The home page's location box: 352px of places from a field 31px in
    expect(alignIn({ left: 31, right: 346 }, PHONE, 352, 'left')).toEqual({
      align: 'right',
      width: 338,
    });
    expect(alignIn({ left: 20, right: 300 }, PHONE, 352, 'left')).toEqual({
      align: 'left',
      width: 347,
    });
  });

  it('gives that room to the list as a max-width, never more than its own', () => {
    expect(widthStyle(undefined)).toBeUndefined();
    expect(widthStyle(338)).toEqual({ maxWidth: '338px' });
    expect(widthStyle(338, '22rem')).toEqual({ maxWidth: 'min(22rem, 338px)' });
  });
});

describe('what can be seen across', () => {
  const innerWidth = window.innerWidth;
  beforeEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 });
  });
  afterEach(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: innerWidth });
  });

  it('is the window when nothing around the field cuts anything off', () => {
    const field = box('position: relative');
    expect(visibleSpanX(field)).toEqual(PHONE);
  });

  it('ends where a box that hides what overflows it sideways ends', () => {
    const card = box('overflow-x: hidden; position: relative');
    placeX(card, 16, 300, 1);
    const field = box('position: relative', card);
    expect(visibleSpanX(field)).toEqual({ left: 17, right: 315 });
    // A portal's list: the window only
    expect(visibleSpanX(field, true)).toEqual(PHONE);
  });

  it('keeps the home page’s location list on a phone’s screen', () => {
    const field = box('position: relative');
    place(field, 300, 40);
    placeX(field, 31, 315);
    const ref = { current: field };
    const { result } = renderHook(() => usePopoverPlacement(ref, true, 220, { width: 352 }));
    expect(result.current).toEqual({ side: 'bottom', align: 'right', width: 338 });
    // Without the width it wants, only the edge asked for
    const { result: plain } = renderHook(() =>
      usePopoverPlacement(ref, true, 220, { align: 'right' }),
    );
    expect(plain.current).toEqual({ side: 'bottom', align: 'right' });
  });
});

describe('the community post form’s “Where it came from”', () => {
  const sources = ['WhatsApp group', 'WhatsApp channel', 'Email', 'Phone call', 'Social media'];

  /** The field at `fieldTop`, in a pane from 100 down `paneHeight`; its list, opened */
  function openIn(paneHeight: number, fieldTop: number): HTMLElement {
    render(
      <div data-testid="pane" style={{ overflowY: 'auto', position: 'relative' }}>
        <SuggestionInput
          label="Where it came from"
          value=""
          suggestions={sources}
          emptySuggestions={sources}
          onChange={() => {}}
        />
      </div>,
    );
    place(screen.getByTestId('pane'), 100, paneHeight);
    const input = screen.getByRole('combobox');
    place(input.parentElement as HTMLElement, fieldTop, 40);
    fireEvent.focus(input);
    return screen.getByRole('listbox');
  }

  it('opens up when the pane ends below the field, though the window goes on', () => {
    // The pane ends at 450 and the window at 768: 348px below in the window,
    // 22 in the pane. Measuring the window, it opened down into the pane's edge
    const list = openIn(350, 380);
    expect(list).toHaveClass('bottom-full');
    expect(list).not.toHaveClass('top-full');
    expect(list.style.maxHeight).toBe('');
  });

  it('opens down when there’s room below', () => {
    expect(openIn(500, 150)).toHaveClass('top-full');
  });

  it('fits a pane with room on neither side, scrolling inside', () => {
    // 162px above and 142 below, less the gap: neither has its 220
    const list = openIn(360, 270);
    expect(list).toHaveClass('bottom-full');
    expect(list.style.maxHeight).toBe('min(12rem, 162px)');
  });
});

describe('a list that hangs from its input, not the error under it', () => {
  it('opens from the company field’s own box, above when the dialog has no room below', async () => {
    const search = jest.fn().mockResolvedValue([]);
    render(
      <div data-testid="dialog" style={{ overflowY: 'auto', position: 'relative' }}>
        <CompanySelector
          value={null}
          onChange={() => {}}
          error="Choose a company"
          search={search}
        />
      </div>,
    );
    place(screen.getByTestId('dialog'), 100, 400);
    const input = screen.getByRole('textbox');
    const fieldBox = input.parentElement as HTMLElement;
    place(fieldBox, 440, 44);
    await act(async () => {
      fireEvent.focus(input);
    });
    const list = await screen.findByText('No companies found.');
    const panel = list.parentElement as HTMLElement;
    expect(fieldBox).toContainElement(panel);
    expect(panel).toHaveClass('bottom-full');
    // The error stays under the field, out of the list's box
    expect(fieldBox).not.toContainElement(screen.getByText('Choose a company'));
  });
});
