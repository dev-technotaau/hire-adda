import { render, screen, fireEvent } from '@/test/utils';
import AdvancedFilters, {
  ActiveFilterTags,
  withOptions,
  type FilterSection,
} from './AdvancedFilters';

const section = (anyOfOnly?: boolean): FilterSection => ({
  key: 'experienceLevel',
  label: 'Experience Level',
  type: 'multiselect',
  options: { FRESHER: 'Fresher', ENTRY: 'Entry Level', MID: 'Mid Level' },
  anyOfOnly,
});

function renderFilters(value: string | undefined, anyOfOnly?: boolean) {
  const onChange = jest.fn();
  render(
    <AdvancedFilters
      sections={[section(anyOfOnly)]}
      values={{ experienceLevel: value }}
      onChange={onChange}
      onClear={jest.fn()}
    />,
  );
  return onChange;
}

const operatorSwitch = () => screen.queryByRole('group', { name: 'Combine values with' });

describe('AdvancedFilters: several picks', () => {
  it('offers "all of / any of" on a filter that can mean both', () => {
    renderFilters('FRESHER,ENTRY');
    expect(operatorSwitch()).toBeInTheDocument();
  });

  it('offers no switch where a result holds one value', () => {
    renderFilters('FRESHER|ENTRY', true);
    expect(operatorSwitch()).not.toBeInTheDocument();
  });

  it('joins picks with "|" where a result holds one value', () => {
    const onChange = renderFilters('FRESHER', true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Entry Level' }));
    expect(onChange).toHaveBeenCalledWith('experienceLevel', 'FRESHER|ENTRY');
  });

  it('joins picks with "," elsewhere, until the switch says otherwise', () => {
    const onChange = renderFilters('FRESHER');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Entry Level' }));
    expect(onChange).toHaveBeenCalledWith('experienceLevel', 'FRESHER,ENTRY');
  });

  it('keeps a comma inside a value', () => {
    const onChange = jest.fn();
    render(
      <AdvancedFilters
        sections={[
          {
            key: 'industry',
            label: 'Industry',
            type: 'multiselect',
            anyOfOnly: true,
            options: {
              'Health, Wellness and Fitness': 'Health, Wellness and Fitness',
              Banking: 'Banking',
            },
          },
        ]}
        values={{ industry: 'Health, Wellness and Fitness' }}
        onChange={onChange}
        onClear={jest.fn()}
      />,
    );
    expect(screen.getByRole('checkbox', { name: 'Health, Wellness and Fitness' })).toBeChecked();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Banking' }));
    expect(onChange).toHaveBeenCalledWith('industry', 'Health, Wellness and Fitness|Banking');
  });

  it('shows no heading over an empty list', () => {
    render(
      <AdvancedFilters
        sections={[{ key: 'industry', label: 'Industry', type: 'multiselect' }]}
        values={{}}
        onChange={jest.fn()}
        onClear={jest.fn()}
      />,
    );
    expect(screen.queryByText('Industry')).not.toBeInTheDocument();
  });

  it('clears the filter with its last pick', () => {
    const onChange = renderFilters('FRESHER', true);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Fresher' }));
    expect(onChange).toHaveBeenCalledWith('experienceLevel', undefined);
  });
});

describe('ActiveFilterTags: several picks', () => {
  const renderTags = (value: string, anyOfOnly?: boolean) =>
    render(
      <ActiveFilterTags
        sections={[section(anyOfOnly)]}
        values={{ experienceLevel: value }}
        onChange={jest.fn()}
        onClear={jest.fn()}
      />,
    );

  it('says "any of" where a result holds one value', () => {
    renderTags('FRESHER|ENTRY', true);
    expect(screen.getByText('Experience Level (any of):')).toBeInTheDocument();
    expect(screen.getByText('Fresher, Entry Level')).toBeInTheDocument();
  });

  it('says what the comma means elsewhere', () => {
    renderTags('FRESHER,ENTRY');
    expect(screen.getByText('Experience Level (all of):')).toBeInTheDocument();
  });
});

describe('withOptions', () => {
  const sections: FilterSection[] = [
    { key: 'industry', label: 'Industry', type: 'multiselect', anyOfOnly: true },
    section(),
  ];

  it('gives the named section its options and counts', () => {
    const [industry, other] = withOptions(sections, 'industry', [
      { value: 'Research &amp; Development', label: 'Research & Development', count: 18 },
    ]);
    expect(industry.options).toEqual({ 'Research &amp; Development': 'Research & Development' });
    expect(industry.facets).toEqual([{ key: 'Research &amp; Development', count: 18 }]);
    expect(other).toBe(sections[1]);
  });

  it('leaves the sections alone until the list arrives', () => {
    expect(withOptions(sections, 'industry', undefined)).toBe(sections);
    expect(withOptions(sections, 'industry', [])).toBe(sections);
  });
});
