// Vercel function: hands out LiveKit tokens after deciding who may enter
// (rules in src/lib/liveAccess.ts, the same ones the app shows):
// - A creator's Live ({ creatorProfileId }), from live_broadcasts:
//   · Subscriber Live: the creator publishes; only fans with an active subscription watch.
//     Off unless ENABLE_SUBSCRIBER_LIVE=true (src/config/features.ts).
//   · Open Live: anyone signed in watches. Off unless ENABLE_OPEN_LIVE=true (src/config/features.ts).
// - A Reserve booking ({ bookingId }), confirmed and on its day:
//   · Reserve Event seat: everyone with a seat meets in the event's room; the creator presents.
//   · Reserve 1:1: only the booking's fan and creator get in, and both publish.
// Gifts never grant access, and a subscription never grants a Reserve.
// Needs LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET in the Vercel project settings.
import { AccessToken } from 'livekit-server-sdk';
// Node runs this file as an ES module, so the relative import needs its .js extension.
import { decideBooking, decideBroadcast, type BookingRow, type Decision } from '../src/lib/liveAccess.js';
import {zonedDate} from '../src/lib/timeZones.js';
import {GET as sessionClock,POST as sessionAction} from './_reserve-session-handler.js';
import {POST as sessionWebhook} from './_reserve-session-webhook.js';
import {sessionRpc} from './_reserve-session.js';
import {logServerError} from './_mail.js';

// The two public aliases share this function's bundle to fit the current plan.
// Dispatch changes no authority: the handlers still require a user session or
// a verified LiveKit signature. Accept both rewritten and original URL shapes.
const reserveRoute=(request?:Request)=>{
  if(!request)return null;
  const url=new URL(request.url);
  if(url.pathname==='/api/reserve-session')return 'session';
  if(url.pathname==='/api/reserve-session-webhook')return 'webhook';
  return url.searchParams.get('reserveSession');
};

// Public values (same as .env.production); the anon key is meant to be public.
const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://odugxvqwuvewsvifwmwb.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_vuRosXd_owmQ4KeeExEAPQ_d32g6WEL';
const LIVE_MAX_HOURS = 4;
// Open Live stays off unless the project turns it back on (src/config/features.ts).
const openLiveEnabled = () => process.env.ENABLE_OPEN_LIVE === 'true';
// Subscriber Live is off too since 2026-10-16: live video is sold only through Reserve.
const subscriberLiveEnabled = () => process.env.ENABLE_SUBSCRIBER_LIVE === 'true';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const rest = async (path: string, token: string) => {
  const r = await fetch(`${SUPABASE_URL}${path}`, { headers: { apikey: SUPABASE_ANON_KEY, authorization: `Bearer ${token}` } });
  return r.ok ? r.json() : null;
};

