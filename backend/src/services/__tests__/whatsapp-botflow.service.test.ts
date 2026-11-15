/**
 * Tests for the bot-flow editor's rules (src/services/whatsapp-botflow.service.ts).
 *
 * A menu goes out as reply buttons up to 3 options and as a list from 4 to 10,
 * each inside WhatsApp's own text limits; every step a step or the flow names
 * must exist (a typed key that matched nothing used to end the flow there for
 * every customer, silently); a rename is carried to everything that named the
 * old key, live sessions included; a step something still points at cannot be
 * deleted; and one flow at a time may start on any message.
 *
 * Prisma is mocked, and `$transaction` runs its callback against the same mock.
 */

const prismaMock = {
  waBotFlow: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
  waBotStep: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
    delete: jest.fn(),
    findUniqueOrThrow: jest.fn(),
  },
  waConversation: { update: jest.fn() },
  // Published versions: the files they show are kept when a step goes
  waBotFlowVersion: { findMany: jest.fn().mockResolvedValue([]) },
  $executeRaw: jest.fn(),
  $transaction: jest.fn(),
};
jest.mock('../../config/prisma', () => ({ prisma: prismaMock }));

// Hire Adda: a handoff step's assignee is checked against the admin users.
jest.mock('../whatsapp-agents', () => ({ isAssignableAgent: jest.fn().mockResolvedValue(true) }));

// A step's files (a menu header's photo, a message's video): ownership only
const autoMediaMock = {
  assertAutoMediaUsable: jest.fn().mockResolvedValue(undefined),
  syncAutoMediaOwner: jest.fn().mockResolvedValue(undefined),
  releaseAutoMediaOwner: jest.fn().mockResolvedValue(undefined),
};
jest.mock('../whatsapp-auto-media.service', () => autoMediaMock);

jest.mock('../../utils/whatsapp-realtime', () => ({
  emitWa: jest.fn(),
  emitWaToOperator: jest.fn(),
}));

import {
  createBotFlow,
  createBotStep,
  deleteBotStep,
  stepChoices,
  updateBotFlow,
  updateBotStep,
} from '../whatsapp-botflow.service';

/** The flow every test edits: two steps, nothing pointing anywhere yet. */
const FLOW = {
  id: 'f1',
  name: 'Main menu',
  isActive: false,
  triggerType: 'keyword',
  escapeKeywords: ['cancel', 'stop', 'exit'],
  menuKeywords: ['menu', 'main menu'],
  entryStepKey: null as string | null,
  menuStepKey: null as string | null,
  steps: [{ key: 'home' }, { key: 'orders' }],
};

/** `n` options with the given label length. */
const options = (n: number, labelLength = 6) =>
  Array.from({ length: n }, (_, i) => ({ label: `${i}`.padEnd(labelLength, 'x') }));

beforeEach(() => {
  jest.clearAllMocks();
  prismaMock.waBotFlow.findUnique.mockResolvedValue(FLOW);
  prismaMock.waBotFlow.findFirst.mockResolvedValue(null);
  prismaMock.waBotFlow.create.mockImplementation(({ data }) =>
    Promise.resolve({ id: 'f2', ...data })
  );
  prismaMock.waBotFlow.update.mockImplementation(({ data }) =>
    Promise.resolve({ ...FLOW, ...data })
  );
  prismaMock.waBotFlow.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.waBotStep.findFirst.mockResolvedValue(null);
  prismaMock.waBotStep.findMany.mockResolvedValue([{ key: 'home' }, { key: 'orders' }]);
  prismaMock.waBotStep.create.mockImplementation(({ data }) =>
    Promise.resolve({ id: 's9', ...data })
  );
  prismaMock.waBotStep.update.mockResolvedValue({});
  prismaMock.waBotStep.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.waBotStep.delete.mockResolvedValue({});
  prismaMock.waBotStep.findUniqueOrThrow.mockResolvedValue({ id: 's1', key: 'start' });
  prismaMock.$executeRaw.mockResolvedValue(0);
  prismaMock.$transaction.mockImplementation((fn: (tx: typeof prismaMock) => unknown) =>
    fn(prismaMock)
  );
});

