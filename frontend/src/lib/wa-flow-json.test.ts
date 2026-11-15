/**
 * Tests for the Flows page's design library (src/lib/wa-flow-json.ts): the
 * visual builder's model and the Flow JSON it writes, reading a design back
 * into the builder, the checks run before an upload, and Meta's report
 * grouped by screen.
 *
 * A wrong design here reaches Meta as a draft that won't publish, or as a form
 * whose submission is missing answers, so the written JSON is checked whole.
 */

import {
  addScreen,
  buildFlowJson,
  builderProblems,
  checkFlowJson,
  metaProblemsByScreen,
  moveScreen,
  nameFromLabel,
  newField,
  parseFlowJson,
  removeScreen,
  renameScreen,
  screenIdFromTitle,
  type FlowModel,
} from './wa-flow-json';

/** Two screens: a name and a choice, then a date and an opt-in. */
function twoScreens(): FlowModel {
  return {
    screens: [
      {
        key: 's1',
        id: 'DETAILS',
        title: 'Your details',
        fields: [
          { key: 'f0', kind: 'heading', text: 'Book a visit' },
          { key: 'f1', kind: 'text', name: 'name', label: 'Your name', required: true },
          {
            key: 'f2',
            kind: 'radio',
            name: 'branch',
            label: 'Which branch',
            required: true,
            options: [
              { id: 'north', title: 'North' },
              { id: 'south', title: 'South', description: 'Near the station' },
            ],
          },
        ],
        footerLabel: 'Continue',
        next: 'WHEN',
      },
      {
        key: 's2',
        id: 'WHEN',
        title: 'When',
        fields: [
          {
            key: 'f3',
            kind: 'date',
            name: 'day',
            label: 'Day',
            required: true,
            minDate: '2026-01-01',
          },
          { key: 'f4', kind: 'optin', name: 'updates', label: 'Send me updates', required: false },
          {
            key: 'f5',
            kind: 'checkbox',
            name: 'needs',
            label: 'Anything else',
            required: false,
            options: [{ id: 'parking', title: 'Parking' }],
          },
        ],
        footerLabel: 'Submit',
        next: null,
      },
    ],
  };
}

type Screen = {
  id: string;
  terminal?: boolean;
  data?: Record<string, Record<string, unknown>>;
  layout: { children: Array<Record<string, unknown>> };
};
const screensOf = (design: Record<string, unknown>) => design.screens as Screen[];
const footerOf = (s: Screen) => s.layout.children.find((c) => c.type === 'Footer')!;

describe('buildFlowJson', () => {
  it('carries every answer forward, so the completion hands all of them over', () => {
    const design = buildFlowJson(twoScreens());
    const [first, last] = screensOf(design);

    expect(design.version).toBe('7.0');
    expect(first.terminal).toBeUndefined();
    expect(first.data).toBeUndefined();
    expect(footerOf(first)['on-click-action']).toEqual({
      name: 'navigate',
      next: { type: 'screen', name: 'WHEN' },
      payload: { name: '${form.name}', branch: '${form.branch}' },
    });

    expect(last.terminal).toBe(true);
    expect(last.data).toEqual({
      name: { type: 'string', __example__: 'Your name' },
      branch: { type: 'string', __example__: 'north' },
    });
    expect(footerOf(last)['on-click-action']).toEqual({
      name: 'complete',
      payload: {
        name: '${data.name}',
        branch: '${data.branch}',
        day: '${form.day}',
        updates: '${form.updates}',
        needs: '${form.needs}',
      },
    });
  });

  it('writes each component with its settings, and only the ones set', () => {
    const [first, last] = screensOf(buildFlowJson(twoScreens()));

    expect(first.layout.children[0]).toEqual({ type: 'TextHeading', text: 'Book a visit' });
    expect(first.layout.children[1]).toEqual({
      type: 'TextInput',
      name: 'name',
      label: 'Your name',
      required: true,
      'input-type': 'text',
    });
    expect(first.layout.children[2]['data-source']).toEqual([
      { id: 'north', title: 'North' },
      { id: 'south', title: 'South', description: 'Near the station' },
    ]);
    expect(last.layout.children[0]).toEqual({
      type: 'DatePicker',
      name: 'day',
      label: 'Day',
      required: true,
      'min-date': '2026-01-01',
    });
    expect(last.layout.children[1]).toEqual({
      type: 'OptIn',
      name: 'updates',
      label: 'Send me updates',
      required: false,
    });
  });

  it('writes a design Meta’s documented rules accept', () => {
    expect(builderProblems(twoScreens())).toEqual([]);
    expect(checkFlowJson(buildFlowJson(twoScreens()))).toEqual([]);
  });
});

