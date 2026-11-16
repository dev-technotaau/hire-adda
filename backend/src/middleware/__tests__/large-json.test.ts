/**
 * The megabyte JSON parsers only read a body for a caller with a session
 * (16 Nov 2026): the parsers run before authentication.
 */
jest.mock('../../config/env', () => ({ env: { NODE_ENV: 'test' } }));

import { carriesSession } from '../large-json';

const req = (headers: Record<string, string>) => ({ headers });

describe('carriesSession', () => {
  it('takes a bearer token, as the BFF sends one', () => {
    expect(carriesSession(req({ authorization: 'Bearer abc.def.ghi' }))).toBe(true);
  });

  it('takes the access-token cookie among others', () => {
    expect(
      carriesSession(req({ cookie: 'theme=dark; ha_access_token=abc; ha_session_id=1' }))
    ).toBe(true);
  });

  it('turns away no session, another scheme or a cookie that only looks like it', () => {
    expect(carriesSession(req({}))).toBe(false);
    expect(carriesSession(req({ authorization: 'Basic dXNlcjpwYXNz' }))).toBe(false);
    expect(carriesSession(req({ cookie: 'not_ha_access_token=abc' }))).toBe(false);
  });
});
