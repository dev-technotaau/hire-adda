/**
 * The Flow builder's newer components (src/lib/wa-flow-json.ts): file pickers
 * (answers read at the end, never carried), calendar ranges, chips, images,
 * menu screens (NavigationList) and "shown only when" (If), written, read back
 * and checked against Meta's rules.
 */

import {
  buildFlowJson,
  builderProblems,
  checkFlowJson,
  parseFlowJson,
  type FlowField,
  type FlowModel,
} from './wa-flow-json';

type Json = Record<string, unknown>;

const field = (f: Partial<FlowField> & Pick<FlowField, 'kind'>): FlowField => ({
  key: `k-${f.name ?? f.kind}`,
  required: true,
  ...f,
});

function model(): FlowModel {
  return {
    screens: [
      {
        key: 's1',
        id: 'START',
        title: 'Start',
        footerLabel: 'Continue',
        next: 'MENU',
        fields: [
          field({
            kind: 'photo',
            name: 'photos',
            label: 'Your photos',
            minUploads: 1,
            maxUploads: 3,
          }),
          field({
            kind: 'radio',
            name: 'size',
            label: 'Size',
            options: [
              { id: 'small', title: 'Small' },
              { id: 'large', title: 'Large' },
            ],
          }),
          field({
            kind: 'body',
            text: 'Large ones ship later',
            visibleWhen: { name: 'size', equals: 'large' },
          }),
        ],
      },
      {
        key: 's2',
        id: 'MENU',
        title: 'Pick',
        footerLabel: '',
        next: null,
        fields: [],
        menu: {
          name: 'topic',
          label: 'What next?',
          items: [
            { key: 'm1', id: 'book', title: 'Book a slot', next: 'BOOK' },
            { key: 'm2', id: 'ask', title: 'Ask us', next: 'ASK' },
          ],
        },
      },
      {
        key: 's3',
        id: 'BOOK',
        title: 'Book',
        footerLabel: 'Book',
        next: null,
        fields: [
          field({
            kind: 'calendar',
            name: 'stay',
            label: '',
            calendarMode: 'range',
            startLabel: 'Check in',
            endLabel: 'Check out',
          }),
          field({
            kind: 'chips',
            name: 'extras',
            label: 'Extras',
            options: [
              { id: 'breakfast', title: 'Breakfast' },
              { id: 'parking', title: 'Parking' },
            ],
          }),
        ],
      },
      {
        key: 's4',
        id: 'ASK',
        title: 'Ask',
        footerLabel: 'Send',
        next: null,
        fields: [field({ kind: 'textarea', name: 'question', label: 'Your question' })],
      },
    ],
  };
}

const screenOf = (design: Json, id: string) =>
  (design.screens as Json[]).find((s) => s.id === id) as Json;
const childrenOf = (s: Json) => ((s.layout as Json).children as Json[]) ?? [];
const footerOf = (s: Json) => childrenOf(s).find((c) => c.type === 'Footer') as Json;

describe('building the newer components', () => {
  const design = buildFlowJson(model()) as Json;

  it('never carries a file answer; the completion reads it off its screen', () => {
    const start = footerOf(screenOf(design, 'START'))['on-click-action'] as Json;
    expect(start.payload).toEqual({ size: '${form.size}' });
    const book = footerOf(screenOf(design, 'BOOK'))['on-click-action'] as Json;
    expect(book).toEqual({
      name: 'complete',
      payload: {
        size: '${data.size}',
        topic: '${data.topic}',
        stay: '${form.stay}',
        extras: '${form.extras}',
        photos: '${screen.START.form.photos}',
      },
    });
  });

  it('shows a component only when an answer is something (If)', () => {
    expect(childrenOf(screenOf(design, 'START'))[2]).toEqual({
      type: 'If',
      condition: "${form.size} == 'large'",
      then: [{ type: 'TextBody', text: 'Large ones ship later' }],
    });
  });

  it('writes a menu screen as a NavigationList whose items carry the answers on', () => {
    const menu = screenOf(design, 'MENU');
    expect(menu.terminal).toBeUndefined();
    const nav = childrenOf(menu)[0];
    expect(childrenOf(menu)).toHaveLength(1);
    expect((nav['list-items'] as Json[])[0]).toEqual({
      id: 'book',
      'main-content': { title: 'Book a slot' },
      'on-click-action': {
        name: 'navigate',
        next: { type: 'screen', name: 'BOOK' },
        payload: { size: '${data.size}', topic: 'book' },
      },
    });
  });

  it('declares a range as an object, and chips as a list', () => {
    const book = screenOf(design, 'BOOK');
    const calendar = childrenOf(book)[0];
    expect(calendar).toMatchObject({
      type: 'CalendarPicker',
      mode: 'range',
      label: { 'start-date': 'Check in', 'end-date': 'Check out' },
    });
    expect(childrenOf(book)[1]).toMatchObject({ type: 'ChipsSelector', name: 'extras' });
  });

  it('reads its own design back unchanged', () => {
    const parsed = parseFlowJson(design);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(buildFlowJson(parsed.model)).toEqual(design);
  });

  it('passes its own checks and Meta rules', () => {
    expect(builderProblems(model())).toEqual([]);
    expect(checkFlowJson(design)).toEqual([]);
  });
});

