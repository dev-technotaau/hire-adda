/**
 * A suggestion field's lists under its own (SuggestionInput `sections`): a
 * location field's "More places", which the server matched to what's typed
 * and the field doesn't filter by it again.
 */
import { useState } from 'react';
import { fireEvent, render, screen } from '@/test/utils';
import SuggestionInput from '@/components/onboarding/SuggestionInput';

function Field({
  start = '',
  onPicked,
  more,
}: {
  start?: string;
  onPicked?: (value: string) => void;
  more: readonly string[];
}) {
  const [value, setValue] = useState(start);
  return (
    <SuggestionInput
      label="City"
      value={value}
      onChange={setValue}
      onSelect={onPicked}
      suggestions={['Kakori, Uttar Pradesh', 'Pune, Maharashtra']}
      sections={[{ label: 'More places', items: more }]}
    />
  );
}

const typeInto = (text: string) => {
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: text } });
  return input;
};

// jsdom has no scrolling: the highlighted option scrolls into view in a browser
beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});

describe('SuggestionInput sections', () => {
  it('lists the server’s matches under their heading, though their words differ from what’s typed', () => {
    render(<Field more={['Kakori, Lucknow District, Uttar Pradesh']} />);
    typeInto('Kakori Lucknow');
    expect(screen.getByText('More places')).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: 'Kakori, Lucknow District, Uttar Pradesh' }),
    ).toBeInTheDocument();
    // The field's own list is still filtered by what's typed
    expect(screen.queryByRole('option', { name: 'Kakori, Uttar Pradesh' })).toBeNull();
  });

  it('leaves out what the field’s own list already shows', () => {
    render(<Field more={['Kakori, Uttar Pradesh', 'Kakori, Lucknow District, Uttar Pradesh']} />);
    typeInto('Kakori');
    expect(screen.getAllByRole('option', { name: 'Kakori, Uttar Pradesh' })).toHaveLength(1);
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('moves into the section with the arrow keys, and Enter picks from it', () => {
    const picked = jest.fn();
    render(<Field onPicked={picked} more={['Bagha Kusmar, Madhubani District, Bihar']} />);
    const input = typeInto('Bagha Kusmar');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(picked).toHaveBeenCalledWith('Bagha Kusmar, Madhubani District, Bihar');
    expect(input).toHaveValue('Bagha Kusmar, Madhubani District, Bihar');
  });

  it('shows nothing of a section before something is typed', () => {
    render(<Field more={['Pune, Maharashtra']} />);
    fireEvent.focus(screen.getByRole('combobox'));
    expect(screen.queryByText('More places')).toBeNull();
  });
});
