/**
 * Tests for the WhatsApp error funnel (src/utils/whatsapp-metrics.ts).
 *
 * `captureWaException` is fired with `void` from workers, the webhook path and
 * the process-level handlers, so it must never reject: an error tracker that
 * throws while reporting an error turns one failure into an unhandled
 * rejection. Hire Adda reports through the platform's Sentry SDK (instrument.ts
 * initialises it); the WhatsApp Cloud Module, which has no SDK, posts envelopes
 * of its own, and those tests do not apply here.
 */

const captureExceptionMock = jest.fn();
jest.mock('@sentry/node', () => ({ captureException: captureExceptionMock }));

import { captureWaException } from '../whatsapp-metrics';

beforeEach(() => {
  captureExceptionMock.mockReset();
});

describe('captureWaException', () => {
  it('reports through the platform Sentry, tagged as WhatsApp', async () => {
    const err = new TypeError('bad shape');

    await captureWaException(err, { jobId: 'j1' });

    expect(captureExceptionMock).toHaveBeenCalledWith(err, {
      tags: { area: 'whatsapp' },
      extra: { jobId: 'j1' },
    });
  });

  it('reports a thrown non-Error as it was thrown', async () => {
    await captureWaException('just a string');

    expect(captureExceptionMock).toHaveBeenCalledWith('just a string', {
      tags: { area: 'whatsapp' },
      extra: undefined,
    });
  });

  it('resolves rather than rejects when the SDK throws', async () => {
    captureExceptionMock.mockImplementation(() => {
      throw new Error('sdk down');
    });

    await expect(captureWaException(new Error('boom'))).resolves.toBeUndefined();
  });
});