describe('parseFlowJson', () => {
  it('reads back what the builder wrote, the same design again', () => {
    const design = buildFlowJson(twoScreens());

    const parsed = parseFlowJson(design);

    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(buildFlowJson(parsed.model)).toEqual(design);
    expect(parsed.model.screens.map((s) => [s.id, s.next])).toEqual([
      ['DETAILS', 'WHEN'],
      ['WHEN', null],
    ]);
  });

  it('leaves a dynamic flow to the JSON editor', () => {
    const parsed = parseFlowJson({ ...buildFlowJson(twoScreens()), data_api_version: '3.0' });

    expect(parsed).toEqual({
      ok: false,
      reason: 'it asks an endpoint for its screens (a dynamic flow)',
    });
  });

  it('leaves components and settings it does not draw to the JSON editor', () => {
    const design = buildFlowJson(twoScreens());
    screensOf(design)[0].layout.children.unshift({ type: 'EmbeddedLink', text: 'Terms' });
    expect(parseFlowJson(design)).toMatchObject({
      ok: false,
      reason: 'screen DETAILS uses EmbeddedLink',
    });

    const withPattern = buildFlowJson(twoScreens());
    screensOf(withPattern)[0].layout.children[1].pattern = '^[a-z]+$';
    expect(parseFlowJson(withPattern)).toMatchObject({
      ok: false,
      reason: "screen DETAILS's TextInput uses pattern",
    });
  });

  it('leaves answers passed along another way to the JSON editor', () => {
    const design = buildFlowJson(twoScreens());
    const action = footerOf(screensOf(design)[0])['on-click-action'] as Record<string, unknown>;
    action.payload = { full_name: '${form.name}', branch: '${form.branch}' };

    expect(parseFlowJson(design)).toMatchObject({
      ok: false,
      reason: 'screen DETAILS passes its answers on in its own way',
    });
  });
});

describe('builderProblems', () => {
  it('names each problem on its screen and field', () => {
    const model = twoScreens();
    model.screens[0].id = 'DETAILS_2';
    model.screens[1].fields[0].name = 'name';
    model.screens[1].fields[0].label = 'A label far longer than forty characters for a date';
    model.screens[0].fields[2].options = [];

    const problems = builderProblems(model);

    expect(problems).toEqual(
      expect.arrayContaining([
        {
          screenKey: 's1',
          message: 'The screen id takes letters and _ only (no digits or spaces)',
        },
        {
          screenKey: 's1',
          fieldKey: 'f1',
          message: 'Another question\'s answer is also called "name"',
        },
        {
          screenKey: 's2',
          fieldKey: 'f3',
          message: 'The label shows 40 characters at most',
        },
        { screenKey: 's1', fieldKey: 'f2', message: '1 to 20 choices' },
      ]),
    );
  });

  it('finds a screen no customer would reach, and a link that goes back', () => {
    const model = twoScreens();
    model.screens[0].next = null;
    expect(builderProblems(model)).toContainEqual({
      screenKey: 's2',
      message: 'No screen goes on to it, so no customer would ever see it',
    });

    const back = twoScreens();
    back.screens[1].next = 'DETAILS';
    expect(builderProblems(back)).toContainEqual({
      screenKey: 's2',
      message: 'It can only go on to a screen further down',
    });
  });

  it('keeps flow_token for WhatsApp, and dates in order', () => {
    const model = twoScreens();
    model.screens[0].fields[1].name = 'flow_token';
    model.screens[1].fields[0].maxDate = '2025-12-31';

    const messages = builderProblems(model).map((p) => p.message);

    expect(messages).toContain('"flow_token" is a name WhatsApp keeps for itself');
    expect(messages).toContain('The earliest date is after the latest');
  });
});