describe('menus', () => {
  it('takes 4 to 10 options, sent as a list, and refuses an 11th', async () => {
    await expect(
      createBotStep('f1', { key: 'm', kind: 'choice', choices: options(10) })
    ).resolves.toBeDefined();
    await expect(
      createBotStep('f1', { key: 'm', kind: 'choice', choices: options(11) })
    ).rejects.toMatchObject({ statusCode: 400, code: 'WA_BOT_STEP_CHOICES' });
  });

  it('holds a reply button to 20 characters and a list row to 24', async () => {
    await expect(
      createBotStep('f1', { key: 'm', kind: 'choice', choices: options(3, 21) })
    ).rejects.toThrow(/20 characters/);
    await expect(
      createBotStep('f1', { key: 'm', kind: 'choice', choices: options(4, 24) })
    ).resolves.toBeDefined();
    await expect(
      createBotStep('f1', { key: 'm', kind: 'choice', choices: options(4, 25) })
    ).rejects.toThrow(/24 characters/);
  });

  it('refuses two options with the same label, which a typed answer could not tell apart', async () => {
    await expect(
      createBotStep('f1', {
        key: 'm',
        kind: 'choice',
        choices: [{ label: 'Orders' }, { label: 'orders' }],
      })
    ).rejects.toThrow(/Two options are called/);
  });

  it('refuses a list button WhatsApp would cut short', async () => {
    await expect(
      createBotStep('f1', {
        key: 'm',
        kind: 'choice',
        choices: options(4),
        listButtonText: 'Pick one of these options',
      })
    ).rejects.toThrow(/20 characters/);
  });

  it("reads an option's description back", () => {
    expect(
      stepChoices({ choices: [{ label: 'Orders', description: 'Track a parcel', next: 'orders' }] })
    ).toEqual([
      { label: 'Orders', description: 'Track a parcel', next: 'orders', value: undefined },
    ]);
  });
});

