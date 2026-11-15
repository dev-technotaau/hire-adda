/**
 * Campaign experiments: the control group's size, the lift verdict (a
 * two-proportion test that needs enough people in each group), and the
 * experiment summary a campaign page reads.
 */
const mockPrisma = {
  waCampaign: { findUnique: jest.fn() },
  waCampaignRecipient: { count: jest.fn(), findFirst: jest.fn() },
  $executeRaw: jest.fn(),
  $queryRaw: jest.fn(),
};
jest.mock('../../config/prisma', () => ({ prisma: mockPrisma }));
jest.mock('../whatsapp-reporting-tz', () => ({
  reportingTz: jest.fn(async () => 'Asia/Kolkata'),
}));

import {
  campaignExperiment,
  compareRates,
  holdOutControlGroup,
} from '../whatsapp-campaign-experiments.service';

beforeEach(() => {
  for (const model of Object.values(mockPrisma)) {
    if (typeof model === 'function') (model as jest.Mock).mockReset();
    else for (const fn of Object.values(model)) (fn as jest.Mock).mockReset();
  }
});

describe('holdOutControlGroup', () => {
  it('holds back the share of the pending audience asked for, rounded down', async () => {
    mockPrisma.waCampaignRecipient.count.mockResolvedValue(1005);
    mockPrisma.$executeRaw.mockResolvedValue(100);
    expect(await holdOutControlGroup('camp-1', 10)).toBe(100);
    // The size goes in as the query's LIMIT
    expect(mockPrisma.$executeRaw.mock.calls[0]).toContain(100);
  });

  it('holds nobody back when the share rounds to no one', async () => {
    mockPrisma.waCampaignRecipient.count.mockResolvedValue(9);
    expect(await holdOutControlGroup('camp-1', 10)).toBe(0);
    expect(mockPrisma.$executeRaw).not.toHaveBeenCalled();
  });
});

describe('compareRates', () => {
  it('calls a clear difference with enough people', () => {
    const m = compareRates('replied', { count: 300, size: 1000 }, { count: 20, size: 100 });
    expect(m.treatment.rate).toBeCloseTo(0.3);
    expect(m.control.rate).toBeCloseTo(0.2);
    expect(m.upliftPoints).toBe(10);
    expect(m.liftPercent).toBe(50);
    expect(m.verdict).toBe('up');
  });

  it('will not call a difference from a handful of people', () => {
    const m = compareRates('converted', { count: 5, size: 20 }, { count: 0, size: 3 });
    expect(m.verdict).toBe('unclear');
    expect(m.liftPercent).toBeNull();
  });
});

describe('campaignExperiment', () => {
  it('reports who is held back and waiting, and the lift once launched', async () => {
    const startedAt = new Date('2026-11-01T05:00:00Z');
    mockPrisma.waCampaign.findUnique.mockResolvedValue({
      id: 'camp-1',
      startedAt,
      holdoutPercent: 10,
      sendTimeOptimization: true,
    });
    mockPrisma.waCampaignRecipient.count
      .mockResolvedValueOnce(100) // held out
      .mockResolvedValueOnce(12); // waiting for their hour
    mockPrisma.waCampaignRecipient.findFirst.mockResolvedValue({
      sendAt: new Date('2026-11-01T13:30:00Z'),
    });
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([
        {
          grp: 'treatment',
          size: BigInt(900),
          replied: BigInt(270),
          formed: BigInt(45),
          converted: BigInt(27),
        },
        {
          grp: 'control',
          size: BigInt(100),
          replied: BigInt(20),
          formed: BigInt(2),
          converted: BigInt(1),
        },
      ])
      .mockResolvedValueOnce([
        { grp: 'treatment', value: BigInt(2700000) },
        { grp: 'control', value: BigInt(50000) },
      ]);

    const out = await campaignExperiment('camp-1', 7);

    expect(out).toMatchObject({
      holdoutPercent: 10,
      sendTimeOptimization: true,
      heldOut: 100,
      waitingForBestHour: 12,
    });
    expect(out.lift?.treatment).toEqual({ size: 900, valuePaise: 2700000 });
    expect(out.lift?.control).toEqual({ size: 100, valuePaise: 50000 });
    expect(out.lift?.metrics.map((m) => m.key)).toEqual(['replied', 'formed', 'converted']);
    expect(out.lift?.metrics[0].upliftPoints).toBe(10);
    expect(out.lift?.to).toEqual(new Date(startedAt.getTime() + 7 * 86_400_000));
  });

  it('has no lift to show without a control group', async () => {
    mockPrisma.waCampaign.findUnique.mockResolvedValue({
      id: 'camp-2',
      startedAt: new Date(),
      holdoutPercent: null,
      sendTimeOptimization: false,
    });
    mockPrisma.waCampaignRecipient.count.mockResolvedValue(0);
    mockPrisma.waCampaignRecipient.findFirst.mockResolvedValue(null);
    const out = await campaignExperiment('camp-2');
    expect(out.lift).toBeNull();
    expect(mockPrisma.$queryRaw).not.toHaveBeenCalled();
  });
});
