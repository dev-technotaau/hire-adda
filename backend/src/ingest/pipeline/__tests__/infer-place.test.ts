import { inferIndiaPlace, placeInDescription } from '../infer-place';

const job = {
  texts: ['India'],
  title: 'Software Engineer',
  companyName: 'Acme',
  descriptionText: '',
};

describe('inferIndiaPlace', () => {
  it('reads an office code in the location first', () => {
    expect(
      inferIndiaPlace({
        ...job,
        texts: ['IND BNGL FL2-3 TWR 3, India'],
        descriptionText: 'Location: Pune',
      })
    ).toMatchObject({ from: 'code', place: { city: 'Bengaluru', state: 'Karnataka' } });
  });

  it('then a city the title names', () => {
    expect(
      inferIndiaPlace({
        ...job,
        title:
          'Gold Loan Relationship Officer_Loans Against Gold-Marketing Branches Operations_Chennai',
        descriptionText: 'Location: Pune',
      })
    ).toMatchObject({ from: 'title', place: { city: 'Chennai', state: 'Tamil Nadu' } });
  });

  it("then the description's Location: line", () => {
    expect(
      inferIndiaPlace({
        ...job,
        descriptionText: 'About the role\nLocation: Pune, Maharashtra\nWhat you will do',
      })
    ).toMatchObject({ from: 'description', place: { city: 'Pune', state: 'Maharashtra' } });
  });

  it('places no job none of them places', () => {
    expect(inferIndiaPlace({ ...job, texts: ['Johnson Controls India COEE1, India'] })).toBeNull();
    expect(inferIndiaPlace({ ...job, texts: [] })).toBeNull();
  });
});

describe('placeInDescription', () => {
  it.each<[string, string | null, string]>([
    ['Job Location – Bengaluru, Karnataka', 'Bengaluru', 'Karnataka'],
    ['Primary Location: Hyderabad', 'Hyderabad', 'Telangana'],
    ['Locations: Remote / Chennai', 'Chennai', 'Tamil Nadu'],
    ['Location: Karnataka', null, 'Karnataka'],
  ])('reads %j', (text, city, state) => {
    expect(placeInDescription(text)).toMatchObject({ city, state });
  });

  it.each([
    'Location: Client site',
    'Headquarters location: Paris, France',
    'This role is location-agnostic.',
    'We have offices in Pune and Mumbai.',
  ])('reads no place in %j', (text) => {
    expect(placeInDescription(text)).toBeNull();
  });
});
