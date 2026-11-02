import { industryOptions } from '../industry-options';

describe('industryOptions', () => {
  it('lists the most held first, then by name', () => {
    expect(
      industryOptions([
        { industry: 'Banking', count: 10 },
        { industry: 'Insurance', count: 56 },
        { industry: 'Automotive', count: 10 },
      ]).map((option) => option.value)
    ).toEqual(['Insurance', 'Automotive', 'Banking']);
  });

  it('reads an escaped name, and keeps it as stored for the search', () => {
    expect(industryOptions([{ industry: 'Research &amp; Development', count: 18 }])).toEqual([
      { value: 'Research &amp; Development', label: 'Research & Development', count: 18 },
    ]);
  });

  it('makes one choice of two spellings, as the search does', () => {
    expect(
      industryOptions([
        { industry: 'TELECOMMUNICATIONS', count: 9 },
        { industry: 'Telecommunications', count: 1 },
      ])
    ).toEqual([{ value: 'TELECOMMUNICATIONS', label: 'Telecommunications', count: 10 }]);
  });

  it('softens a name only ever written in capitals, but not a short one', () => {
    expect(industryOptions([{ industry: 'OIL & ENERGY', count: 2 }])[0].label).toBe('Oil & Energy');
    expect(industryOptions([{ industry: 'BPO', count: 2 }])[0].label).toBe('BPO');
  });

  it('keeps a comma inside a name', () => {
    expect(industryOptions([{ industry: 'Health, Wellness and Fitness', count: 4 }])[0].value).toBe(
      'Health, Wellness and Fitness'
    );
  });

  it('leaves out what could not be asked for', () => {
    expect(
      industryOptions([
        { industry: null, count: 4615 },
        { industry: '  ', count: 1 },
        { industry: 'A|B', count: 1 },
      ])
    ).toEqual([]);
  });

  it('stops at a list a sidebar can hold', () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ industry: `Industry ${i}`, count: 1 }));
    expect(industryOptions(rows)).toHaveLength(100);
  });
});
