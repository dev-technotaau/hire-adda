/**
 * Each field's label goes to its own field (30 Nov 2026), however many fields
 * on the page have the same label: a second job, question or role. Ids used
 * to be the label's words, so every label went to the first field with those
 * words. For a checkbox or switch, whose box is part of its label, clicking
 * the second one changed the first: "Deal Breaker" on a job's second
 * screening question was set on its first.
 */
import type { ReactNode } from 'react';
import { fireEvent, render, screen } from '@/test/utils';
import AutoSuggest from '@/components/ui/AutoSuggest';
import Checkbox from '@/components/ui/Checkbox';
import CurrencyAmountInput from '@/components/ui/CurrencyAmountInput';
import CurrencySelect from '@/components/ui/CurrencySelect';
import DatePicker from '@/components/ui/DatePicker';
import Input from '@/components/ui/Input';
import Modal from '@/components/ui/Modal';
import PhoneInput from '@/components/ui/PhoneInput';
import ScreeningQuestionBuilder from '@/components/ui/ScreeningQuestionBuilder';
import Select from '@/components/ui/Select';
import Switch from '@/components/ui/Switch';
import Textarea from '@/components/ui/Textarea';
import TimePicker from '@/components/ui/TimePicker';
import SuggestionInput from '@/components/onboarding/SuggestionInput';

const nothing = () => undefined;
const FIELDS: Array<[string, () => ReactNode]> = [
  ['Input', () => <Input label="Start Date" />],
  ['Textarea', () => <Textarea label="Start Date" />],
  ['Select', () => <Select label="Start Date" options={[]} value="" onChange={nothing} />],
  ['DatePicker', () => <DatePicker label="Start Date" value="" onChange={nothing} />],
  ['TimePicker', () => <TimePicker label="Start Date" value="" onChange={nothing} />],
  ['PhoneInput', () => <PhoneInput label="Start Date" value="" onValueChange={nothing} />],
  ['AutoSuggest', () => <AutoSuggest label="Start Date" />],
  ['Checkbox', () => <Checkbox label="Start Date" checked={false} onChange={nothing} />],
  ['Switch', () => <Switch label="Start Date" checked={false} onChange={nothing} />],
  [
    'CurrencyAmountInput',
    () => (
      <CurrencyAmountInput
        label="Start Date"
        amount=""
        currency="INR"
        onAmountChange={nothing}
        onCurrencyChange={nothing}
      />
    ),
  ],
  ['CurrencySelect', () => <CurrencySelect label="Start Date" value="INR" onChange={nothing} />],
  [
    'SuggestionInput',
    () => <SuggestionInput label="Start Date" value="" onChange={nothing} suggestions={[]} />,
  ],
];

describe('two fields with the same label', () => {
  it.each(FIELDS)('%s: each label goes to its own', (_name, field) => {
    render(
      <>
        <div data-testid="first">{field()}</div>
        <div data-testid="second">{field()}</div>
      </>,
    );
    const ids = [...document.body.querySelectorAll('[id]')].map((el) => el.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    for (const where of ['first', 'second']) {
      const box = screen.getByTestId(where);
      const label = box.querySelector('label')!;
      expect(label.htmlFor).not.toBe('');
      expect(box.contains(document.getElementById(label.htmlFor))).toBe(true);
    }
  });

  it.each([
    ['checkbox', Checkbox],
    ['switch', Switch],
  ])('clicking the second %s changes the second', (_name, Field) => {
    const first = jest.fn();
    const second = jest.fn();
    render(
      <>
        <Field label="Active" checked={false} onChange={first} />
        <Field label="Active" checked={false} onChange={second} />
      </>,
    );
    fireEvent.click(screen.getAllByText('Active')[1]);
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
  });

  it('sets a job’s second screening question, not its first', () => {
    const onChange = jest.fn();
    const question = { questionType: 'YES_NO' as const, isRequired: false, isDealBreaker: false };
    render(
      <ScreeningQuestionBuilder
        questions={[
          { ...question, question: 'Do you have a driving licence?' },
          { ...question, question: 'Can you work nights?' },
        ]}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getAllByText('Deal Breaker')[1]);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(
      (onChange.mock.calls[0][0] as Array<{ isDealBreaker?: boolean }>).map((q) =>
        Boolean(q.isDealBreaker),
      ),
    ).toEqual([false, true]);
  });
});

describe('a field’s id', () => {
  it('is the page’s when it gives one, and the reports know the field by it', () => {
    render(<Input id="headline" label="Your headline" />);
    const field = screen.getByLabelText('Your headline');
    expect(field).toHaveAttribute('id', 'headline');
    expect(field).not.toHaveAttribute('data-field');
  });

  it('otherwise is its own, and the reports know the field by its label’s words', () => {
    render(<Input label="First Name" />);
    const field = screen.getByLabelText('First Name');
    expect(field.id).toMatch(/^first-name-[a-zA-Z0-9]+$/);
    expect(field).toHaveAttribute('data-field', 'first-name');
  });

  it('is left out with no label to point to it', () => {
    render(<Checkbox aria-label="Select all" checked={false} onChange={nothing} />);
    expect(screen.getByRole('checkbox')).not.toHaveAttribute('id');
  });
});

describe('two dialogs open at once', () => {
  it('are each named by their own title', () => {
    render(
      <>
        <Modal isOpen title="Edit the job" onClose={nothing}>
          The form
        </Modal>
        <Modal isOpen title="Discard your changes?" onClose={nothing}>
          The question
        </Modal>
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'Edit the job' })).toHaveTextContent('The form');
    expect(screen.getByRole('dialog', { name: 'Discard your changes?' })).toHaveTextContent(
      'The question',
    );
  });
});