describe('what a screen may hold', () => {
  it('refuses a photo picker beside a document picker, and four images', () => {
    const m = model();
    m.screens[3].fields.push(
      field({ kind: 'photo', name: 'pics', label: 'Pics' }),
      field({ kind: 'document', name: 'docs', label: 'Docs' }),
    );
    const messages = builderProblems(m).map((p) => p.message);
    expect(messages).toContain("A photo picker and a document picker can't share a screen");
    const design = buildFlowJson(m);
    expect(checkFlowJson(design)).toContain(
      "Screen ASK: a PhotoPicker and a DocumentPicker can't share a screen",
    );
  });

  it('refuses a menu item that goes back up', () => {
    const m = model();
    m.screens[1].menu!.items[0].next = 'START';
    expect(builderProblems(m).map((p) => p.message)).toContain(
      'Item 1 can only go on to a screen further down',
    );
  });

  it('refuses a condition on an answer that is not above it', () => {
    const m = model();
    m.screens[0].fields[2].visibleWhen = { name: 'question', equals: 'x' };
    expect(builderProblems(m).map((p) => p.message)).toContain(
      'Shown only when: pick a dropdown, single choice or opt-in above it',
    );
  });

  it('needs Flow JSON 6.3 for chips', () => {
    const design = { ...(buildFlowJson(model()) as Json), version: '6.2' };
    expect(checkFlowJson(design)).toContain(
      'Screen BOOK, ChipsSelector "extras": needs Flow JSON 6.3 or later',
    );
  });
});

describe('choices kept up to date (a list from our endpoint)', () => {
  function listModel(): FlowModel {
    return {
      screens: [
        {
          key: 'a',
          id: 'NAME',
          title: 'Name',
          footerLabel: 'Next',
          next: 'BRANCH',
          fields: [field({ kind: 'text', name: 'full_name', label: 'Name', inputType: 'text' })],
        },
        {
          key: 'b',
          id: 'BRANCH',
          title: 'Branch',
          footerLabel: 'Send',
          next: null,
          fields: [
            field({
              kind: 'dropdown',
              name: 'branch',
              label: 'Branch',
              options: [],
              listKey: 'branches',
            }),
          ],
        },
      ],
    };
  }

  it('asks the endpoint for the screen with the list, and reads the list as data', () => {
    const design = buildFlowJson(listModel()) as Json;
    expect(design.data_api_version).toBe('3.0');
    expect(design.routing_model).toEqual({ NAME: ['BRANCH'], BRANCH: [] });
    expect(footerOf(screenOf(design, 'NAME'))['on-click-action']).toEqual({
      name: 'data_exchange',
      payload: { full_name: '${form.full_name}', __next: 'BRANCH' },
    });
    const branch = screenOf(design, 'BRANCH');
    expect(Object.keys(branch.data as Json).sort()).toEqual(['full_name', 'list_branches']);
    expect(childrenOf(branch)[0]['data-source']).toBe('${data.list_branches}');
    expect(checkFlowJson(design)).toEqual([]);
  });

  it('reads its own list design back', () => {
    const design = buildFlowJson(listModel());
    const parsed = parseFlowJson(design);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.model.screens[1].fields[0].listKey).toBe('branches');
      expect(buildFlowJson(parsed.model)).toEqual(design);
    }
  });
});
