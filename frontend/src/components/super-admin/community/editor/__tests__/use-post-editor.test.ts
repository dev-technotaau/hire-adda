/**
 * Writing a post (docs/community-feed/PLAN.md 6.2, 7.3): nothing typed is
 * lost, whatever the connection does, and nobody's work is replaced.
 */
import { act, renderHook } from '@testing-library/react';
import { keepBackup, readBackup } from '@/lib/community/draft-backup';
import { blankContent } from '@/lib/community/post-content';
import type { PostContent, SavedState } from '@/types/community-admin';
import { usePostEditor, type EditorStart } from '../use-post-editor';

const service = { create: jest.fn(), autosave: jest.fn() };
jest.mock('@/services/community-admin.service', () => ({
  communityAdmin: {
    create: (...args: unknown[]) => service.create(...args),
    autosave: (...args: unknown[]) => service.autosave(...args),
  },
}));

const ID = '00000000-0000-4000-8000-000000000001';
const ME = 'staff-1';
const START = new Date('2026-12-01T12:00:00Z').getTime();
const MINUTE = 60_000;

const post = (headline: string): PostContent => ({ ...blankContent('SOCIAL'), headline });

const saved = (version = 1, over: Partial<SavedState> = {}): SavedState => ({
  id: ID,
  number: 1042,
  status: 'DRAFT',
  version,
  url: null,
  updatedAt: new Date(START - 60 * MINUTE).toISOString(),
  scheduledAt: null,
  pendingAt: null,
  ...over,
});

const open = (over: Partial<EditorStart> = {}) =>
  renderHook(() =>
    usePostEditor(
      { id: ID, content: blankContent('SOCIAL'), media: {}, state: null, savedBy: null, ...over },
      ME,
    ),
  );
type Editor = ReturnType<typeof open>['result'];

const type = (editor: Editor, headline: string) => act(() => editor.current.change({ headline }));
/** Time goes by, and everything it starts finishes */
const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

/** A save the test finishes itself */
function later() {
  let give: (value: SavedState) => void = () => undefined;
  const promise = new Promise<SavedState>((resolve) => (give = resolve));
  return { promise, give };
}

beforeEach(() => {
  jest.useFakeTimers({ now: START });
  window.localStorage.clear();
  service.create.mockReset().mockResolvedValue(saved());
  service.autosave.mockReset().mockResolvedValue(saved(2));
});
afterEach(() => {
  jest.useRealTimers();
});

