import { NextResponse } from 'next/server';
import { createHmac, randomInt } from 'node:crypto';

import { createServerSupabaseClient } from '@/lib/supabase/server';
import { createAdminSupabaseClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

const CODE_VALIDITY_MINUTES = 5;
const MAX_INSERT_ATTEMPTS = 5;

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
    if (!hasValidOrigin(request)) {
  return errorResponse('Origen de solicitud no autorizado.', 403);
 }
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return errorResponse('Debes iniciar sesión.', 401);
    }

    const body = await request.json().catch(() => null);

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return errorResponse('Solicitud inválida.', 400);
    }

    const gymId =
      typeof body.gymId === 'string' ? body.gymId.trim() : '';

    const deviceName =
      typeof body.deviceName === 'string'
        ? body.deviceName.trim()
        : '';

    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    if (!uuidPattern.test(gymId)) {
      return errorResponse('Identificador de gimnasio inválido.', 400);
    }

    if (deviceName.length < 2 || deviceName.length > 80) {
      return errorResponse(
        'El nombre de pantalla debe tener entre 2 y 80 caracteres.',
        400,
      );
    }

    const { data: hasPermission, error: permissionError } =
      await supabase.rpc('has_gym_role', {
        p_gym_id: gymId,
        p_roles: ['owner', 'admin'],
      });

    if (permissionError) {
      console.error('Error verificando permisos DISPLAY:', permissionError);
      return errorResponse('No se pudieron verificar tus permisos.', 500);
    }

    if (hasPermission !== true) {
      return errorResponse(
        'No tienes permisos para administrar las pantallas de este gimnasio.',
        403,
      );
    }

    const admin = createAdminSupabaseClient();
    const secretKey = process.env.SUPABASE_SECRET_KEY;

    if (!secretKey) {
      return errorResponse('Configuración administrativa incompleta.', 500);
    }

    for (let attempt = 0; attempt < MAX_INSERT_ATTEMPTS; attempt++) {
      const code = randomInt(0, 100_000_000)
        .toString()
        .padStart(8, '0');

      const codeHash = createHmac('sha256', secretKey)
        .update(code)
        .digest('hex');

      const expiresAt = new Date(
        Date.now() + CODE_VALIDITY_MINUTES * 60 * 1000,
      ).toISOString();

      const { data, error } = await admin
        .from('screen_pairing_codes')
        .insert({
          gym_id: gymId,
          code_hash: codeHash,
          device_name: deviceName,
          expires_at: expiresAt,
          created_by: user.id,
        })
        .select('id, expires_at')
        .single();

      if (!error && data) {
        return NextResponse.json(
          {
            success: true,
            code,
            expiresAt: data.expires_at,
            expiresInSeconds: CODE_VALIDITY_MINUTES * 60,
          },
          {
            status: 201,
            headers: { 'Cache-Control': 'no-store' },
          },
        );
      }

      if (error?.code !== '23505') {
        console.error('Error creando código DISPLAY:', error);
        return errorResponse('No se pudo generar el código.', 500);
      }
    }

    return errorResponse(
      'No se pudo generar un código único. Inténtalo nuevamente.',
      503,
    );
  } catch (error) {
    console.error('Error inesperado en pairing-code:', error);
    return errorResponse('Error interno del servidor.', 500);
  }
}

function hasValidOrigin(request: Request) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');

  if (!origin || !host) return false;

  try {
    const originUrl = new URL(origin);

    return originUrl.host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}
