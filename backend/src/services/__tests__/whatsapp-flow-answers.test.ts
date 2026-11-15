import {
  describeFlowAnswers,
  flowFieldCatalog,
  humanizeFlowKey,
  rawFlowAnswers,
} from '../whatsapp-flow-answers';
import { hiringEnquiryDesign } from '../whatsapp-flow-sources/hiring-enquiry.design';

/** A design shaped like Meta's Flow Builder output: generated names, ids for options. */
const builderDesign = {
  version: '7.0',
  screens: [
    {
      id: 'QUESTION_ONE',
      layout: {
        type: 'SingleColumnLayout',
        children: [
          {
            type: 'Form',
            name: 'flow_path',
            children: [
              { type: 'TextInput', name: 'screen_0_Full_name_0', label: 'Your full name' },
              {
                type: 'Dropdown',
                name: 'screen_0_When_1',
                label: 'When can you start?',
                'data-source': [
                  { id: '0_This_week', title: 'This week' },
                  { id: '1_Next_month', title: 'Next month' },
                ],
              },
              {
                type: 'If',
                condition: '${form.screen_0_When_1} == "1_Next_month"',
                then: [{ type: 'TextArea', name: 'screen_0_Why_2', label: 'Why then?' }],
              },
              {
                type: 'CheckboxGroup',
                name: 'skills',
                label: 'Skills',
                'data-source': [
                  { id: 'drive', title: 'Driving' },
                  { id: 'cook', title: 'Cooking' },
                ],
              },
              { type: 'TextInput', name: 'city', label: '${data.city_label}' },
              {
                type: 'Footer',
                label: 'Submit',
                'on-click-action': {
                  name: 'complete',
                  payload: {
                    name: '${form.screen_0_Full_name_0}',
                    start: '${screen.QUESTION_ONE.form.screen_0_When_1}',
                    skills: '${form.skills}',
                    city: '${form.city}',
                  },
                },
              },
            ],
          },
        ],
      },
    },
  ],
};

describe('humanizeFlowKey', () => {
  it.each([
    ['screen_0_Full_name_1', 'Full name'],
    ['preferredTime', 'Preferred time'],
    ['email', 'Email'],
    ['job-title', 'Job title'],
    ['', ''],
  ])('%s reads "%s"', (key, label) => {
    expect(humanizeFlowKey(key)).toBe(label);
  });
});

describe('describeFlowAnswers', () => {
  const catalog = flowFieldCatalog(builderDesign);

  it('reads every answer under the label the form showed, options by their titles', () => {
    expect(
      describeFlowAnswers(
        {
          flow_token: 'watpl1.123.abc',
          name: 'Priya Sharma',
          start: '1_Next_month',
          screen_0_Why_2: 'Notice period',
          skills: ['drive', 'cook'],
        },
        catalog
      )
    ).toEqual([
      { key: 'name', label: 'Your full name', value: 'Priya Sharma' },
      { key: 'start', label: 'When can you start?', value: 'Next month' },
      { key: 'screen_0_Why_2', label: 'Why then?', value: 'Notice period' },
      { key: 'skills', label: 'Skills', value: 'Driving, Cooking' },
    ]);
  });

  it('tidies the key when the design gives no label, or only a bound one', () => {
    expect(
      describeFlowAnswers({ city: 'Ludhiana', screen_1_Pin_code_0: '141001' }, catalog)
    ).toEqual([
      { key: 'city', label: 'City', value: 'Ludhiana' },
      { key: 'screen_1_Pin_code_0', label: 'Pin code', value: '141001' },
    ]);
    // No design at all (a flow never synced)
    expect(describeFlowAnswers({ screen_0_Full_name_0: 'Priya' })[0].label).toBe('Full name');
  });

  it('writes out every kind of value', () => {
    const fields = describeFlowAnswers({
      agreed: true,
      declined: false,
      count: 3,
      blank: '',
      missing: null,
      photo: [{ file_name: 'licence.jpg', media_id: 'm1' }],
      address: { city: 'Ludhiana', pin_code: '141001' },
      empty: [],
    });
    expect(Object.fromEntries(fields.map((f) => [f.key, f.value]))).toEqual({
      agreed: 'Yes',
      declined: 'No',
      count: '3',
      blank: '—',
      missing: '—',
      photo: 'licence.jpg',
      address: 'City: Ludhiana, Pin code: 141001',
      empty: '—',
    });
  });

  it('lets a caller name what the design cannot, without tripping on built-in names', () => {
    const fields = describeFlowAnswers(
      { plan: 'talk', constructor: 'constructor', note: 'toString' },
      new Map(),
      {
        plan: { label: 'Interested in', values: { talk: 'Talk to our team first' } },
        note: { values: {} },
      }
    );
    expect(fields).toEqual([
      { key: 'plan', label: 'Interested in', value: 'Talk to our team first' },
      { key: 'constructor', label: 'Constructor', value: 'constructor' },
      { key: 'note', label: 'Note', value: 'toString' },
    ]);
  });

  it('is empty for anything that is not an answers object', () => {
    expect(describeFlowAnswers(null)).toEqual([]);
    expect(describeFlowAnswers('{"a":1}')).toEqual([]);
    expect(describeFlowAnswers([1, 2])).toEqual([]);
  });

  it('reads the hiring enquiry form as the employer filled it in', () => {
    const fields = describeFlowAnswers(
      {
        flow_token: 'hfd1.x',
        company: 'Acme Logistics',
        openings: 'n6_10',
        timeline: 'IMMEDIATE',
        message: 'Night shift',
      },
      flowFieldCatalog(hiringEnquiryDesign())
    );
    expect(fields).toEqual([
      { key: 'company', label: 'Company name', value: 'Acme Logistics' },
      { key: 'openings', label: 'How many people', value: '6 to 10 people' },
      { key: 'timeline', label: 'When you need them', value: 'Immediately' },
      { key: 'message', label: 'Anything else?', value: 'Night shift' },
    ]);
  });
});

describe('rawFlowAnswers', () => {
  it('keeps the answers as sent, minus our token', () => {
    expect(rawFlowAnswers({ flow_token: 't', a: 1 })).toEqual({ a: 1 });
    expect(rawFlowAnswers(null)).toEqual({});
  });
});
