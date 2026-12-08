/**
 * The line above the results says where was searched (backend
 * services/places). A tehsil, village, pincode or post office searches its
 * whole district, as nothing is filed under those places, so the line names
 * that district (8 Dec 2026), not a vague "its district".
 */
import { render, screen } from '@/test/utils';
import PlaceSearchSummary from '../PlaceSearchSummary';
import type { PlaceSearchSummary as Summary } from '@/types/search';

const entry = (over: Partial<Summary['resolved'][number]>): Summary['resolved'][number] => ({
  id: 'in.rajasthan.suratgarh',
  name: 'Suratgarh',
  label: 'Suratgarh, Rajasthan',
  level: 'city',
  kind: 'City in Sri Ganganagar District, Rajasthan',
  text: 'Suratgarh',
  picked: true,
  ...over,
});

const summaryOf = (resolved: Summary['resolved']): Summary => ({
  resolved,
  unresolved: [],
  hybrid: false,
});

describe('PlaceSearchSummary', () => {
  it('names the district a tehsil searches', () => {
    render(
      <PlaceSearchSummary
        summary={summaryOf([
          entry({
            id: 'sub.465',
            name: 'Suratgarh Tehsil',
            label: 'Suratgarh Tehsil, Sri Ganganagar District',
            level: 'subdistrict',
            kind: 'Tehsil in Sri Ganganagar District, Rajasthan',
            searches: {
              id: 'in.rajasthan.sri-ganganagar-district',
              name: 'Sri Ganganagar District',
              label: 'Sri Ganganagar District, Rajasthan',
              level: 'district',
            },
          }),
        ])}
      />,
    );
    const line = screen.getByRole('status');
    expect(line).toHaveTextContent('Jobs in Suratgarh Tehsil: all of Sri Ganganagar District');
  });

  it('says nothing more for a town, which searches itself', () => {
    render(<PlaceSearchSummary summary={summaryOf([entry({})])} />);
    expect(screen.getByRole('status')).toHaveTextContent(/^Jobs in Suratgarh$/);
  });

  it('keeps the words of a district search', () => {
    render(
      <PlaceSearchSummary
        summary={summaryOf([
          entry({
            id: 'in.rajasthan.sri-ganganagar-district',
            name: 'Sri Ganganagar District',
            level: 'district',
          }),
        ])}
      />,
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Jobs in Sri Ganganagar District: every town in the district',
    );
  });
});
