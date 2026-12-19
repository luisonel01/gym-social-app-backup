import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';

import { createAdminSupabaseClient } from '@/lib/supabase/admin';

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

type RotationRow = {
  section_key: string;
  duration_seconds: number;
};

type AnnouncementRow = {
  id: string;
  title: string;
  message: string;
  priority: number;
  duration_seconds: number;
  ends_at: string;
};

type AttendanceSessionRow = {
  id: string;
  user_id: string;
  entry_at: string;
  exit_at: string | null;
  session_status: 'open' | 'closed' | 'cancelled';
};

type ActiveMembershipRow = {
  user_id: string;
};

type ScreenProfileRow = {
  id: string;
  full_name: string | null;
  username: string | null;
  bio: string | null;
  activities: string[] | null;
  avatar_path: string | null;
  profile_visibility: string | null;
};

type PresenceConfirmationRow = {
  attendance_session_id: string;
  confirmed_at: string;
};

export async function GET(request: Request) {
  try {
    const cookieHeader = request.headers.get('cookie') ?? '';
    const deviceToken = cookieHeader.match(/(?:^|;\s*)gs_display_device=([^;]+)/)?.[1];
    const sessionToken = cookieHeader.match(/(?:^|;\s*)gs_display_session=([^;]+)/)?.[1];

    if (
      !deviceToken ||
      !sessionToken ||
      !/^[0-9a-f]{64}$/.test(deviceToken) ||
      !/^[0-9a-f]{64}$/.test(sessionToken)
    ) {
      return errorResponse('Sesión no válida.', 401);
    }

    const deviceTokenHash = createHash('sha256').update(deviceToken).digest('hex');
    const sessionTokenHash = createHash('sha256').update(sessionToken).digest('hex');
    const admin = createAdminSupabaseClient();

    const { data: session, error: sessionError } = await admin
      .from('screen_sessions')
      .select('id, device_id, expires_at, revoked_at')
      .eq('session_token_hash', sessionTokenHash)
      .is('revoked_at', null)
      .maybeSingle();

    if (
      sessionError ||
      !session ||
      new Date(session.expires_at).getTime() <= Date.now()
    ) {
      return errorResponse('Sesión vencida o revocada.', 401);
    }

    const { data: device, error: deviceError } = await admin
      .from('screen_devices')
      .select('id, gym_id, device_name, status, revoked_at')
      .eq('id', session.device_id)
      .eq('device_token_hash', deviceTokenHash)
      .eq('status', 'active')
      .is('revoked_at', null)
      .maybeSingle();

    if (deviceError || !device) {
      return errorResponse('Dispositivo revocado o no válido.', 401);
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const threeHoursAgoIso = new Date(now.getTime() - 3 * 60 * 60 * 1000).toISOString();

    const [gymResult, settingsResult, rotationResult, announcementsResult] = await Promise.all([
      admin
        .from('gyms')
        .select('id, name, timezone')
        .eq('id', device.gym_id)
        .maybeSingle(),
      admin
        .from('screen_settings')
        .select('enabled, refresh_seconds, show_attending_now, show_challenges, show_posts, show_announcements, show_quarterly_progress, show_monthly_rankings')
        .eq('gym_id', device.gym_id)
        .maybeSingle(),
      admin
        .from('screen_rotation_items')
        .select('section_key, duration_seconds, position')
        .eq('gym_id', device.gym_id)
        .eq('is_enabled', true)
        .order('position', { ascending: true }),
      admin
        .from('screen_announcements')
        .select('id, title, message, priority, duration_seconds, ends_at')
        .eq('gym_id', device.gym_id)
        .eq('is_active', true)
        .lte('starts_at', nowIso)
        .gt('ends_at', nowIso)
        .order('priority', { ascending: false })
        .order('starts_at', { ascending: true }),
    ]);

    if (gymResult.error || !gymResult.data) {
      return errorResponse('No se encontró el gimnasio asociado a esta pantalla.', 404);
    }
    if (settingsResult.error || rotationResult.error || announcementsResult.error) {
      return errorResponse('No se pudo cargar la configuración de la pantalla.', 500);
    }

    const settings = settingsResult.data;
    const disabled = settings?.enabled === false;
    const allowedSections: Record<string, boolean> = {
      attending_now: settings?.show_attending_now ?? true,
      challenges: settings?.show_challenges ?? true,
      community_posts: settings?.show_posts ?? true,
      announcements: settings?.show_announcements ?? true,
      quarterly_progress: settings?.show_quarterly_progress ?? false,
      rankings: settings?.show_monthly_rankings ?? true,
      welcome: true,
      motivation: true,
    };

    let attendingNowItems: Array<{
      id: string;
      name: string;
      since: string;
      bio: string | null;
      activities: string[];
      avatarUrl: string | null;
      profileUrl: string | null;
      qrImageUrl: string | null;
    }> = [];

    if (!disabled && allowedSections.attending_now) {
      const { data: sessionRows, error: attendanceError } = await admin
        .from('attendance_sessions')
        .select('id, user_id, entry_at, exit_at, session_status')
        .eq('gym_id', device.gym_id)
        .eq('session_status', 'open')
        .is('exit_at', null)
        .gte('entry_at', threeHoursAgoIso)
        .lte('entry_at', nowIso)
        .order('entry_at', { ascending: true });

      if (attendanceError) {
        return errorResponse('No se pudo consultar la asistencia del gimnasio.', 500);
      }

      const openSessions = (sessionRows ?? []) as AttendanceSessionRow[];
      const candidateUserIds = [...new Set(openSessions.map((row) => row.user_id))];

      if (candidateUserIds.length > 0) {
        const [membershipsResult, profilesResult] = await Promise.all([
          admin
            .from('gym_memberships')
            .select('user_id')
            .eq('gym_id', device.gym_id)
            .eq('status', 'active')
            .in('user_id', candidateUserIds),
          admin
            .from('profiles')
            .select('id, full_name, username, bio, activities, avatar_path, profile_visibility')
            .eq('public_screen_opt_in', true)
            .in('id', candidateUserIds),
        ]);

        if (membershipsResult.error || profilesResult.error) {
          return errorResponse('No se pudo validar la visibilidad de los socios.', 500);
        }

        const activeMemberIds = new Set(
          ((membershipsResult.data ?? []) as ActiveMembershipRow[]).map((row) => row.user_id),
        );
        const profiles = (profilesResult.data ?? []) as ScreenProfileRow[];
        const visibleProfiles = new Map(
          profiles
            .filter((profile) => activeMemberIds.has(profile.id))
            .map((profile) => [profile.id, profile]),
        );

        const visibleSessions = openSessions.filter((row) => visibleProfiles.has(row.user_id));
        const visibleSessionIds = visibleSessions.map((row) => row.id);

        if (visibleSessionIds.length > 0) {
          const { data: confirmationRows, error: confirmationsError } = await admin
            .from('attendance_presence_confirmations')
            .select('attendance_session_id, confirmed_at')
            .in('attendance_session_id', visibleSessionIds);

          if (confirmationsError) {
            return errorResponse('No se pudo consultar la confirmación de presencia.', 500);
          }

          const confirmations = new Set(
            ((confirmationRows ?? []) as PresenceConfirmationRow[]).map(
              (row) => row.attendance_session_id,
            ),
          );
          const twoHoursMs = 2 * 60 * 60 * 1000;
          const threeHoursMs = 3 * 60 * 60 * 1000;

          const eligibleSessions = visibleSessions.filter((row) => {
            // La antigüedad siempre se calcula desde la entrada original.
            const elapsedMs = now.getTime() - new Date(row.entry_at).getTime();
            if (elapsedMs < 0 || elapsedMs >= threeHoursMs) return false;
            if (elapsedMs < twoHoursMs) return true;
            return confirmations.has(row.id);
          });

          attendingNowItems = await Promise.all(
            eligibleSessions.map(async (row) => {
              const profile = visibleProfiles.get(row.user_id);
              const username = profile?.username?.trim() || null;
              let avatarUrl: string | null = null;

              if (profile?.avatar_path) {
                const { data: avatarData } = await admin.storage
                  .from('profile-media')
                  .createSignedUrl(profile.avatar_path, 30 * 60);
                avatarUrl = avatarData?.signedUrl ?? null;
              }

              // El QR solo se genera para perfiles configurados como públicos.
              const isPublicProfile =
                profile?.profile_visibility === 'public' && Boolean(username);
              const siteBaseUrl = (
                process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin
              ).replace(/\/+$/, '');
              const profileUrl = isPublicProfile
                ? `${siteBaseUrl}/perfil/${encodeURIComponent(username as string)}`
                : null;
              const qrImageUrl = profileUrl
                ? `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(profileUrl)}`
                : null;

              return {
                id: row.id,
                name: profile?.full_name?.trim() || username || 'Socio',
                since: row.entry_at,
                bio: profile?.bio?.trim() || null,
                activities: Array.isArray(profile?.activities) ? profile.activities : [],
                avatarUrl,
                profileUrl,
                qrImageUrl,
              };
            }),
          );
        }
      }
    }

    const configuredRotation = (rotationResult.data ?? []) as RotationRow[];
    const fallbackRotation: RotationRow[] = [
      { section_key: 'welcome', duration_seconds: 12 },
      { section_key: 'attending_now', duration_seconds: 12 },
      { section_key: 'rankings', duration_seconds: 12 },
      { section_key: 'challenges', duration_seconds: 12 },
      { section_key: 'community_posts', duration_seconds: 12 },
      { section_key: 'announcements', duration_seconds: 12 },
      { section_key: 'motivation', duration_seconds: 12 },
    ];
    const rotation = configuredRotation.length ? configuredRotation : fallbackRotation;

    const sections = rotation
      .filter((section) => allowedSections[section.section_key] !== false)
      .map((section) => ({
        key: section.section_key,
        durationSeconds: section.duration_seconds,
        items: section.section_key === 'attending_now' ? attendingNowItems : [],
      }));

    const announcements = (announcementsResult.data ?? []) as AnnouncementRow[];

    return NextResponse.json(
      {
        success: true,
        disabled,
        gym: {
          id: gymResult.data.id,
          name: gymResult.data.name,
          timezone: gymResult.data.timezone ?? undefined,
        },
        device: { name: device.device_name },
        generatedAt: nowIso,
        refreshSeconds: settings?.refresh_seconds ?? 30,
        announcements,
        sections,
        emptyMessage: 'Entrena. Conecta. Supera tus límites.',
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      },
    );
  } catch {
    return errorResponse('No se pudo consultar la pantalla.', 500);
  }
}