describe('saving', () => {
  it('saves a new post after a pause, once there’s something in it', async () => {
    const { result } = open();
    act(() => result.current.change({ labels: [] }));
    await wait(3_000);
    expect(service.create).not.toHaveBeenCalled();

    type(result, 'Sales jobs');
    expect(result.current.status).toBe('unsaved');
    await wait(1_000);
    expect(service.create).not.toHaveBeenCalled();
    await wait(1_000);
    expect(service.create).toHaveBeenCalledWith(
      ID,
      expect.objectContaining({ headline: 'Sales jobs' }),
    );
    expect(result.current.status).toBe('saved');
  });

  it('doesn’t wait for a pause that never comes', async () => {
    const { result } = open();
    for (let i = 0; i < 12; i += 1) {
      type(result, `Sales ${i}`);
      await wait(1_000);
    }
    expect(service.create).toHaveBeenCalledTimes(1);
  });

  it('saves one at a time, then whatever was typed meanwhile', async () => {
    const first = later();
    service.create.mockReturnValue(first.promise);
    const { result } = open();
    type(result, 'One');
    await wait(2_000);
    type(result, 'Two');
    await wait(5_000);
    expect(result.current.status).toBe('saving');
    expect(service.autosave).not.toHaveBeenCalled();

    first.give(saved(1));
    await wait(0);
    expect(service.autosave).toHaveBeenCalledTimes(1);
    expect(service.autosave).toHaveBeenCalledWith(ID, {
      content: expect.objectContaining({ headline: 'Two' }),
      version: 1,
      pendingAt: null,
    });
    expect(result.current.status).toBe('saved');
    expect(result.current.isSaved()).toBe(true);
  });

  it('keeps what was typed in this browser until the server has it', async () => {
    const { result } = open();
    type(result, 'Kept');
    expect(readBackup(ID)?.content.headline).toBe('Kept');
    await wait(2_000);
    expect(readBackup(ID)).toBeNull();
  });

  it('what’s typed during a save is kept as being on top of it', async () => {
    const first = later();
    service.create.mockReturnValue(first.promise);
    const { result } = open();
    type(result, 'One');
    await wait(1_500);
    type(result, 'Two');
    expect(readBackup(ID)).toMatchObject({ version: null });
    first.give(saved(1));
    await wait(0);
    expect(readBackup(ID)).toMatchObject({
      content: { headline: 'Two' },
      version: 1,
      pendingAt: null,
    });
  });

  it('tries again by itself when the connection drops', async () => {
    service.create.mockRejectedValueOnce({ statusCode: 0, message: 'Network Error' });
    const { result } = open();
    type(result, 'Kept');
    await wait(1_500);
    expect(result.current.status).toBe('offline');
    expect(readBackup(ID)?.content.headline).toBe('Kept');
    await wait(4_000);
    expect(service.create).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe('saved');
  });

  it('saves as soon as the connection is back', async () => {
    service.create.mockRejectedValueOnce({ statusCode: 503, message: 'Busy' });
    const { result } = open();
    type(result, 'Kept');
    await wait(1_500);
    act(() => void window.dispatchEvent(new Event('online')));
    await wait(0);
    expect(result.current.status).toBe('saved');
  });

  it('stops when someone else has changed the post, and replaces nothing', async () => {
    service.autosave.mockRejectedValue({
      statusCode: 409,
      code: 'STALE_WRITE',
      message: 'Someone else changed this post.',
    });
    const { result } = open({ content: post('Theirs'), state: saved(3) });
    type(result, 'Mine');
    await wait(1_500);
    expect(result.current.status).toBe('conflict');
    expect(result.current.problem).toBe('Someone else changed this post.');
    type(result, 'Mine again');
    await wait(60_000);
    expect(service.autosave).toHaveBeenCalledTimes(1);
    expect(readBackup(ID)?.content.headline).toBe('Mine');

    const send = jest.fn();
    await act(async () => {
      await expect(result.current.commit(send)).rejects.toThrow('Reload it first');
    });
    expect(send).not.toHaveBeenCalled();
  });
});

