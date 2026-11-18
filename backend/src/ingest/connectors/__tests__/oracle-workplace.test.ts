/**
 * The branch an Oracle requisition names within its city: Kotak opens one
 * requisition per branch with the same title and text, and without the branch
 * 1,341 openings at other branches were hidden as copies (18 Nov 2026). The
 * names below are employers' own, from the live jobs that day.
 */
import { oracleWorkplace, workplaceLabel } from '../oracle-workplace';

const mumbai = { city: 'Mumbai', town: 'Mumbai' };

describe('workplaceLabel', () => {
  it("reads the branch out of Kotak's location names", () => {
    expect(workplaceLabel('1354-Mumbai - Dadar (East)-MAH', mumbai)).toBe('Dadar (East)');
    expect(workplaceLabel('0631-Mumbai-Kalina-MAH', mumbai)).toBe('Kalina');
    expect(workplaceLabel('0638-Mum-Lodha Park Retail-Lower Parel-Br-MAH', mumbai)).toBe(
      'Lodha Park Retail, Lower Parel'
    );
    // The last two parts: the locality closes the name
    expect(
      workplaceLabel('1520-Mumbai-ECO Residency-Makwana Rd-Marol-Andheri-Br-MAH', mumbai)
    ).toBe('Marol, Andheri');
    expect(workplaceLabel('1405-GREATER MUMBAI-BANDRA (E)-C-12G BLOCK-BR-MAH', mumbai)).toBe(
      'Bandra (E)'
    );
  });

  it('knows the city by any of its names', () => {
    expect(
      workplaceLabel('4532-New Delhi - Paschim Vihar-DEL', { city: 'Delhi', town: 'New Delhi' })
    ).toBe('Paschim Vihar');
    expect(
      workplaceLabel('8060-BANGALORE-LOWER PALACE ORCHARDS-G2-NO. 19-BR-KTK', {
        city: 'Bengaluru',
        town: 'Bangalore',
      })
    ).toBe('Lower Palace Orchards');
    expect(
      workplaceLabel('0322-Kolkatta - Park Street-WBL', { city: 'Kolkata', town: 'Kolkata' })
    ).toBe('Park Street');
    expect(workplaceLabel('Bangalore Yeshwanthpur', { city: 'Bengaluru' })).toBe('Yeshwanthpur');
  });

  it('leaves out numbers, codes, states and words that name no place', () => {
    const hyderabad = { city: 'Hyderabad', town: 'Hyderabad' };
    expect(workplaceLabel('7478-HYDERABAD-- Banjara Hills-No. 8-2-682/B-5-TLA', hyderabad)).toBe(
      'Banjara Hills'
    );
    expect(
      workplaceLabel('0263-Punjab -New Leela Bhawan -Patiala- BR-PJB', {
        city: 'Patiala',
        town: 'Patiala',
      })
    ).toBe('New Leela Bhawan');
    expect(workplaceLabel('NLIAM-MU - Lower Parel', mumbai)).toBe('Lower Parel');
    expect(
      workplaceLabel('IN MH Pune Amar Tech Park, 3rd Floor, Balewadi', {
        city: 'Pune',
        town: 'PUNE',
      })
    ).toBe('Amar Tech Park, Balewadi');
    expect(workplaceLabel('Airoli 4 (B11, F4)', mumbai)).toBe('Airoli');
    expect(workplaceLabel('0172-New Delhi - K G Marg-DEL', { city: 'Delhi' })).toBe('K G Marg');
  });

  it("keeps a numbered sector, Gurugram's and Noida's localities", () => {
    expect(
      workplaceLabel('4387-Gurugram-G29-Element One-Sector-49-Br-HAR', {
        city: 'Gurugram',
        town: 'Gurgaon',
      })
    ).toBe('Element One, Sector 49');
    expect(workplaceLabel('0282-Chandigarh - Sec 9-CDH', { city: 'Chandigarh' })).toBe('Sector 9');
  });

  it('shows none where the name says no more than the city, or only codes', () => {
    expect(workplaceLabel('Mumbai', mumbai)).toBeNull();
    expect(workplaceLabel('0101-Mumbai-MAH', mumbai)).toBeNull();
    expect(workplaceLabel('Bangalore Br.', { city: 'Bengaluru' })).toBeNull();
    expect(workplaceLabel('BANGALORE BRANCH OFFICE', { city: 'Bengaluru' })).toBeNull();
    expect(workplaceLabel('INBA02 533 ON INDIA INZ', { city: 'Bengaluru' })).toBeNull();
    expect(workplaceLabel('Pune 01', { city: 'Pune', town: 'Pune' })).toBeNull();
    expect(workplaceLabel('NLIAM-DL - CP', { city: 'Delhi', town: 'DELHI' })).toBeNull();
    expect(workplaceLabel(null, mumbai)).toBeNull();
  });

  it('shows none for a workplace in another city than the job', () => {
    expect(workplaceLabel('NLIAM-MU - Andheri', { city: 'Satna', town: 'MUMBAI' })).toBeNull();
    expect(workplaceLabel('IND Mumbai Sales', { city: 'Pune' })).toBeNull();
    expect(workplaceLabel('Kolkata Rajdanga', { city: 'Kharagpur' })).toBeNull();
    // Nor without the job's city
    expect(workplaceLabel('0631-Mumbai-Kalina-MAH', { city: null, town: 'Mumbai' })).toBeNull();
  });
});

describe('oracleWorkplace', () => {
  const dadar = {
    workLocation: [
      {
        LocationId: 300000123,
        LocationName: '1354-Mumbai - Dadar (East)-MAH',
        TownOrCity: 'Mumbai',
      },
    ],
  };

  it("keys the workplace by Oracle's own location id", () => {
    expect(oracleWorkplace(dadar, 'Mumbai, Maharashtra, India')).toEqual({
      site: 'Dadar (East)',
      siteKey: 'oracle:300000123',
    });
  });

  it('keys it by its name when Oracle gives no id', () => {
    expect(
      oracleWorkplace(
        { workLocation: [{ LocationName: 'Mumbai - Kalina', TownOrCity: 'Mumbai' }] },
        'Mumbai, Maharashtra'
      )
    ).toEqual({ site: 'Kalina', siteKey: 'oracle-name:mumbai - kalina' });
  });

  it("keys it but shows none without the requisition's own place", () => {
    expect(oracleWorkplace(dadar)).toEqual({ site: null, siteKey: 'oracle:300000123' });
  });

  it('names none without a work location', () => {
    expect(oracleWorkplace({})).toBeNull();
    expect(oracleWorkplace(null)).toBeNull();
    expect(oracleWorkplace({ workLocation: [] })).toBeNull();
  });
});
