import { createClient } from 'npm:@supabase/supabase-js@2.120.0';

const MAX_BODY_BYTES = 8 * 1024;
const MAX_PAST_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-gym-webhook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: corsHeaders });
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function sha256Hex(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function readBoundedBody(request: Request): Promise<string> {
  const declaredLength = request.headers.get('content-length');
  if (declaredLength !== null) {
    const parsedLength = Number(declaredLength);
    if (!Number.isSafeInteger(parsedLength) || parsedLength < 0) {
      throw new Error('INVALID_CONTENT_LENGTH');
    }
    if (parsedLength > MAX_BODY_BYTES) throw new Error('PAYLOAD_TOO_LARGE');
  }

  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error('PAYLOAD_TOO_LARGE');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(body);
}

function isValidIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 40) return false;
  // Require an explicit timezone; reject locale-dependent or timezone-free dates.
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const offsetHour = match[9] ? Number(match[9]) : 0;
  const offsetMinute = match[10] ? Number(match[10]) : 0;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth &&
    hour <= 23 && minute <= 59 && second <= 59 &&
    offsetHour <= 23 && offsetMinute <= 59 && Number.isFinite(Date.parse(value));
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return jsonError('Method not allowed', 405);

  const incomingSecret = request.headers.get('x-gym-webhook-secret') ?? '';
  if (!/^[0-9a-f]{64}$/i.test(incomingSecret)) return jsonError('Unauthorized', 401);

  let rawBody: string;
  try {
    rawBody = await readBoundedBody(request);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    if (reason === 'PAYLOAD_TOO_LARGE') return jsonError('Payload too large', 413);
    return jsonError('Invalid request body', 400);
  }

  let payload: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonError('Invalid JSON object', 400);
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return jsonError('Invalid JSON body', 400);
  }

  const gymId = typeof payload.gym_id === 'string' ? payload.gym_id : '';
  const memberRef = typeof payload.member_ref === 'string' ? payload.member_ref.trim() : '';
  const eventType = typeof payload.event_type === 'string' ? payload.event_type : '';
  const eventAt = payload.event_at;
  const externalEventId = typeof payload.external_event_id === 'string' ? payload.external_event_id.trim() : '';
  const gymIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  if (!gymIdPattern.test(gymId) || !memberRef || memberRef.length > 120 || /[\u0000-\u001f\u007f]/.test(memberRef) ||
      !['entry', 'exit'].includes(eventType) || !externalEventId || externalEventId.length > 160 ||
      /[\u0000-\u001f\u007f]/.test(externalEventId) || !isValidIsoTimestamp(eventAt)) {
    return jsonError('Invalid gym_id, member_ref, event_type, event_at or external_event_id', 400);
  }

  const eventTime = Date.parse(eventAt);
  const now = Date.now();
  if (eventTime < now - MAX_PAST_AGE_MS || eventTime > now + MAX_FUTURE_SKEW_MS) {
    return jsonError('Event timestamp is outside the accepted time window', 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) return jsonError('Server configuration is incomplete', 500);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  const presentedHash = await sha256Hex(incomingSecret);
  const { data: integration, error: integrationError } = await admin
    .from('gym_access_integrations')
    .select('secret_hash')
    .eq('gym_id', gymId)
    .eq('enabled', true)
    .maybeSingle();

  if (integrationError) return jsonError('Could not verify gym integration', 500);
  if (!integration || !safeEqual(presentedHash, integration.secret_hash)) {
    return jsonError('Unauthorized', 401);
  }

  const { data: credential, error: credentialError } = await admin
    .from('gym_access_credentials')
    .select('user_id')
    .eq('gym_id', gymId)
    .eq('external_member_ref', memberRef)
    .eq('status', 'active')
    .maybeSingle();

  if (credentialError) return jsonError('Could not resolve member credential', 500);
  if (!credential) return jsonError('Access credential is not mapped to an active GYM SOCIAL member', 404);

  const { data, error } = await admin.rpc('record_access_event', {
    p_gym_id: gymId,
    p_user_id: credential.user_id,
    p_event_type: eventType,
    p_occurred_at: new Date(eventTime).toISOString(),
    p_external_event_id: externalEventId,
  });

  if (error) return jsonError('Access event could not be recorded', 400);
  return Response.json({ accepted: true, duplicate: data === null, event_id: data }, { status: 200, headers: corsHeaders });
});
