/**
 * Skills that reach the API as one entry are stored as the items they hold
 * (18 Nov 2026: an employer's eleven skills arrived as one 279-character skill).
 */
import { listItems, splitListItems } from '../list-items';

describe('splitListItems', () => {
  it('splits a pasted column and a typed list, keeping "&" and "/" inside items', () => {
    expect(
      splitListItems('Sales & Negotiation Skills\r\nMarket Research & Analysis\nCI/CD')
    ).toEqual(['Sales & Negotiation Skills', 'Market Research & Analysis', 'CI/CD']);
    expect(splitListItems('React, TypeScript; Node.js')).toEqual([
      'React',
      'TypeScript',
      'Node.js',
    ]);
  });

  it('keeps commas inside brackets, and in places', () => {
    expect(splitListItems('Microsoft Office (Word, Excel), SQL')).toEqual([
      'Microsoft Office (Word, Excel)',
      'SQL',
    ]);
    expect(splitListItems('Pune, Maharashtra\nDelhi', 'lines')).toEqual([
      'Pune, Maharashtra',
      'Delhi',
    ]);
  });

  it("drops a list's markers, bullets, blanks and repeats", () => {
    expect(splitListItems('• Python\n• python\n- Java\n1. Go\n\n•')).toEqual([
      'Python',
      'Java',
      'Go',
    ]);
  });
});

describe('listItems', () => {
  it('splits each entry and keeps each item once across entries', () => {
    expect(listItems(['React, Node.js', 'react', 'Customer Relationship Management'])).toEqual([
      'React',
      'Node.js',
      'Customer Relationship Management',
    ]);
  });

  it('keeps a long entry with no separator whole, and drops empty ones', () => {
    const runOn = 'Sales & Negotiation Skills Customer Relationship Management';
    expect(listItems([runOn, '  ', ''])).toEqual([runOn]);
  });
});
