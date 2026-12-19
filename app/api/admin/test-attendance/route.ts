import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';

import { createAdminSupabaseClient } from '@/lib/supabase/admin';
import { createServerSupabaseClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

function errorResponse(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { 'Cache-Control': 'no-store' } },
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

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  if (!hasValidOrigin(request)) {
    return errorResponse('Origen no autorizado.', 403);
  }

  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== 'object') {
      return errorResponse('Solicitud no válida.', 400);
    }

    const { gymId, userId } = body as { gymId?: unknown; userId?: unknown };
    if (
      typeof gymId !== 'string' || !UUID_PATTERN.test(gymId) ||
      typeof userId !== 'string' || !UUID_PATTERN.test(userId)
    ) {
      return errorResponse('Selecciona un gimnasio y un socio válidos.', 400);
    }

    // Authenticate the caller with their own cookie-backed Supabase session.
    const authClient = await createServerSupabaseClient();
    const { data: authData, error: authError } = await authClient.auth.getUser();
    if (authError || !authData.user) {
      return errorResponse('Tu sesión venció. Inicia sesión nuevamente.', 401);
    }

    // The role check runs with the caller's JWT, never with the service key.
    const { data: isAdmin, error: roleError } = await authClient.rpc('has_gym_role', {
      p_gym_id: gymId,
      p_roles: ['owner', 'admin'],
    });
    if (roleError) {
      return errorResponse('No se pudo verificar tu autorización.', 403);
    }
    if (isAdmin !== true) {
      return errorResponse('Solo el propietario o administrador puede realizar esta prueba.', 403);
    }

    // Service role is used only after the caller has been authenticated and authorized.
    const admin = createAdminSupabaseClient();
    const { data: membership, error: membershipError } = await admin
      .from('gym_memberships')
      .select('user_id')
      .eq('gym_id', gymId)
      .eq('user_id', userId)
      .eq('status', 'active')
      .maybeSingle();

    if (membershipError) {
      return errorResponse('No se pudo validar la membresía del socio.', 500);
    }
    if (!membership) {
      return errorResponse('El socio seleccionado no tiene una membresía activa en este gimnasio.', 400);
    }

    // Do not create a test event over an existing real, still-open attendance session.
    const { data: openSession, error: sessionError } = await admin
      .from('attendance_sessions')
      .select('id')
      .eq('gym_id', gymId)
      .eq('user_id', userId)
      .eq('session_status', 'open')
      .is('exit_at', null)
      .limit(1)
      .maybeSingle();

    if (sessionError) {
      return errorResponse('No se pudo comprobar si el socio ya tiene una sesión abierta.', 500);
    }
    if (openSession) {
      return errorResponse('Este socio ya tiene una sesión abierta. No creamos otra para evitar alterar una asistencia real.', 409);
    }

    const occurredAt = new Date().toISOString();
    const externalEventId = `gym-social-test-${randomUUID()}`;
    const { data: eventId, error: eventError } = await admin.rpc('record_access_event', {
      p_gym_id: gymId,
      p_user_id: userId,
      p_event_type: 'entry',
      p_occurred_at: occurredAt,
      p_external_event_id: externalEventId,
    });

    if (eventError || !eventId) {
      return errorResponse('No se pudo registrar la entrada de prueba.', 500);
    }

    return NextResponse.json(
      { success: true, eventId, occurredAt, message: 'Entrada de prueba registrada.' },
      { status: 200, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return errorResponse('No se pudo procesar la entrada de prueba.', 500);
  }
}
