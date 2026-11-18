/**
 * Lists typed or pasted into a chip field (18 Nov 2026): an employer's column
 * of eleven skills, pasted into the job form, became one 279-character skill.
 */
import { hasListSeparator, splitListEntry, takeListEntries, withListItems } from '../list-entry';

describe('splitListEntry', () => {
  it('splits a pasted column into its items, keeping "&" inside them', () => {
    const column = [
      'Sales & Negotiation Skills',
      'Customer Relationship Management',
      'Convincing & Persuasion Skills',
      'Market Research & Analysis',
      'Business Development',
    ].join('\r\n');
    expect(splitListEntry(column)).toEqual([
      'Sales & Negotiation Skills',
      'Customer Relationship Management',
      'Convincing & Persuasion Skills',
      'Market Research & Analysis',
      'Business Development',
    ]);
  });

  it('splits on commas and semicolons, but not inside brackets', () => {
    expect(splitListEntry('React, TypeScript; Node.js')).toEqual([
      'React',
      'TypeScript',
      'Node.js',
    ]);
    expect(splitListEntry('Microsoft Office (Word, Excel), SQL')).toEqual([
      'Microsoft Office (Word, Excel)',
      'SQL',
    ]);
  });

  it('never splits on "&", "and" or "/"', () => {
    expect(splitListEntry('R&D, CI/CD, Sales and Marketing')).toEqual([
      'R&D',
      'CI/CD',
      'Sales and Marketing',
    ]);
  });

  it('keeps commas in values that hold them (places), splitting only on lines', () => {
    expect(splitListEntry('Pune, Maharashtra\nBengaluru, Karnataka', 'lines')).toEqual([
      'Pune, Maharashtra',
      'Bengaluru, Karnataka',
    ]);
  });

  it("drops a list's markers, bullets, blanks and repeats", () => {
    expect(splitListEntry('• Python\n• python\n- Java\n1. Go\n2) SQL\n\n•')).toEqual([
      'Python',
      'Java',
      'Go',
      'SQL',
    ]);
    expect(splitListEntry('C++ | .NET | 3D Modelling')).toEqual(['C++', '.NET', '3D Modelling']);
  });

  it('keeps a single item as it is, spaces tidied', () => {
    expect(splitListEntry('  Customer   Relationship Management ')).toEqual([
      'Customer Relationship Management',
    ]);
    expect(hasListSeparator('Customer Relationship Management')).toBe(false);
    expect(hasListSeparator('Python\nJava')).toBe(true);
  });
});

describe('takeListEntries', () => {
  it('adds what a typed separator finished and keeps what is still being typed', () => {
    expect(takeListEntries('React, Vu')).toEqual({ items: ['React'], rest: 'Vu' });
    expect(takeListEntries('React,')).toEqual({ items: ['React'], rest: '' });
    expect(takeListEntries('React')).toEqual({ items: [], rest: 'React' });
  });

  it('waits while a bracket is open', () => {
    expect(takeListEntries('Microsoft Office (Word, Ex')).toEqual({
      items: [],
      rest: 'Microsoft Office (Word, Ex',
    });
  });

  it('leaves commas alone where values hold them', () => {
    expect(takeListEntries('Pune, Mah', 'lines')).toEqual({ items: [], rest: 'Pune, Mah' });
  });
});

describe('withListItems', () => {
  it('adds new items once, letter case aside', () => {
    expect(withListItems(['React'], ['react', 'Vue', 'vue'])).toEqual(['React', 'Vue']);
    expect(withListItems(undefined, ['Go'])).toEqual(['Go']);
  });
});
