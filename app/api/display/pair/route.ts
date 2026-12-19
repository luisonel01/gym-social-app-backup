import {
  createHash,
  createHmac,
  randomBytes,
} from 'node:crypto';

import { NextResponse } from 'next/server';

import { createAdminSupabaseClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

const SESSION_DAYS = 30;
const COOKIE_MAX_AGE = SESSION_DAYS * 24 * 60 * 60;

type PairingResult = {
  device_id: string;
  gym_id: string;
  session_expires_at: string;
};

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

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

function isSameSiteNavigation(request: Request): boolean {
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return false;
  }

  const referer = request.headers.get('referer');
  if (!referer) return true;

  try {
    return new URL(referer).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function claimCode(code: string) {
  if (!/^\d{8}$/.test(code)) {
    throw new Error('INVALID_CODE');
  }

  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error('SERVER_CONFIG');

  const codeHash = createHmac('sha256', secret)
    .update(code)
    .digest('hex');

  const deviceToken = randomBytes(32).toString('hex');
  const sessionToken = randomBytes(32).toString('hex');

  const admin = createAdminSupabaseClient();
  const { data, error } = await admin.rpc('claim_screen_pairing_code', {
    p_code_hash: codeHash,
    p_device_token_hash: hashToken(deviceToken),
    p_session_token_hash: hashToken(sessionToken),
  });

  if (error) throw new Error('CODE_UNAVAILABLE');

  const result = Array.isArray(data)
    ? (data[0] as PairingResult | undefined)
    : undefined;

  if (!result?.device_id || !result.gym_id) {
    throw new Error('PAIRING_FAILED');
  }

  return { result, deviceToken, sessionToken };
}

function setDisplayCookies(
  response: NextResponse,
  deviceToken: string,
  sessionToken: string,
) {
  const secure = process.env.NODE_ENV === 'production';

  response.cookies.set('gs_display_device', deviceToken, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/api/display',
    maxAge: COOKIE_MAX_AGE,
  });

  response.cookies.set('gs_display_session', sessionToken, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/api/display',
    maxAge: COOKIE_MAX_AGE,
  });
}

export async function POST(request: Request) {
  if (!hasValidOrigin(request)) {
    return errorResponse('Origen no autorizado.', 403);
  }

  try {
    const body: unknown = await request.json();

    if (
      typeof body !== 'object' ||
      body === null ||
      !('code' in body) ||
      typeof body.code !== 'string'
    ) {
      return errorResponse('Código inválido.', 400);
    }

    const { result, deviceToken, sessionToken } = await claimCode(body.code.trim());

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

    setDisplayCookies(response, deviceToken, sessionToken);
    return response;
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : '';

    if (message === 'INVALID_CODE') {
      return errorResponse('El código debe contener 8 dígitos.', 400);
    }
    if (message === 'SERVER_CONFIG') {
      return errorResponse('Configuración del servidor incompleta.', 500);
    }
    if (message === 'CODE_UNAVAILABLE') {
      return errorResponse('Código inválido, vencido o utilizado.', 401);
    }

    return errorResponse('No se pudo procesar el emparejamiento.', 500);
  }
}

// Fallback para Smart TV: el formulario HTML puede enviar GET sin ejecutar React.
// El servidor reclama el código directamente y establece las cookies antes de redirigir.
export async function GET(request: Request) {
  if (!isSameSiteNavigation(request)) {
    return NextResponse.redirect(new URL('/screen?pairError=origin', request.url), 303);
  }

  const url = new URL(request.url);
  const code = (url.searchParams.get('code') ?? '').trim();

  try {
    const { deviceToken, sessionToken } = await claimCode(code);
    const response = NextResponse.redirect(new URL('/screen', request.url), 303);
    response.headers.set('Cache-Control', 'no-store');
    setDisplayCookies(response, deviceToken, sessionToken);
    return response;
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : '';
    const reason =
      message === 'INVALID_CODE' ? 'invalid' :
      message === 'CODE_UNAVAILABLE' ? 'expired' :
      message === 'SERVER_CONFIG' ? 'config' : 'failed';

    return NextResponse.redirect(
      new URL(`/screen?pairError=${reason}`, request.url),
      303,
    );
  }
}
