import { gstinProblem } from '@/lib/legal-ids';
import { GST_STATES } from '@/constants/gst-states';

/**
 * Whether a saved billing address can go on a GST invoice (23 Nov 2026), as
 * the API checks it (backend services/gst-buyer.ts addressGstProblem): a
 * GSTIN the GSTN could have issued, registered in the address's state, and
 * the legal name it's registered under. Null when it can.
 */
export function addressGstProblem(addr: {
  gstNumber: string | null;
  legalName: string | null;
  stateCode: string;
  stateName: string;
}): string | null {
  const gstin = (addr.gstNumber ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!gstin) return 'Add your GSTIN to the billing address.';
  const problem = gstinProblem(gstin);
  if (problem) return problem;
  if (gstin.slice(0, 2) !== addr.stateCode) {
    const registered = GST_STATES[gstin.slice(0, 2)] ?? `state ${gstin.slice(0, 2)}`;
    return `This GSTIN is registered in ${registered}, but the address is in ${addr.stateName}.`;
  }
  if (!addr.legalName?.trim()) return 'Add the legal name your GSTIN is registered under.';
  return null;
}
