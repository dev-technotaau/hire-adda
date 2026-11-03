import { isIndiaLocationText } from '../india-location';
import { placeInCodedText, resolveIndiaPlace } from '../india-places';

/** Location texts employers' careers systems sent for jobs in India (Nov 2026). */
describe('placeInCodedText', () => {
  it.each<[string, string | null, string]>([
    ['IND BNGL FL2-3 TWR 3, India', 'Bengaluru', 'Karnataka'],
    ['IND BNGL Flr5 TWR1, India', 'Bengaluru', 'Karnataka'],
    ['IND-BLR-Divyasree Technopolis, India', 'Bengaluru', 'Karnataka'],
    ['IND CHNN 32 A&amp;B 3FL STE C-D, India', 'Chennai', 'Tamil Nadu'],
    ['IND HYDB 18-23 OB3, India', 'Hyderabad', 'Telangana'],
    ['IND NOID C-25 SEC-62 TWR 1, India', 'Noida', 'Uttar Pradesh'],
    ['IND MUMB FL3, India', 'Mumbai', 'Maharashtra'],
    ['IND HRYN 402, India', null, 'Haryana'],
    ['Virtual - IND KAR, India', null, 'Karnataka'],
    ['Sanand - 303A - AT/SSD/MOD, India, India', 'Sanand', 'Gujarat'],
    ['Sanand - 303C - Facilities/Construction, India, India', 'Sanand', 'Gujarat'],
    ['IN-KAKINADA-VAKALAPUDI, India', 'Kakinada', 'Andhra Pradesh'],
    ['IND - Ranjangaon - B200A, India', 'Ranjangaon', 'Maharashtra'],
    ['Padappai, India', 'Padappai', 'Tamil Nadu'],
    ['Kanchipuram TN IN 2, India', 'Kanchipuram', 'Tamil Nadu'],
    ['SRR4 - SRR4 - Sarjapur 4, India', 'Bengaluru', 'Karnataka'],
    ['Juinagar Lab, India', 'Navi Mumbai', 'Maharashtra'],
    ['Guhwathi, India', 'Guwahati', 'Assam'],
  ])('reads the place in %j', (text, city, state) => {
    expect(placeInCodedText(text)).toMatchObject({ city, state });
  });

  it.each([
    'India',
    'India, India',
    'India - Field, India',
    'IND - Field, India',
    'Home Office, India, India',
    'Johnson Controls India COEE1, India',
    'AL India Office - Engineering - E&amp;C India, India',
    'PTSI | India Office, India',
    'IOC01 - Olympia Technology Park, India',
  ])('reads no place in %j', (text) => {
    expect(placeInCodedText(text)).toBeNull();
  });

  it('never takes a short or shared town name alone', () => {
    expect(placeInCodedText('SUR 12, India')).toBeNull();
    expect(placeInCodedText('Una Plant, India')).toBeNull();
  });
});

describe('the towns and spellings employers use', () => {
  it('reads towns the shared list lacks', () => {
    expect(resolveIndiaPlace('Padappai')).toMatchObject({ city: 'Padappai', state: 'Tamil Nadu' });
    expect(resolveIndiaPlace('Kanchipuram')).toMatchObject({
      city: 'Kanchipuram',
      state: 'Tamil Nadu',
    });
    expect(isIndiaLocationText('Ranjangaon')).toBe(true);
  });

  it('reads a locality as its city, and a misspelling as the city meant', () => {
    expect(resolveIndiaPlace('Sarjapur, Karnataka')).toMatchObject({ city: 'Bengaluru' });
    expect(resolveIndiaPlace('Juinagar, Maharashtra')).toMatchObject({ city: 'Navi Mumbai' });
    expect(resolveIndiaPlace('Guhwathi, Assam')).toMatchObject({
      city: 'Guwahati',
      state: 'Assam',
    });
  });
});