describe('names and ids', () => {
  it('spells digits out, since Meta refuses them in a screen id', () => {
    expect(screenIdFromTitle('Screen 2', new Set())).toBe('SCREEN_TWO');
    expect(screenIdFromTitle('Your details', new Set(['YOUR_DETAILS']))).toBe('YOUR_DETAILS_TWO');
    expect(screenIdFromTitle('Success', new Set())).toBe('SUCCESS_TWO');
    expect(screenIdFromTitle('123', new Set())).toBe('ONE_TWO_THREE');
  });

  it("makes an answer name from the label, unlike the others and never WhatsApp's own", () => {
    expect(nameFromLabel('Your e-mail', new Set())).toBe('your_e_mail');
    expect(nameFromLabel('Phone', new Set(['phone', 'phone_two']))).toBe('phone_three');
    expect(nameFromLabel('Flow token', new Set())).toBe('flow_token_two');
    expect(nameFromLabel('', new Set())).toBe('answer');
  });

  it('gives a new question a free name and two choices', () => {
    const field = newField('dropdown', new Set(['choose_one']));

    expect(field).toMatchObject({
      kind: 'dropdown',
      label: 'Choose one',
      name: 'choose_one_two',
      autoName: true,
      required: true,
    });
    expect(field.options?.map((o) => o.id)).toEqual(['first_choice', 'second_choice']);
  });
});

describe('screen edits', () => {
  it('adds a screen after the last, which now goes on to it', () => {
    const one: FlowModel = { screens: [twoScreens().screens[1]] };

    const { model } = addScreen(one);

    expect(model.screens.map((s) => [s.id, s.next, s.footerLabel])).toEqual([
      ['WHEN', 'SCREEN_TWO', 'Continue'],
      ['SCREEN_TWO', null, 'Submit'],
    ]);
  });

  it('removes a screen and links past it', () => {
    const { model } = addScreen(twoScreens());

    const removed = removeScreen(model, model.screens[1].key);

    expect(removed.screens.map((s) => [s.id, s.next, s.footerLabel])).toEqual([
      ['DETAILS', 'SCREEN_THREE', 'Continue'],
      ['SCREEN_THREE', null, 'Submit'],
    ]);
  });

  it('moves a screen and keeps the order running, "Submit" on the last', () => {
    const moved = moveScreen(twoScreens(), 's2', -1);

    expect(moved.screens.map((s) => [s.id, s.next, s.footerLabel])).toEqual([
      ['WHEN', 'DETAILS', 'Continue'],
      ['DETAILS', null, 'Submit'],
    ]);
  });

  it('renames a screen, and the link to it follows', () => {
    const renamed = renameScreen(twoScreens(), 's2', 'PICK_A_DAY');

    expect(renamed.screens.map((s) => [s.id, s.next])).toEqual([
      ['DETAILS', 'PICK_A_DAY'],
      ['PICK_A_DAY', null],
    ]);
  });
});

describe('checkFlowJson', () => {
  it('finds undeclared data, missing examples and a digit in a screen id', () => {
    const problems = checkFlowJson({
      version: '7.0',
      screens: [
        {
          id: 'START_1',
          terminal: true,
          data: { city: { type: 'string' } },
          layout: {
            type: 'SingleColumnLayout',
            children: [
              { type: 'TextBody', text: '${data.town}' },
              {
                type: 'Footer',
                label: 'Done',
                'on-click-action': { name: 'complete', payload: {} },
              },
            ],
          },
        },
      ],
    });

    expect(problems).toEqual([
      'Screen START_1: the id takes letters and _ only',
      'Screen START_1: data.city needs an __example__',
      'Screen START_1: ${data.town} is not declared',
    ]);
  });

  it('reads the questions inside a Form and the buttons inside an If', () => {
    const footer = (label: string) => ({
      type: 'Footer',
      label,
      'on-click-action': { name: 'complete', payload: { city: '${form.city}' } },
    });
    const problems = checkFlowJson({
      version: '6.0',
      screens: [
        {
          id: 'START',
          terminal: true,
          layout: {
            type: 'SingleColumnLayout',
            children: [
              {
                type: 'Form',
                name: 'form',
                children: [
                  { type: 'TextInput', name: 'city', label: 'City' },
                  {
                    type: 'If',
                    condition: '${form.city} != ""',
                    then: [footer('Send')],
                    else: [footer('Skip')],
                  },
                ],
              },
            ],
          },
        },
      ],
    });

    expect(problems).toEqual([]);
  });
});

