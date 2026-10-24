import { NextRequest, NextResponse } from 'next/server';
import { authenticatedBackendFetch, setAuthCookies } from '../../_lib/proxy-helpers';

/**
 * POST /api/auth/company-claim/verify — the last step of a company claim's
 * account set-up: the email code. The backend hands the company over and
 * returns a session; like /api/auth/verify-email, the tokens become httpOnly
 * cookies and are stripped from the body.
 *
 * The browser's own session (if any) is passed on, so the backend can refuse
 * a signed-in visitor: a claim sets up the company's account signed out.
 */
const TOKEN = /^[a-f0-9]{64}$/;

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => null)) as {
      token?: unknown;
      otp?: unknown;
    } | null;
    const token = typeof body?.token === 'string' ? body.token : '';
    const otp = typeof body?.otp === 'string' ? body.otp : '';
    if (!TOKEN.test(token)) {
      return NextResponse.json(
        { success: false, error: { code: 'CLAIM_LINK_INVALID', message: 'This link is invalid' } },
        { status: 400 },
      );
    }

    const res = await authenticatedBackendFetch(`/company-claims/onboarding/${token}/verify`, {
      method: 'POST',
      body: JSON.stringify({ otp }),
      request,
    });
    const data = await res.json();
    if (!res.ok) return NextResponse.json(data, { status: res.status });

    const { accessToken, refreshToken, sessionId, ...safeData } = data.data || {};
    if (accessToken && refreshToken) {
      const response = NextResponse.json({ ...data, data: safeData });
      return setAuthCookies(response, accessToken, refreshToken, true, sessionId);
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { status: 'error', message: 'Internal server error' },
      { status: 500 },
    );
  }
}
