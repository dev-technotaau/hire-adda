const sanitize = jest.fn((dirty: string) => `clean:${dirty}`);
const clearWindow = jest.fn();

jest.mock('isomorphic-dompurify', () => ({
  __esModule: true,
  default: { sanitize: (dirty: string) => sanitize(dirty) },
  clearWindow: () => clearWindow(),
}));
jest.mock('../../config/logger', () => ({ __esModule: true, default: { warn: jest.fn() } }));

import { PARSES_PER_WINDOW, sanitizeHtml } from '../html-sanitizer';

describe('sanitizeHtml', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns what DOMPurify returns', () => {
    expect(sanitizeHtml('plain', { ALLOWED_TAGS: [] })).toBe('clean:plain');
  });

  it('never replaces the window for text with no tags, which is not parsed', () => {
    for (let i = 0; i < PARSES_PER_WINDOW * 2; i++) sanitizeHtml('no tags here', {});
    expect(clearWindow).not.toHaveBeenCalled();
  });

  it('replaces the window once every PARSES_PER_WINDOW parsed strings', () => {
    for (let i = 0; i < PARSES_PER_WINDOW - 1; i++) sanitizeHtml('<p>x</p>', {});
    expect(clearWindow).not.toHaveBeenCalled();

    sanitizeHtml('<p>x</p>', {});
    expect(clearWindow).toHaveBeenCalledTimes(1);

    for (let i = 0; i < PARSES_PER_WINDOW; i++) sanitizeHtml('<p>x</p>', {});
    expect(clearWindow).toHaveBeenCalledTimes(2);
  });

  it('still returns the result when the window cannot be replaced', () => {
    clearWindow.mockImplementationOnce(() => {
      throw new Error('jsdom failed');
    });
    let last = '';
    for (let i = 0; i < PARSES_PER_WINDOW; i++) last = sanitizeHtml('<p>x</p>', {});
    expect(clearWindow).toHaveBeenCalledTimes(1);
    expect(last).toBe('clean:<p>x</p>');
  });
});