describe('metaProblemsByScreen', () => {
  it("groups Meta's report by screen and says where in words", () => {
    const design = buildFlowJson(twoScreens());

    const groups = metaProblemsByScreen(
      [
        {
          error: 'INVALID_PROPERTY_VALUE',
          message: 'Invalid value found for property label.',
          line_start: 40,
          column_start: 9,
          pointers: [{ path: 'screens[1].layout.children[0].label' }],
        },
        { error: 'MISSING_PROPERTY', message: 'Missing property version.' },
        {
          message: 'Text too long.',
          pointers: [{ path: 'screens[0].layout.children[1].label' }],
        },
      ],
      design,
    );

    expect(groups).toEqual([
      {
        screen: 'DETAILS',
        problems: [
          {
            message: 'Text too long.',
            kind: null,
            where: 'TextInput "name" › label',
            line: null,
            column: null,
          },
        ],
      },
      {
        screen: 'WHEN',
        problems: [
          {
            message: 'Invalid value found for property label.',
            kind: 'INVALID_PROPERTY_VALUE',
            where: 'DatePicker "day" › label',
            line: 40,
            column: 9,
          },
        ],
      },
      {
        screen: null,
        problems: [
          {
            message: 'Missing property version.',
            kind: 'MISSING_PROPERTY',
            where: null,
            line: null,
            column: null,
          },
        ],
      },
    ]);
  });
});

describe('formatting in a Flow', () => {
  const screen = (fields: FlowModel['screens'][number]['fields']): FlowModel => ({
    screens: [{ key: 's1', id: 'INFO', title: 'Info', fields, footerLabel: 'Done', next: null }],
  });
  const children = (design: Record<string, unknown>): Array<Record<string, unknown>> =>
    (design.screens as Array<{ layout: { children: Array<Record<string, unknown>> } }>)[0].layout
      .children;

  it('writes markdown on a formatted text, and a rich text block as RichText', () => {
    const design = buildFlowJson(
      screen([{ key: 'f1', kind: 'body', text: 'A **bold** start', markdown: true }]),
    );
    expect(children(design)[0]).toEqual({
      type: 'TextBody',
      text: 'A **bold** start',
      markdown: true,
    });
    const rich = buildFlowJson(screen([{ key: 'f1', kind: 'rich', text: '# Terms\n\n+ One' }]));
    expect(children(rich)[0]).toEqual({ type: 'RichText', text: '# Terms\n\n+ One' });
  });

  it('reads both back, a rich text block kept as lines when it came that way', () => {
    const caption = buildFlowJson(
      screen([{ key: 'f1', kind: 'caption', text: '~~Old~~ new', markdown: true }]),
    );
    const parsed = parseFlowJson(caption);
    expect(parsed.ok && parsed.model.screens[0].fields[0]).toMatchObject({
      kind: 'caption',
      markdown: true,
    });

    const asLines = buildFlowJson(
      screen([{ key: 'f1', kind: 'rich', text: '# Terms\n+ One', richLines: true }]),
    );
    expect(children(asLines)[0]).toEqual({ type: 'RichText', text: ['# Terms', '+ One'] });
    const back = parseFlowJson(asLines);
    expect(back.ok && back.model.screens[0].fields[0]).toMatchObject({
      kind: 'rich',
      text: '# Terms\n+ One',
      richLines: true,
    });

    // Text that shows data stays in the JSON editor
    const bound = buildFlowJson(screen([{ key: 'f1', kind: 'rich', text: 'x' }]));
    children(bound)[0].text = '${data.terms}';
    expect(parseFlowJson(bound)).toMatchObject({ ok: false });
  });

  it('keeps a rich text block alone on its screen', () => {
    const model = screen([
      { key: 'f1', kind: 'rich', text: '# Terms' },
      { key: 'f2', kind: 'optin', name: 'agree', label: 'I agree', required: false },
    ]);
    expect(builderProblems(model).map((p) => p.message)).toContain(
      'A rich text block must be the only thing on its screen (the button aside): move the rest to another screen',
    );
    expect(checkFlowJson(buildFlowJson(model))).toContain(
      'Screen INFO: a RichText must be the only component on its screen (a Footer aside)',
    );
  });

  it('checks the Flow JSON version that markdown and RichText need', () => {
    const design = buildFlowJson(screen([{ key: 'f1', kind: 'rich', text: '# Terms' }]));
    expect(checkFlowJson(design)).toEqual([]);
    expect(checkFlowJson({ ...design, version: '6.2' })).toContain(
      'Screen INFO: a RichText beside a Footer needs Flow JSON 6.3 or later',
    );
    const text = buildFlowJson(
      screen([{ key: 'f1', kind: 'body', text: '**x**', markdown: true }]),
    );
    expect(checkFlowJson({ ...text, version: '5.0' })).toContain(
      'Screen INFO, TextBody: markdown needs Flow JSON 5.1 or later',
    );
  });
});
