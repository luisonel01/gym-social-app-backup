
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

export async function GET(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();

    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse('Debes iniciar sesión.', 401);
    }

    const { searchParams } = new URL(request.url);
    const gymId = searchParams.get('gymId');

    if (
      !gymId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(gymId)
    ) {
      return errorResponse('Identificador de gimnasio inválido.', 400);
    }

    const { data: authorized, error: roleError } = await supabase.rpc(
      'has_gym_role',
      {
        p_gym_id: gymId,
        p_roles: ['owner', 'admin'],
      },
    );

    if (roleError || authorized !== true) {
      return errorResponse('No tienes permisos para administrar esta pantalla.', 403);
    }

    const { data: devices, error: devicesError } = await supabase
      .from('screen_devices')
      .select(
        'id, gym_id, device_name, status, last_seen_at, created_at, revoked_at',
      )
      .eq('gym_id', gymId)
      .order('created_at', { ascending: false });

    if (devicesError) {
      return errorResponse('No se pudieron consultar los dispositivos.', 500);
    }

    return NextResponse.json(
      { success: true, devices: devices ?? [] },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return errorResponse('Error al consultar los dispositivos.', 500);
  }
}
