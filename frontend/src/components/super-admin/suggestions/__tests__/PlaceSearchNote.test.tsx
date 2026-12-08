/**
 * The Suggestion lists page's line on the place search (8 Dec 2026): its
 * villages, tehsils, towns, pincodes and post offices come from government
 * data, not the lists, so the page says how many there are apart from them.
 */
import { render, screen } from '@/test/utils';
import { PlaceSearchNote } from '../Overview';

const COUNTS = {
  total: 780377,
  villages: 656150,
  postOffices: 89781,
  pincodes: 19586,
  subDistricts: 7311,
  towns: 5935,
  others: 1614,
};

describe('PlaceSearchNote', () => {
  it('says how many places the place search has, by kind', () => {
    render(<PlaceSearchNote counts={COUNTS} />);
    const line = screen.getByText(/places in the place search the location boxes use/);
    expect(line).toHaveTextContent('7,80,377');
    for (const part of [
      '6,56,150 villages',
      '89,781 post offices',
      '19,586 pincodes',
      '7,311 tehsils',
      '5,935 towns and cities',
      '1,614 others',
    ]) {
      expect(line).toHaveTextContent(part);
    }
  });

  it('says why the lists above don’t count them, and how to hide one', () => {
    render(<PlaceSearchNote counts={COUNTS} />);
    expect(
      screen.getByText(/They come from government data, not from these lists/),
    ).toHaveTextContent('To stop a place being suggested, add it here and reject it.');
  });
});
