/**
 * A multiple AutoSuggest's list after a pick (8 Dec 2026): with
 * `closeOnSelect` (the location boxes) it closes, as a single field's does,
 * and a click on the field opens it again for another; without it, it stays
 * open for several picks in a row.
 */
import { useState } from 'react';
import { fireEvent, render, screen } from '@/test/utils';
import AutoSuggest, { type AdditionalSuggestSection } from '@/components/ui/AutoSuggest';

const OPTIONS = [
  { value: 'pune', label: 'Pune, Maharashtra' },
  { value: 'mumbai', label: 'Mumbai, Maharashtra' },
];

const POPULAR: AdditionalSuggestSection[] = [
  { label: 'Popular', options: [{ value: 'delhi', label: 'Delhi' }] },
];

function Field({ closeOnSelect }: { closeOnSelect?: boolean }) {
  const [value, setValue] = useState<string[]>([]);
  return (
    <AutoSuggest
      label="Location"
      multiple
      value={value}
      onChange={(next) => setValue(next as string[])}
      suggestions={OPTIONS}
      focusSections={POPULAR}
      closeOnSelect={closeOnSelect}
    />
  );
}

const input = () => screen.getByRole('combobox');
/** An option by its text: the typed letters are marked apart, which splits its name */
const option = (label: string) =>
  screen.getAllByRole('option').find((o) => o.textContent?.includes(label));
const pick = (label: string) => {
  fireEvent.change(input(), { target: { value: label.slice(0, 2) } });
  const found = option(label);
  if (!found) throw new Error(`No option "${label}"`);
  fireEvent.click(found);
};

describe('AutoSuggest, several values', () => {
  it('closes after a pick with closeOnSelect, and opens again on a click', () => {
    render(<Field closeOnSelect />);
    fireEvent.focus(input());
    pick('Pune, Maharashtra');

    // The pick is a chip, and the list is gone
    expect(screen.getByText('Pune, Maharashtra')).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(input()).toHaveAttribute('aria-expanded', 'false');

    // A click on the field brings it back, the input focused or not
    fireEvent.click(input());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(option('Delhi')).toBeDefined();
  });

  it('opens again as soon as more is typed', () => {
    render(<Field closeOnSelect />);
    fireEvent.focus(input());
    pick('Pune, Maharashtra');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    fireEvent.change(input(), { target: { value: 'mu' } });
    expect(option('Mumbai, Maharashtra')).toBeDefined();
  });

  it("keeps it closed when a chip's remove button is clicked", () => {
    render(<Field closeOnSelect />);
    fireEvent.focus(input());
    pick('Pune, Maharashtra');

    fireEvent.click(screen.getByRole('button', { name: /remove/i }));
    expect(screen.queryByText('Pune, Maharashtra')).not.toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('stays open after a pick without closeOnSelect', () => {
    render(<Field />);
    fireEvent.focus(input());
    pick('Pune, Maharashtra');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });
});
