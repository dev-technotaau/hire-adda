/**
 * A multiple Select's open list (8 Dec 2026): chosen options next to each
 * other read as one block, rounded only at its ends, with no white line
 * between them, and a chosen option stays blue under the pointer.
 */
import { useState } from 'react';
import { fireEvent, render, screen } from '@/test/utils';
import Select from '@/components/ui/Select';

const OPTIONS = [
  { value: 'a', label: 'Unchanged since sealed' },
  { value: 'b', label: 'Sealed without the key' },
  { value: 'c', label: 'Changed' },
  { value: 'd', label: 'Cannot check' },
  { value: 'e', label: 'Not sealed yet' },
];

function Field({ initial }: { initial: string[] }) {
  const [value, setValue] = useState(initial);
  return <Select label="Seal" multiple options={OPTIONS} value={value} onChange={setValue} />;
}

/** An option's row in the open list (the field itself, with an id, can show the same words) */
const row = (label: string) =>
  screen
    .getAllByText(label)
    .map((el) => el.closest('button'))
    .find((button) => button && !button.id) as HTMLButtonElement;

describe('Select, several values', () => {
  it('joins chosen options next to each other into one block', () => {
    render(<Field initial={['a', 'b', 'c', 'e']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Seal' }));

    // First of a block: square below, its colour reaching under the next
    expect(row('Unchanged since sealed').className).toContain('rounded-b-none');
    expect(row('Unchanged since sealed').className).not.toContain('rounded-t-none');
    // Inside a block: square at both ends
    expect(row('Sealed without the key').className).toContain('rounded-t-none');
    expect(row('Sealed without the key').className).toContain('rounded-b-none');
    // Last of a block: square above only, nothing reaching past it
    expect(row('Changed').className).toContain('rounded-t-none');
    expect(row('Changed').className).not.toContain('rounded-b-none');
    expect(row('Changed').className).not.toContain('shadow-');
    // Alone: rounded all round
    expect(row('Not sealed yet').className).not.toMatch(/rounded-[tb]-none/);
  });

  it('keeps a chosen option blue under the pointer, and greys only the others', () => {
    render(<Field initial={['a']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Seal' }));
    expect(row('Unchanged since sealed').className).not.toContain('hover:bg-');
    expect(row('Cannot check').className).toContain('hover:bg-[var(--bg-secondary)]');
  });

  it('still chooses and unchooses an option with a tap', () => {
    render(<Field initial={['a']} />);
    fireEvent.click(screen.getByRole('button', { name: 'Seal' }));
    fireEvent.click(row('Changed'));
    expect(row('Changed').className).toContain('bg-[var(--primary-light)]');
    fireEvent.click(row('Unchanged since sealed'));
    expect(row('Unchanged since sealed').className).not.toContain('bg-[var(--primary-light)]');
  });
});
