/**
 * Which saved billing addresses can go on a GST invoice (23 Nov 2026), as the
 * API checks them: checkout's "Get a GST invoice" lists only these. The
 * GSTINs are made up (placeholder PAN ABCDE1234F) with a valid check character.
 */
import { addressGstProblem } from '../gst-address';

const ADDRESS = {
  gstNumber: '27ABCDE1234F1Z0',
  legalName: 'Acme Hiring Pvt Ltd',
  stateCode: '27',
  stateName: 'Maharashtra',
};

describe('addressGstProblem', () => {
  it('a GSTIN registered in the address state, with the legal name, is fine', () => {
    expect(addressGstProblem(ADDRESS)).toBeNull();
    expect(addressGstProblem({ ...ADDRESS, gstNumber: '27abcde1234f1z0' })).toBeNull();
  });
  it('a typo in the GSTIN is caught by its check character', () => {
    expect(addressGstProblem({ ...ADDRESS, gstNumber: '27ABCDE1234F1Z1' })).toMatch(/typo/);
  });
  it('a GSTIN from another state than the address names both', () => {
    const problem = addressGstProblem({ ...ADDRESS, stateCode: '03', stateName: 'Punjab' });
    expect(problem).toMatch(/registered in Maharashtra/);
    expect(problem).toMatch(/Punjab/);
  });
  it('needs the GSTIN and the legal name', () => {
    expect(addressGstProblem({ ...ADDRESS, gstNumber: null })).toMatch(/Add your GSTIN/);
    expect(addressGstProblem({ ...ADDRESS, legalName: ' ' })).toMatch(/legal name/);
  });
});
