/**
 * Board keys (ingest/discovery/board-key.ts): what a key read off a page may
 * not carry, and the key a malformed one was meant to be. The malformed keys
 * are the eleven boards production had on 4 Nov 2026.
 */
import { boardKeyProblem, repairBoardKey } from '../board-key';

describe('boardKeyProblem', () => {
  it.each([
    'paytm',
    'Sarvam',
    'BoschGroup',
    'careers-acme',
    'mufgub|wd3|MUFG-Careers',
    'gevernova|wd5|Vernova_ExternalSite',
    'jpmc.fa.oraclecloud.com|CX_1001',
    'abcd.fa.ocs.oraclecloud.com|CX_1',
    'idfcfirstbank.com',
  ])('accepts %s', (key) => {
    expect(boardKeyProblem(key)).toBeNull();
  });

  it.each([
    ['jpmc.fa.oraclecloud.com|CX_1001&', 'it has & in it'],
    ['wonder|wd1|Grubhub_Careers&quot;,', 'it has & in it'],
    ['${CONFIG.company}', 'it has $ in it'],
    ['$%7boptions.accountname%7d', 'it has $ in it'],
    ['careers%20site', 'it has %20 in it'],
    ['acme corp', 'it has a space in it'],
    ['ibqbjb.fa.ocs.oraclecloud.com|', 'a part of it is empty'],
    ['repsol|wd3|', 'a part of it is empty'],
    ['  ', 'it is empty'],
    ['', 'it is empty'],
  ])('refuses %s: %s', (key, problem) => {
    expect(boardKeyProblem(key)).toBe(problem);
  });
});

describe('repairBoardKey', () => {
  it.each([
    ['jpmc.fa.oraclecloud.com|CX_1001&', 'jpmc.fa.oraclecloud.com|CX_1001'],
    ['gilead|wd1|gileadcareers&quot;,&quot;intendedAudience&quot;', 'gilead|wd1|gileadcareers'],
    ['healthcare|wd1|Search&', 'healthcare|wd1|Search'],
    ['lexmark|wd1|Lexmark&', 'lexmark|wd1|Lexmark'],
    ['odfl|wd1|ODFL_Careers&', 'odfl|wd1|ODFL_Careers'],
    ['prudential|wd3|prudential&', 'prudential|wd3|prudential'],
    ['wonder|wd1|Grubhub_Careers&quot;,', 'wonder|wd1|Grubhub_Careers'],
  ])('%s was meant to be %s', (key, meant) => {
    expect(repairBoardKey(key)).toBe(meant);
  });

  it.each([
    'ibqbjb.fa.ocs.oraclecloud.com|',
    'repsol|wd3|',
    '${CONFIG.company}',
    '$%7boptions.accountname%7d',
    'gilead|wd1|&quot;',
  ])('finds nothing usable in %s', (key) => {
    expect(repairBoardKey(key)).toBeNull();
  });

  it('has nothing to repair in a key that is fine', () => {
    expect(repairBoardKey('jpmc.fa.oraclecloud.com|CX_1001')).toBeNull();
  });
});