describe('step references', () => {
  it('refuses a next step the flow does not have', async () => {
    await expect(createBotStep('f1', { key: 'x', nextStepKey: 'nowhere' })).rejects.toMatchObject({
      statusCode: 400,
      code: 'WA_BOT_UNKNOWN_STEP',
    });
    expect(prismaMock.waBotStep.create).not.toHaveBeenCalled();
  });

  it('names the option whose step is missing', async () => {
    await expect(
      createBotStep('f1', {
        key: 'x',
        kind: 'choice',
        choices: [{ label: 'Track', next: 'track' }],
      })
    ).rejects.toThrow(/Option 1 \("Track"\): there is no step "track"/);
  });

  it('lets a step name itself, to show its menu again', async () => {
    await expect(
      createBotStep('f1', {
        key: 'again',
        kind: 'choice',
        choices: [{ label: 'Again', next: 'again' }],
      })
    ).resolves.toBeDefined();
  });

  it('carries a rename to everything that named the old key', async () => {
    prismaMock.waBotStep.findFirst
      .mockResolvedValueOnce({
        id: 's1',
        flowId: 'f1',
        key: 'home',
        kind: 'message',
        choices: null,
      })
      .mockResolvedValueOnce(null); // no step called "start" yet
    prismaMock.waBotStep.findMany.mockImplementation(
      ({ select }: { select: { choices?: boolean } }) =>
        Promise.resolve(
          select.choices
            ? [
                {
                  id: 's2',
                  choices: [
                    { label: 'Back', next: 'home' },
                    { label: 'Orders', next: 'orders' },
                  ],
                },
              ]
            : [{ key: 'home' }, { key: 'orders' }]
        )
    );

    await updateBotStep('f1', 's1', { key: 'start' });

    expect(prismaMock.waBotStep.updateMany).toHaveBeenCalledWith({
      where: { flowId: 'f1', nextStepKey: 'home' },
      data: { nextStepKey: 'start' },
    });
    expect(prismaMock.waBotStep.update).toHaveBeenCalledWith({
      where: { id: 's2' },
      data: {
        choices: [
          { label: 'Back', next: 'start' },
          { label: 'Orders', next: 'orders' },
        ],
      },
    });
    expect(prismaMock.waBotFlow.updateMany).toHaveBeenCalledWith({
      where: { id: 'f1', entryStepKey: 'home' },
      data: { entryStepKey: 'start' },
    });
    expect(prismaMock.waBotFlow.updateMany).toHaveBeenCalledWith({
      where: { id: 'f1', menuStepKey: 'home' },
      data: { menuStepKey: 'start' },
    });
    // The customers parked on it move with it
    const [, ...values] = prismaMock.$executeRaw.mock.calls[0];
    expect(values).toEqual(['start', 'f1', 'home']);
  });

  it('refuses a rename onto a key the flow already uses', async () => {
    prismaMock.waBotStep.findFirst
      .mockResolvedValueOnce({
        id: 's1',
        flowId: 'f1',
        key: 'home',
        kind: 'message',
        choices: null,
      })
      .mockResolvedValueOnce({ id: 's2' });

    await expect(updateBotStep('f1', 's1', { key: 'orders' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'WA_BOT_STEP_KEY_TAKEN',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('refuses to delete a step something still points at, and says what', async () => {
    prismaMock.waBotStep.findFirst.mockResolvedValue({ id: 's2', flowId: 'f1', key: 'orders' });
    prismaMock.waBotStep.findMany.mockResolvedValue([
      { key: 'home', nextStepKey: null, choices: [{ label: 'Orders', next: 'orders' }] },
    ]);

    await expect(deleteBotStep('f1', 's2')).rejects.toThrow(/step "home" \(option "Orders"\)/);
    expect(prismaMock.waBotStep.delete).not.toHaveBeenCalled();
  });

  it('deletes a step nothing points at', async () => {
    prismaMock.waBotStep.findFirst.mockResolvedValue({ id: 's2', flowId: 'f1', key: 'orders' });
    prismaMock.waBotStep.findMany.mockResolvedValue([
      { key: 'home', nextStepKey: null, choices: null },
    ]);

    await deleteBotStep('f1', 's2');

    expect(prismaMock.waBotStep.delete).toHaveBeenCalledWith({ where: { id: 's2' } });
  });
});

describe('flows', () => {
  it('lets one flow at a time start on any message', async () => {
    prismaMock.waBotFlow.findFirst.mockResolvedValue({ name: 'Welcome menu' });

    await expect(updateBotFlow('f1', { triggerType: 'any', isActive: true })).rejects.toMatchObject(
      { statusCode: 409, code: 'WA_BOT_FLOW_ANY_TAKEN' }
    );
    expect(prismaMock.waBotFlow.findFirst).toHaveBeenCalledWith({
      where: { isActive: true, triggerType: 'any', id: { not: 'f1' } },
      select: { name: true },
    });
  });

  it('refuses a main menu or first step the flow does not have', async () => {
    await expect(updateBotFlow('f1', { menuStepKey: 'nowhere' })).rejects.toThrow(
      /Main menu: there is no step "nowhere"/
    );
    await expect(createBotFlow({ name: 'New', entryStepKey: 'home' })).rejects.toMatchObject({
      code: 'WA_BOT_UNKNOWN_STEP',
    });
  });

  it('takes the menu words out of the exit words', async () => {
    await updateBotFlow('f1', {
      escapeKeywords: ['cancel', 'Menu', 'stop'],
      menuKeywords: ['menu', ' Main menu ', 'MENU'],
    });

    expect(prismaMock.waBotFlow.update.mock.calls[0][0].data).toMatchObject({
      menuKeywords: { set: ['menu', 'Main menu'] },
      escapeKeywords: { set: ['cancel', 'stop'] },
    });
  });
});

describe('rich steps', () => {
  const form = {
    type: 'interactive' as const,
    interactive: { kind: 'flow' as const, bodyText: 'Fill in your details', flowId: 'M1' },
  };

  it('refuses a Flow step with no Flow to send', async () => {
    await expect(createBotStep('f1', { key: 'form', kind: 'ask_flow' })).rejects.toMatchObject({
      code: 'WA_BOT_STEP_FLOW',
    });
  });

  it('keeps a Flow step with its form, its body as the plain text', async () => {
    await createBotStep('f1', { key: 'form', kind: 'ask_flow', content: form, saveAs: 'f' });

    expect(prismaMock.waBotStep.create.mock.calls[0][0].data).toMatchObject({
      kind: 'ask_flow',
      content: form,
      prompt: 'Fill in your details',
    });
  });

  it('takes a location step', async () => {
    await expect(
      createBotStep('f1', { key: 'where', kind: 'ask_location', prompt: 'Where are you?' })
    ).resolves.toBeDefined();
  });

  it('refuses a photo above a menu sent as a list (WhatsApp shows text only there)', async () => {
    await expect(
      createBotStep('f1', {
        key: 'm',
        kind: 'choice',
        choices: options(4),
        menuHeader: { type: 'image', link: 'https://cdn.example/x.jpg' },
      })
    ).rejects.toMatchObject({ code: 'WA_BOT_STEP_HEADER' });
  });

  it('claims its files when saved, and lets them go when deleted', async () => {
    const photo = {
      type: 'media' as const,
      kind: 'image' as const,
      file: {
        key: 'whatsapp-auto-media/00000000-0000-4000-8000-000000000001.jpg',
        mime: 'image/jpeg',
        filename: 'x.jpg',
        size: 10,
      },
    };

    await createBotStep('f1', { key: 'pic', kind: 'message', content: photo });

    // The step's content, its menu header's file, and its retry message
    expect(autoMediaMock.assertAutoMediaUsable).toHaveBeenCalledWith([photo, null, null], null);
    expect(autoMediaMock.syncAutoMediaOwner.mock.calls[0][0]).toBe('botstep:s9');

    prismaMock.waBotStep.findFirst.mockResolvedValue({ id: 's2', flowId: 'f1', key: 'orders' });
    prismaMock.waBotStep.findMany.mockResolvedValue([
      { key: 'home', nextStepKey: null, choices: null },
    ]);
    await deleteBotStep('f1', 's2');

    // Keeping whatever a published version of the flow still shows
    expect(autoMediaMock.releaseAutoMediaOwner).toHaveBeenCalledWith('botstep:s2', expect.any(Set));
  });
});
