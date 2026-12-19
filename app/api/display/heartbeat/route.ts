
import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';

import { createAdminSupabaseClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

const COOKIE_MAX_AGE = 30 * 24 * 60 * 60;

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}

function hasValidOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');

  if (!origin) return false;

  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  if (!hasValidOrigin(request)) {
    return errorResponse('Origen no autorizado.', 403);
  }

  try {
    const cookieHeader = request.headers.get('cookie') ?? '';

    const deviceMatch = cookieHeader.match(
      /(?:^|;\s*)gs_display_device=([^;]+)/,
    );

    const sessionMatch = cookieHeader.match(
      /(?:^|;\s*)gs_display_session=([^;]+)/,
    );

    const deviceToken = deviceMatch?.[1];
    const sessionToken = sessionMatch?.[1];

    if (
      !deviceToken ||
      !sessionToken ||
      !/^[0-9a-f]{64}$/.test(deviceToken) ||
      !/^[0-9a-f]{64}$/.test(sessionToken)
    ) {
      return errorResponse('Sesión no válida.', 401);
    }

    const deviceTokenHash = createHash('sha256')
      .update(deviceToken)
      .digest('hex');

    const sessionTokenHash = createHash('sha256')
      .update(sessionToken)
      .digest('hex');

    const admin = createAdminSupabaseClient();

    const { data, error } = await admin.rpc(
      'renew_screen_session',
      {
        p_device_token_hash: deviceTokenHash,
        p_session_token_hash: sessionTokenHash,
      },
    );

    if (error || !Array.isArray(data) || !data[0]) {
      return errorResponse('Dispositivo revocado o sesión vencida.', 401);
    }

    const result = data[0] as {
      gym_id: string;
      session_expires_at: string;
    };

    const response = NextResponse.json(
      {
        success: true,
        gymId: result.gym_id,
        expiresAt: result.session_expires_at,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      },
    );

    response.cookies.set('gs_display_device', deviceToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api/display',
      maxAge: COOKIE_MAX_AGE,
    });

    response.cookies.set('gs_display_session', sessionToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/api/display',
      maxAge: COOKIE_MAX_AGE,
    });

    return response;
  } catch {
    return errorResponse('No se pudo renovar la sesión.', 500);
  }
}
