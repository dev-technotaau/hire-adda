import { NextRequest, NextResponse } from 'next/server';
import { backendFetch, setAuthCookies } from '../_lib/proxy-helpers';

/**
 * The second step of a sign-in through Google, LinkedIn or Firebase on an account
 * with MFA: the code goes to the backend, and the session comes back as cookies.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const res = await backendFetch('/auth/mfa/challenge', {
      method: 'POST',
      body: JSON.stringify(body),
      request,
    });

    const data = await res.json();

    if (!res.ok) {
      return NextResponse.json(data, { status: res.status });
    }

    // Set httpOnly cookies, strip tokens from response
    const { accessToken, refreshToken, sessionId, ...safeData } = data.data || {};

    if (accessToken && refreshToken) {
      const response = NextResponse.json({
        ...data,
        data: safeData,
      });
      return setAuthCookies(response, accessToken, refreshToken, true, sessionId);
    }

    return NextResponse.json(data);
  } catch (err) {
    console.error('[BFF] mfa-challenge failed', err);
    return NextResponse.json(
      { status: 'error', message: 'Internal server error' },
      { status: 500 },
    );
  }
}
