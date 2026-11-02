import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '../../_lib/proxy-helpers';

/**
 * Asks for an MFA recovery code, with the account's password. Here rather than through
 * the generic proxy, like sign-in itself: a wrong password is a 401, and the api client
 * takes a 401 to mean the session has ended, retrying it and signing out.
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    const res = await backendFetch('/auth/mfa/recovery/request', {
      method: 'POST',
      body: JSON.stringify(body),
      request,
    });

    return NextResponse.json(await res.json(), { status: res.status });
  } catch (err) {
    console.error('[BFF] mfa-recovery request failed', err);
    return NextResponse.json(
      { status: 'error', message: 'Internal server error' },
      { status: 500 },
    );
  }
}