// A value pasted with spaces, a newline or quotes around it breaks the signature.
const clean = (v: string | undefined) => v?.trim().replace(/^["']|["']$/g, '').trim() || undefined;
const livekitEnv = () => ({
  LIVEKIT_URL: clean(process.env.LIVEKIT_URL),
  LIVEKIT_API_KEY: clean(process.env.LIVEKIT_API_KEY),
  LIVEKIT_API_SECRET: clean(process.env.LIVEKIT_API_SECRET),
});

// Public health response: never disclose API key fragments, credential lengths,
// infrastructure hostnames or provider error details. A public GET must not make
// a privileged listRooms call; Reserve access is exclusively decided in POST.
export async function GET(request?:Request): Promise<Response> {
  const route=reserveRoute(request);
  if(route==='session')return sessionClock();
  if(route==='webhook')return json(405,{error:'El registro de asistencia requiere POST.'});
  if(route)return json(400,{error:'Operación no válida.'});
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = livekitEnv();
  return json(200, { configured: !!(LIVEKIT_URL && LIVEKIT_API_KEY && LIVEKIT_API_SECRET) });
}

export async function POST(request: Request): Promise<Response> {
  const route=reserveRoute(request);
  if(route==='session')return sessionAction(request);
  if(route==='webhook')return sessionWebhook(request);
  if(route)return json(400,{error:'Operación no válida.'});
  const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = livekitEnv();
  if (!LIVEKIT_URL || !LIVEKIT_API_KEY || !LIVEKIT_API_SECRET) {
    return json(503, { error: 'El video del Live aún no está configurado.' });
  }

  const token = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json(401, { error: 'Inicia sesión para ver el Live.' });
  const body = (await request.json().catch(() => ({}))) as { creatorProfileId?: unknown; bookingId?: unknown };
  const bookingId = typeof body.bookingId === 'string' ? body.bookingId.slice(0, 64) : '';
  const creatorProfileId = typeof body.creatorProfileId === 'string' ? body.creatorProfileId.slice(0, 64) : '';
  if (!creatorProfileId && !bookingId) return json(400, { error: 'Falta el creador.' });

  // Who is asking (the Supabase session token is checked by Supabase itself).
  const authUser = await rest('/auth/v1/user', token);
  if (!authUser?.id) return json(401, { error: 'Tu sesión caducó. Vuelve a iniciar sesión.' });
  const [profile] = ((await rest(`/rest/v1/profiles?id=eq.${authUser.id}&select=name,creator_profile_id`, token)) ?? []) as Array<{
    name?: string;
    creator_profile_id?: string | null;
  }>;
  let reserveStartAt:string|undefined;
  let reserveTtl:number|undefined;
  const sign = async (room: string, canPublish: boolean, ttl: string) => {
    const at = new AccessToken(LIVEKIT_API_KEY, LIVEKIT_API_SECRET, { identity: authUser.id, name: profile?.name || 'Fan', ttl:reserveTtl??ttl,
      ...(reserveStartAt?{metadata:JSON.stringify({reserveStartAt})}:{}) });
    at.addGrant({ room, roomJoin: true, canPublish, canPublishData: true, canSubscribe: true,canUpdateOwnMetadata:false });
    return at.toJwt();
  };
  const answer = async (d: Decision, extra: Record<string, unknown> = {}) =>
    d.ok
      ? json(200, { url: LIVEKIT_URL, token: await sign(d.room, d.canPublish, '4h'), host: d.host, mode: d.mode, ...extra })
      : json(d.status, { error: d.error });

  if (bookingId) {
    // Row security only shows a booking to its fan and its creator.
    const [b] = ((await rest(
      `/rest/v1/vip_bookings?id=eq.${encodeURIComponent(bookingId)}&select=id,experience_id,status,date,time,time_zone,duration_minutes,fan_id,creator_profile_id,details`,
      token
    )) ?? []) as BookingRow[];
    const decision=decideBooking({ booking: b ?? null, userId: authUser.id, myCreatorProfileId: profile?.creator_profile_id });
    if(decision.ok&&b){
      const start=zonedDate(b.date,b.time,b.time_zone||'UTC').getTime();
      // Register before issuing access: a room without an independent end job
      // must never be opened. The database also rejects a finished lifetime.
      let lifetime;
      try{lifetime=await sessionRpc('reserve_register_room',{p_booking_id:b.id,p_user_id:authUser.id});}
      catch{
        console.warn('reserve_access_unavailable',{bookingId:b.id,stage:'room_registration'});
        await logServerError(process.env.SUPABASE_SERVICE_ROLE_KEY,'api','Reserve: no se pudo preparar el acceso',JSON.stringify({bookingId:b.id,stage:'room_registration'}),'/api/live-token');
        return json(503,{error:'No pudimos preparar el cierre automático. Inténtalo de nuevo.'});
      }
      if(!lifetime.ok&&lifetime.status>=500){
        await logServerError(process.env.SUPABASE_SERVICE_ROLE_KEY,'api','Reserve: el servicio de acceso devolvió un error',JSON.stringify({bookingId:b.id,stage:'room_registration',status:lifetime.status}),'/api/live-token');
        return json(503,{error:'No pudimos preparar tu acceso. Inténtalo de nuevo o solicita revisión.'});
      }
      if(!lifetime.ok)return json(409,{error:'Esta sesión terminó o no se pudo preparar. Actualiza tus reservas.'});
      reserveStartAt=new Date(start).toISOString();
      reserveTtl=Math.max(1,Math.min(600,Math.ceil((Date.parse(lifetime.data.closes_at)-Date.now())/1000)));
    }
    return answer(decision);
  }

  const since = new Date(Date.now() - LIVE_MAX_HOURS * 3600_000).toISOString();
  // select=* so the request still works before the `mode` column exists (rows without it are open Lives).
  const [live] = ((await rest(
    `/rest/v1/live_broadcasts?creator_profile_id=eq.${encodeURIComponent(creatorProfileId)}&ended_at=is.null&started_at=gt.${encodeURIComponent(since)}&select=*`,
    token
  )) ?? []) as Array<{ id: string; title: string; mode?: string | null }>;
  const isOwner = !!live && profile?.creator_profile_id === creatorProfileId;
  // Row security only shows the fan their own subscriptions.
  const [subscription] = live && !isOwner
    ? (((await rest(
        `/rest/v1/subscriptions?fan_id=eq.${authUser.id}&creator_id=eq.${encodeURIComponent(creatorProfileId)}&select=cancel_at`,
        token
      )) ?? []) as Array<{ cancel_at: string | null }>)
    : [];
  return answer(decideBroadcast({ live: live ?? null, isOwner, subscription: subscription ?? null, openLiveEnabled: openLiveEnabled(), subscriberLiveEnabled: subscriberLiveEnabled() }), {
    title: live?.title,
  });
}
