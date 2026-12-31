import {RoomServiceClient} from 'livekit-server-sdk';
import {clean,sessionRpc} from './_reserve-session.js';

// Deadlines and room names come only from the database. A notification's random
// capability identifies a registered lifetime; it cannot close an arbitrary room.
export async function closeReserveRoom(id:string|null,bookingId:string|null=null) {
  const claim=await sessionRpc('reserve_claim_room_close',{p_id:id,p_booking_id:bookingId});
  if(!claim.ok) throw new Error('No se pudo comprobar el cierre.');
  if(!claim.data) return {closed:false};
  const row=claim.data as {id:string;room:string;identities:string[]};
  const url=clean(process.env.LIVEKIT_URL), key=clean(process.env.LIVEKIT_API_KEY), secret=clean(process.env.LIVEKIT_API_SECRET);
  let ok=false;
  try {
    if(!url||!key||!secret) throw new Error('Video no configurado.');
    const client=new RoomServiceClient(url.replace(/^ws/,'http'),key,secret,{requestTimeout:8,failover:false});
    // Cloud revocation with an explicit cutoff also invalidates freshly
    // refreshed tokens and tokens belonging to people who already left.
    const cutoff=BigInt(Math.ceil(Date.now()/1000));
    for(let offset=0;offset<row.identities.length;offset+=10){
      await Promise.all(row.identities.slice(offset,offset+10).map(identity=>client.removeParticipant(row.room,identity,{revokeTokenTs:cutoff})));
    }
    try {await client.deleteRoom(row.room);}
    catch(error) {
      // A prior successful deletion followed by a lost acknowledgement is safe
      // to recover. Every other provider failure must remain retryable.
      if((error as {code?:string}).code!=='not_found'&&(error as {status?:number}).status!==404) throw error;
    }
    ok=true;
  } finally {
    const saved=await sessionRpc('reserve_complete_room_close',{p_id:row.id,p_ok:ok});
    if(!saved.ok) throw new Error('El cierre sigue pendiente de confirmación.');
  }
  return {closed:ok};
}
