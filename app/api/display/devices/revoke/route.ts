
import { NextResponse } from 'next/server';

import { createServerSupabaseClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}

export async function POST(request: Request) {
  try {
    const origin = request.headers.get('origin');

    if (!origin || new URL(origin).origin !== new URL(request.url).origin) {
      return errorResponse('Origen no autorizado.', 403);
    }

    const supabase = await createServerSupabaseClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse('Debes iniciar sesión.', 401);
    }

    const body: unknown = await request.json();

    if (
      typeof body !== 'object' ||
      body === null ||
      !('deviceId' in body) ||
      typeof body.deviceId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.deviceId)
    ) {
      return errorResponse('Identificador de dispositivo inválido.', 400);
    }

    const { data, error } = await supabase.rpc(
      'revoke_screen_device',
      { p_device_id: body.deviceId },
    );

    if (error) {
      return errorResponse('No se pudo revocar el dispositivo.', 500);
    }

    if (data === false) {
      return errorResponse('No tienes permisos para revocar este dispositivo.', 403);
    }

    return NextResponse.json(
      { success: true },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return errorResponse('No se pudo procesar la revocación.', 500);
  }
}