describe('publishing', () => {
  it('saves a new post first, then sends that version', async () => {
    const { result } = open();
    type(result, 'Sales jobs');
    const send = jest.fn(async () => ({ state: saved(2, { status: 'PUBLISHED' }) }));
    await act(async () => {
      await result.current.commit(send);
    });
    expect(send).toHaveBeenCalledWith(
      ID,
      expect.objectContaining({ headline: 'Sales jobs' }),
      saved(1),
    );
    expect(result.current.status).toBe('saved');
    expect(result.current.isLive).toBe(true);
    // Its own save isn't sent again
    await wait(20_000);
    expect(service.create).toHaveBeenCalledTimes(1);
    expect(service.autosave).not.toHaveBeenCalled();
  });

  it('a post that fails its checks is still there to fix', async () => {
    const { result } = open({ content: post('Sales'), state: saved() });
    type(result, 'Pay a fee to apply');
    const failed = { statusCode: 400, code: 'COMMUNITY_CHECKS', message: 'Asks for money' };
    await act(async () => {
      await expect(result.current.commit(jest.fn().mockRejectedValue(failed))).rejects.toEqual(
        failed,
      );
    });
    expect(result.current.status).toBe('unsaved');
    expect(result.current.content.headline).toBe('Pay a fee to apply');
    // It still saves itself
    await wait(2_000);
    expect(service.autosave).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('saved');
  });

  it('a new post that fails its checks is a saved draft', async () => {
    const { result } = open();
    type(result, 'Sales jobs');
    const failed = { statusCode: 400, code: 'COMMUNITY_CHECKS', message: 'Add the pay' };
    await act(async () => {
      await result.current.commit(jest.fn().mockRejectedValue(failed)).catch(() => undefined);
    });
    expect(result.current.status).toBe('saved');
    expect(result.current.state).toEqual(saved(1));
    await wait(20_000);
    expect(service.create).toHaveBeenCalledTimes(1);
    expect(service.autosave).not.toHaveBeenCalled();
  });

  it('stays saved when only sending it failed', async () => {
    const { result } = open({ content: post('Sales'), state: saved() });
    const send = jest.fn().mockRejectedValue({ statusCode: 503, message: 'Busy' });
    await act(async () => {
      await result.current.commit(send).catch(() => undefined);
    });
    expect(result.current.status).toBe('saved');
  });

  it('stops when the post is already live', async () => {
    const { result } = open({ content: post('Sales'), state: saved() });
    const send = jest
      .fn()
      .mockRejectedValue({ statusCode: 409, code: 'ALREADY_PUBLISHED', message: 'It’s live.' });
    await act(async () => {
      await result.current.commit(send).catch(() => undefined);
    });
    expect(result.current.status).toBe('conflict');
  });

  it('keeps trying to save when the server can’t be reached, but never to publish', async () => {
    const { result } = open({ content: post('Sales'), state: saved() });
    type(result, 'Sales jobs');
    const send = jest.fn().mockRejectedValue({ statusCode: 503, message: 'Busy' });
    await act(async () => {
      await result.current.commit(send).catch(() => undefined);
    });
    expect(result.current.status).toBe('offline');
    await wait(4_000);
    expect(service.autosave).toHaveBeenCalledTimes(1);
    expect(result.current.status).toBe('saved');
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('changes that never reached the server', () => {
  const version = 3;
  /** Kept ten minutes ago, from version 3 */
  const keep = (over: Partial<Parameters<typeof keepBackup>[1]> = {}) =>
    keepBackup(ID, {
      content: post('Mine'),
      at: START - 10 * MINUTE,
      version,
      pendingAt: null,
      ...over,
    });
  /** The post as it opens now */
  const reopen = async (state: SavedState | null, savedBy: string | null, headline = 'Theirs') => {
    const { result } = open({
      content: state ? post(headline) : blankContent('SOCIAL'),
      state,
      savedBy,
    });
    await wait(0);
    return result;
  };
  const justNow = { updatedAt: new Date(START - MINUTE).toISOString() };

  it('can be brought back, and are then saved', async () => {
    keep();
    const result = await reopen(saved(version), 'staff-2');
    expect(result.current.found).toMatchObject({ apart: false });
    act(() => result.current.restoreFound());
    expect(result.current.content.headline).toBe('Mine');
    expect(result.current.found).toBeNull();
    await wait(2_000);
    expect(service.autosave.mock.calls[0][1].content.headline).toBe('Mine');
  });

  it('can be brought back after a colleague only pinned or moved the post', async () => {
    keep();
    const result = await reopen(saved(version, justNow), 'staff-2');
    expect(result.current.found).toMatchObject({ apart: false });
  });

  it('can be brought back when they’re newer than this person’s own last save', async () => {
    keep();
    const result = await reopen(saved(version + 1), ME);
    expect(result.current.found).toMatchObject({ apart: false });
  });

  it('can be brought back for a post that was never saved', async () => {
    keep({ version: null });
    const result = await reopen(null, null);
    expect(result.current.found).toMatchObject({ apart: false });
  });

  it('only stay apart once someone else has saved it, even earlier', async () => {
    for (const state of [
      saved(version + 1),
      saved(version + 1, justNow),
      saved(version, { status: 'PUBLISHED', pendingAt: saved().updatedAt }),
    ]) {
      keep();
      const result = await reopen(state, 'staff-2');
      expect(result.current.found).toMatchObject({ apart: true });
      act(() => result.current.restoreFound());
      expect(result.current.content.headline).toBe('Theirs');
      // Still here until they're discarded or kept as a new draft
      expect(readBackup(ID)?.content.headline).toBe('Mine');
      act(() => result.current.ignoreFound());
      expect(result.current.found).toBeNull();
      expect(readBackup(ID)).toBeNull();
    }
  });

  it('aren’t offered once the server has them', async () => {
    keep();
    const result = await reopen(saved(version + 1), 'staff-2', 'Mine');
    expect(result.current.found).toBeNull();
    expect(readBackup(ID)).toBeNull();
  });

  it('are still offered next time when the post is sent without choosing', async () => {
    keep();
    const result = await reopen(saved(version), ME);
    const send = jest.fn().mockResolvedValue({
      state: saved(version + 1, { status: 'PUBLISHED' }),
    });
    await act(async () => {
      await result.current.commit(send);
    });
    expect(result.current.status).toBe('saved');
    expect(readBackup(ID)?.content.headline).toBe('Mine');
  });

  it('can be discarded without losing what was typed since', async () => {
    keep();
    const result = await reopen(saved(version), ME);
    type(result, 'Newer');
    act(() => result.current.ignoreFound());
    expect(readBackup(ID)?.content.headline).toBe('Newer');
  });
});
