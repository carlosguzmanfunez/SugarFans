// Actual PostgreSQL + production PayPal handler; all provider HTTP is synthetic.
// Never contacts a remote database or provider. Native Sandbox is a separate QA run.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {createDbTest} from './db-harness.mjs';

const DB='fr_reserve_refund_api_test';
const {setup,user,psql,as,check,finish}=createDbTest(DB);
const URL='https://refunds-qa.example.invalid', PP='https://api-m.sandbox.paypal.com';
Object.assign(process.env,{SUPABASE_URL:URL,SUPABASE_ANON_KEY:'public-test-key',
 SUPABASE_SERVICE_ROLE_KEY:'sb_secret_synthetic_test',PAYPAL_CLIENT_ID:'QA-REFUND-CLIENT',
 PAYPAL_CLIENT_SECRET:'synthetic-test-only',PAYPAL_ENV:'sandbox',RESERVE_REFUNDS_ENABLED:'true',
 PAYPAL_WEBHOOK_ID:'QA-REFUND-WEBHOOK'});
delete process.env.RESEND_API_KEY;
const temp=mkdtempSync(join(tmpdir(),'reserve-refund-api-'));
await build({entryPoints:['api/paypal.ts'],outfile:join(temp,'paypal.mjs'),bundle:true,platform:'node',format:'esm',logLevel:'silent'});
const api=await import(pathToFileURL(join(temp,'paypal.mjs')).href);
const nullSink=process.platform==='win32'?'NUL':'/dev/null';
const lit=v=>v==null?'null':typeof v==='boolean'?String(v):typeof v==='number'?String(v):
 "'"+String(typeof v==='object'?JSON.stringify(v):v).replaceAll("'","''")+"'"+(typeof v==='object'?'::jsonb':'');
const response=(status,body)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const money=value=>({value:Number(value).toFixed(2),currency_code:'USD'});
const captures=new Map(), refunds=new Map(), tokens=new Map(), providerCalls=[];
let seq=0, admin, oauthFail=false, loseSend=false, loseReceipt=false, pendingSend=false, holdQuery=false, nextReturnedFee=0;
const rpc=(name,args,service,uid)=>{
 const sql='select public.'+name+'('+Object.entries(args).map(([k,v])=>k+'=>'+lit(v)).join(',')+')';
 const prefix=service?'set role service_role;':"set role authenticated;set request.jwt.claim.sub="+lit(uid)+';';
 return JSON.parse(psql(DB,prefix+sql)||'null');
};
globalThis.fetch=async(input,init={})=>{
 const u=new globalThis.URL(String(input)), body=typeof init.body==='string'&&init.body.startsWith('{')?JSON.parse(init.body):null;
 const headers=new Headers(init.headers), method=init.method??'GET';
 if(u.origin===URL){
  const token=(headers.get('authorization')??'').replace('Bearer ','');
  if(u.pathname==='/auth/v1/user')return tokens.has(token)?response(200,{id:tokens.get(token)}):response(401,{message:'Invalid test session'});
  const name=u.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/)?.[1];
  assert.ok(name,'Unexpected database path '+u.pathname);
  if(loseReceipt&&['reserve_refund_sent','reserve_refund_fee_sent'].includes(name)){loseReceipt=false;return response(503,{message:'Synthetic lost receipt'});}
  try{return response(200,rpc(name,body??{},headers.get('apikey')==='sb_secret_synthetic_test',tokens.get(token)));}
  catch(e){return response(400,{code:'P0001',message:e.message});}
 }
 assert.equal(u.origin,PP,'Network escape');
 providerCalls.push({path:u.pathname,method,key:headers.get('paypal-request-id')});
 if(u.pathname==='/v1/oauth2/token'){
  if(oauthFail){oauthFail=false;return response(503,{error:'synthetic failure'});}
  return response(200,{access_token:'synthetic-oauth-token'});
 }
 if(u.pathname==='/v1/notifications/verify-webhook-signature')return response(200,{verification_status:'SUCCESS'});
 const sending=u.pathname.match(/^\/v2\/payments\/captures\/([A-Za-z0-9-]+)\/refund$/);
 if(method==='POST'&&sending){
  const c=captures.get(sending[1]);assert.ok(c);assert.equal(body.amount.currency_code,'USD');
  assert.equal(Number(body.amount.value),c.expected);assert.match(body.note_to_payer,/reserva/);
  assert.ok(headers.get('paypal-request-id'));
  const id='REF-QA-'+(++seq), proof={id,status:pendingSend?'PENDING':'COMPLETED',amount:money(c.expected),
   ...(body.custom_id?{custom_id:body.custom_id}:{}),seller_payable_breakdown:{paypal_fee:money(nextReturnedFee)},links:[{rel:'up',href:PP+'/v2/payments/captures/'+c.id}]};
  nextReturnedFee=0;
  refunds.set(id,proof);c.refund=id;c.total+=proof.status==='COMPLETED'?c.expected:0;
  if(loseSend){loseSend=false;throw Error('Synthetic connection lost after PayPal accepted refund');}
  return response(201,proof);
 }
 const rf=u.pathname.match(/^\/v2\/payments\/refunds\/([A-Za-z0-9-]+)$/);
 if(method==='GET'&&rf){if(holdQuery){holdQuery=false;return response(503,{message:'Synthetic delayed query'});}return response(200,refunds.get(rf[1]));}
 const cap=u.pathname.match(/^\/v2\/payments\/captures\/([A-Za-z0-9-]+)$/);
 if(method==='GET'&&cap){const c=captures.get(cap[1]);assert.ok(c);return response(200,{id:c.id,status:c.total>=100?'REFUNDED':c.total>0?'PARTIALLY_REFUNDED':'COMPLETED',amount:money(100),seller_receivable_breakdown:{paypal_fee:money(5.7)}});}
 throw Error('Unexpected provider path '+u.pathname);
};
const send=async(id,actor=admin)=>{
 const r=await api.POST(new Request('http://localhost/api/paypal',{method:'POST',headers:{authorization:'Bearer '+actor,'content-type':'application/json'},body:JSON.stringify({action:'reserve-refund',requestId:id})}));
 return {status:r.status,body:await r.json()};
};
const sendPart=async(id,actor=admin)=>{
 const r=await api.POST(new Request('http://localhost/api/paypal',{method:'POST',headers:{authorization:'Bearer '+actor,'content-type':'application/json'},
  body:JSON.stringify({action:'reserve-refund-fee',partId:id,amount:9999})}));
 return {status:r.status,body:await r.json()};
};
const preview=f=>JSON.parse(as(admin,'select reserve_refund_fee_preview('+lit(f.id)+')'));
const approve=f=>{const v=preview(f),key=randomUUID();return JSON.parse(as(admin,'select reserve_refund_fee_approve('+lit(f.id)+','+lit(v.hash)+','+lit(key)+",'Devolver al fan la comisión reintegrada en el mismo caso de cancelación')"));};
const liability=f=>Number(psql(DB,'select pending_amount from finance_private.reserve_refund_settlements where request_id='+lit(f.id)));
const notify=async(refund)=>{
 const r=await api.POST(new Request('http://localhost/api/paypal?webhook',{method:'POST',headers:{'content-type':'application/json','paypal-transmission-id':'TEST','paypal-transmission-time':new Date().toISOString(),'paypal-cert-url':'https://api.sandbox.paypal.com/test','paypal-auth-algo':'SHA256withRSA','paypal-transmission-sig':'synthetic'},
 body:JSON.stringify({id:'EVENT-'+refund,event_type:'PAYMENT.CAPTURE.REFUNDED',resource:{id:refund}})}));
 assert.equal(r.status,200,await r.text());
};
const posts=()=>providerCalls.filter(c=>c.method==='POST'&&c.path.endsWith('/refund')).length;
const state=id=>psql(DB,'select state from reserve_refund_requests where id='+lit(id));
const adjustment=c=>Number(psql(DB,'select coalesce(sum(amount),0) from finance_adjustments where creator_profile_id='+lit(c)));
const fixture=(kind='creator',approved=true)=>{
 const n=++seq,creator=user('qa-refund-creator-'+n+'@example.invalid','creator'),fan=user('qa-refund-fan-'+n+'@example.invalid','fan');
 tokens.set(creator,creator);tokens.set(fan,fan);
 const cp=psql(DB,'select creator_profile_id from profiles where id='+lit(creator));
 const booking=psql(DB,"insert into vip_bookings(experience_id,creator_profile_id,title,creator_name,price,fan_id,fan_name,fan_email,date,time,status,details,time_zone) values('custom',"+lit(cp)+",'Devolución QA','QA',100,"+lit(fan)+",'QA','qa@example.invalid',current_date+60,'12:00','accepted','{\"kind\":\"experience\"}','America/Tegucigalpa') returning id");
 const method=psql(DB,"insert into payment_methods(user_id,kind,label) values("+lit(fan)+",'paypal','PayPal QA') returning id");
 const order='ORDER-QA-'+n,ref='CAP-QA-'+n;
 psql(DB,"insert into paypal_orders(id,user_id,kind,params,amount) values("+lit(order)+','+lit(fan)+",'booking',jsonb_build_object('bookingId',"+lit(booking)+"),100)");
 const receipt=psql(DB,"insert into finance_private.collection_receipts(environment,sender,kind,reference,gross,fee,order_id,payment_kind,payer_id,creator_profile_id,proof) values('sandbox','QA-REFUND-CLIENT','capture',"+lit(ref)+",100,5.70,"+lit(order)+",'booking',"+lit(fan)+','+lit(cp)+",'{}') returning id");
 psql(DB,"select set_config('request.jwt.claim.sub',"+lit(fan)+",false) \\g "+nullSink+"\nselect set_config('fansreserve.collection_receipt',"+lit(receipt)+",false) \\g "+nullSink+"\nselect set_config('fansreserve.paypal_ref',"+lit(ref)+",false) \\g "+nullSink+"\nselect vip_pay_booking("+lit(booking)+','+lit(method)+')');
 const actor=kind==='creator'?creator:fan;
 const cancelled=JSON.parse(as(actor,"select reserve_cancel_v2("+lit(booking)+",'original','voluntary')"));
 const id=cancelled.requestId;
 assert.ok(id);
 if(kind!=='creator'&&approved)as(admin,"select reserve_refund_decide("+lit(id)+",'approve','Cancelación revisada en prueba aislada')");
 const amount=Number(psql(DB,'select amount from reserve_refund_requests where id='+lit(id)));
 captures.set(ref,{id:ref,expected:amount,total:0});
 return {id,booking,cp,creator,fan,ref,amount,tx:psql(DB,"select id from transactions where key="+lit('vip:'+booking))};
};
finish(async()=>{
 setup();admin=user('qa-refund-admin@example.invalid','fan');tokens.set(admin,admin);psql(DB,"update profiles set role='admin' where id="+lit(admin));
 await check('Disabled Sandbox and LIVE never contact PayPal or claim a refund',async()=>{
  const f=fixture();for(const [mode,flag]of[['sandbox','false'],['live','true']]){
   process.env.PAYPAL_ENV=mode;process.env.RESERVE_REFUNDS_ENABLED=flag;const count=providerCalls.length;
   assert.equal((await send(f.id)).status,403);assert.equal(providerCalls.length,count);
   assert.equal(Number(psql(DB,'select count(*) from reserve_refund_attempts where request_id='+lit(f.id))),0);
  }process.env.PAYPAL_ENV='sandbox';process.env.RESERVE_REFUNDS_ENABLED='true';
 });
 await check('Invalid identifiers, strangers and unapproved requests stop before PayPal',async()=>{
  const pending=fixture('fan',false),count=providerCalls.length;
  assert.equal((await send('-'.repeat(36))).status,400);
  assert.equal((await send(pending.id,pending.fan)).status,403);
  assert.equal((await send(pending.id)).status,403);assert.equal(providerCalls.length,count);
 });
 await check('Creator cancellation returns 100 and recovers the verified fee once',async()=>{
  const f=fixture(),before=posts();const r=await send(f.id);assert.equal(r.status,200,JSON.stringify(r));
  assert.equal(state(f.id),'completed');assert.equal(posts(),before+1);assert.equal(adjustment(f.cp),-5.7);
  const count=providerCalls.length;assert.equal((await send(f.id)).status,200);assert.equal(providerCalls.length,count);assert.equal(adjustment(f.cp),-5.7);
 });
 await check('Early voluntary cancellation returns 84.30 and keeps only its documented service fee',async()=>{
  const f=fixture('fan');assert.equal(f.amount,84.3);assert.equal((await send(f.id)).status,200);
  assert.equal(state(f.id),'completed');assert.equal(adjustment(f.cp),0);
  assert.equal(Number(psql(DB,'select service_fee from reserve_refund_requests where id='+lit(f.id))),10);
  assert.equal(Number(psql(DB,'select round(amount*creator_share-creator_refund_loss,2) from transactions where id='+lit(f.tx))),0);
  assert.equal(Number(psql(DB,'select count(*) from finance_payout_holds where user_id='+lit(f.creator))),0);
 });
 await check('OAuth outage leaves the outgoing attempt free for a safe retry',async()=>{
  const f=fixture(),before=posts();oauthFail=true;assert.equal((await send(f.id)).status,502);
  assert.equal(Number(psql(DB,'select count(*) from reserve_refund_attempts where request_id='+lit(f.id))),0);
  assert.equal((await send(f.id)).status,200);assert.equal(posts(),before+1);
 });
 await check('Two simultaneous submissions produce one provider refund',async()=>{
  const f=fixture(),before=posts();const r=await Promise.all([send(f.id),send(f.id)]);
  assert.ok(r.every(x=>[200,409].includes(x.status)),JSON.stringify(r));assert.equal(posts(),before+1);assert.equal(state(f.id),'completed');assert.equal(adjustment(f.cp),-5.7);
 });
 await check('Lost provider response blocks resend until the signed notice reconciles it',async()=>{
  const f=fixture(),before=posts();loseSend=true;assert.equal((await send(f.id)).status,502);
  assert.equal((await send(f.id)).status,409);assert.equal(posts(),before+1);
  await notify(captures.get(f.ref).refund);await notify(captures.get(f.ref).refund);
  assert.equal(state(f.id),'completed');assert.equal((await send(f.id)).status,200);
  assert.equal(posts(),before+1);assert.equal(adjustment(f.cp),-5.7);
 });
 await check('Lost database acknowledgement is recovered from the provider notice without resend',async()=>{
  const f=fixture(),before=posts();loseReceipt=true;assert.equal((await send(f.id)).status,409);
  assert.equal((await send(f.id)).status,409);await notify(captures.get(f.ref).refund);
  assert.equal(state(f.id),'completed');assert.equal(posts(),before+1);assert.equal(adjustment(f.cp),-5.7);
 });
 await check('Delayed canonical lookup resumes with the saved refund reference',async()=>{
  const f=fixture(),before=posts();holdQuery=true;assert.equal((await send(f.id)).status,503);
  assert.equal(state(f.id),'approved');assert.equal((await send(f.id)).status,200);
  assert.equal(posts(),before+1);assert.equal(adjustment(f.cp),-5.7);
 });
 await check('Pending provider refund stays pending and completes by consulting its original reference',async()=>{
  const f=fixture(),before=posts();pendingSend=true;const first=await send(f.id);assert.equal(first.status,503,JSON.stringify(first));
  assert.equal(state(f.id),'approved');assert.equal(adjustment(f.cp),0);
  pendingSend=false;const c=captures.get(f.ref);refunds.get(c.refund).status='COMPLETED';c.total=c.expected;
  assert.equal((await send(f.id)).status,200);assert.equal(state(f.id),'completed');
  assert.equal(posts(),before+1);assert.equal(adjustment(f.cp),-5.7);
 });
 await check('All completed refunds preserve balanced books',()=>{
  const imbalance=Number(as(admin,"select coalesce(sum(x.debit-x.credit),0) from jsonb_to_recordset(public.finance_overview()->'trial_balance') as x(debit numeric,credit numeric)"));
  assert.equal(imbalance,0);
 });
 await check('Sandbox fee returned on a full creator cancellation is not charged to the creator',async()=>{
  const f=fixture(),before=posts();nextReturnedFee=5.7;
  assert.equal((await send(f.id)).status,200);assert.equal(state(f.id),'completed');
  assert.equal(adjustment(f.cp),0);assert.equal(posts(),before+1);
  assert.equal(Number(psql(DB,'select refunded_gateway_fee from transactions where id='+lit(f.tx))),5.7);
 });
 await check('A returned fee on partial cancellation keeps the difference under review, without another refund',async()=>{
  const f=fixture('fan'),before=posts();nextReturnedFee=1.2;
  assert.equal((await send(f.id)).status,200);assert.equal(state(f.id),'completed');
  assert.equal(Number(psql(DB,'select refunded_amount from transactions where id='+lit(f.tx))),84.3);
  assert.equal(Number(psql(DB,'select refunded_gateway_fee from transactions where id='+lit(f.tx))),1.2);
  assert.equal(Number(psql(DB,"select count(*) from finance_incidents where code='DISPUTE_CASE' and state='open' and reference="+lit(f.tx))),1);
  assert.ok(Number(psql(DB,'select count(*) from finance_payout_holds h where h.user_id='+lit(f.creator)+' and not exists(select 1 from finance_hold_releases r where r.hold_id=h.id)'))>0);
  assert.equal((await send(f.id)).status,200);assert.equal(posts(),before+1);
  assert.equal(adjustment(f.cp),0,'The review must not invent a creator debit');
  assert.equal(Number(as(admin,"select coalesce(sum(x.debit-x.credit),0) from jsonb_to_recordset(public.finance_overview()->'trial_balance') as x(debit numeric,credit numeric)")),0);
 });
 let feeCase,firstPart;
 await check('The fan fee balance is derived from verified receipts and requires a current administrative approval',async()=>{
  feeCase=fixture('fan');nextReturnedFee=1.2;assert.equal((await send(feeCase.id)).status,200);
  const v=preview(feeCase);assert.equal(v.pending,1.2);assert.equal(v.refunded,84.3);assert.equal(v.feeRetained,4.5);
  assert.throws(()=>as(feeCase.fan,'select reserve_refund_fee_preview('+lit(feeCase.id)+')'),/administrador|administrativa|permiso|propietario/i);
  assert.throws(()=>as(admin,'select reserve_refund_fee_approve('+lit(feeCase.id)+",'stale',"+lit(randomUUID())+",'Devolver al fan la comisión comprobada')"),/cambió/);
  firstPart=approve(feeCase);assert.equal(firstPart.amount,1.2);assert.equal(liability(feeCase),1.2);
  assert.equal(Number(psql(DB,'select round(amount*creator_share-creator_refund_loss,2) from transactions where id='+lit(feeCase.tx))),0);
  assert.equal(Number(psql(DB,'select amount from reserve_refund_requests where id='+lit(feeCase.id))),84.3);
  assert.throws(()=>approve(feeCase),/pendiente/);
  assert.throws(()=>as(admin,'select reserve_refund_fee_approve('+lit(feeCase.id)+','+lit(v.hash)+','+lit(firstPart.partId)+",'Una explicación diferente no puede reutilizar la aprobación')"),/reutilizada/);
 });
 await check('Unpaid fan balances prevent closing their review or releasing creator holds',()=>{
  const incident=psql(DB,"select id from finance_incidents where code='DISPUTE_CASE' and reference="+lit(feeCase.tx)+" and state='open'");
  const plan=JSON.parse(as(admin,'select finance_case_preview('+lit(incident)+')'));
  assert.ok(!plan.actions.includes('close_review'));
  assert.match(psql(DB,'select finance_private.hold_blockers('+lit(feeCase.creator)+',null)::text'),/REFUND_FEE_PENDING/);
  assert.throws(()=>as(admin,'select reserve_refund_fee_finish('+lit(feeCase.id)+','+lit(preview(feeCase).hash)+','+lit(randomUUID())+",'No se debe cerrar mientras quede saldo pendiente')"),/saldo|comprobar/);
 });
 await check('Fee complements stay disabled in LIVE and unauthorized fans never contact PayPal',async()=>{
  const before=providerCalls.length;process.env.PAYPAL_ENV='live';assert.equal((await sendPart(firstPart.partId)).status,403);
  process.env.PAYPAL_ENV='sandbox';assert.equal((await sendPart(firstPart.partId,feeCase.fan)).status,403);assert.equal(providerCalls.length,before);
 });
 await check('A complement belongs to the same capture and returns only its approved amount, even if the browser changes it',async()=>{
  const before=posts();captures.get(feeCase.ref).expected=1.2;nextReturnedFee=.06;
  assert.equal((await sendPart(firstPart.partId)).status,200);assert.equal(posts(),before+1);
  assert.equal(liability(feeCase),.06);assert.equal(preview(feeCase).refunded,85.5);
  assert.equal(Number(psql(DB,"select count(*) from transactions where key="+lit('vip:'+feeCase.booking))),1);
  assert.equal((await sendPart(firstPart.partId)).status,200);assert.equal(posts(),before+1);
 });
 await check('A second verified fee credit is returned and the one case ends with no fan balance or creator gain',async()=>{
  const part=approve(feeCase),before=posts();assert.equal(part.amount,.06);captures.get(feeCase.ref).expected=.06;
  assert.equal((await sendPart(part.partId)).status,200);assert.equal(posts(),before+1);assert.equal(liability(feeCase),0);
  const v=preview(feeCase);assert.equal(v.pending,0);assert.equal(v.refunded,85.56);assert.equal(v.feeRetained,4.44);assert.equal(v.serviceFee,10);
  assert.ok(v.parts.every(p=>p.completed));assert.throws(()=>approve(feeCase),/No hay saldo/);
  assert.equal(Number(psql(DB,'select round(amount*creator_share-creator_refund_loss,2) from transactions where id='+lit(feeCase.tx))),0);
  const original=JSON.parse(as(feeCase.fan,'select reserve_refund_list()')).find(r=>r.id===feeCase.id);
  assert.equal(original.refundedTotal,85.56);assert.equal(original.feeBalancePending,0);assert.equal(original.feeParts.length,2);
 });
 await check('OAuth failure does not consume the approved complement and concurrent submissions send once',async()=>{
  const f=fixture('fan');nextReturnedFee=1.2;assert.equal((await send(f.id)).status,200);const part=approve(f);captures.get(f.ref).expected=1.2;
  oauthFail=true;const before=posts();assert.equal((await sendPart(part.partId)).status,502);
  assert.equal(psql(DB,'select started_at is null from finance_private.reserve_refund_parts where id='+lit(part.partId)),'t');
  const res=await Promise.all([sendPart(part.partId),sendPart(part.partId)]);assert.ok(res.every(r=>[200,409].includes(r.status)),JSON.stringify(res));assert.equal(posts(),before+1);
 });
 await check('A lost complement response waits for canonical evidence and a duplicate notification does not pay twice',async()=>{
  const f=fixture('fan');nextReturnedFee=1.2;assert.equal((await send(f.id)).status,200);const part=approve(f);captures.get(f.ref).expected=1.2;
  const before=posts();loseSend=true;assert.equal((await sendPart(part.partId)).status,502);assert.equal((await sendPart(part.partId)).status,409);
  const refund=captures.get(f.ref).refund;await notify(refund);await notify(refund);
  assert.equal((await sendPart(part.partId)).status,200);assert.equal(posts(),before+1);assert.equal(liability(f),0);
 });
 await check('Losing the saved complement reference is recovered from its provider reference within the original capture',async()=>{
  const f=fixture('fan');nextReturnedFee=1.2;assert.equal((await send(f.id)).status,200);const part=approve(f);captures.get(f.ref).expected=1.2;
  const before=posts();loseReceipt=true;assert.equal((await sendPart(part.partId)).status,409);
  await notify(captures.get(f.ref).refund);assert.equal(liability(f),0);assert.equal((await sendPart(part.partId)).status,200);assert.equal(posts(),before+1);
 });
 await check('Completed receipts and journals cannot be overwritten; fan liability movements remain balanced',()=>{
  assert.throws(()=>psql(DB,"update finance_private.refund_receipts set amount=amount+1 where payment_ref="+lit(feeCase.ref)),/inmutable|modificar|conserv|append|hist/i);
  assert.throws(()=>psql(DB,"update finance_journal set amount=amount+1 where reference="+lit(feeCase.tx)),/inmutable|modificar|conserv|append|hist/i);
  const outstanding=Number(psql(DB,"select coalesce(sum(case when credit_account='fan_refund_payable' then amount else -amount end),0) from finance_journal where reference="+lit(feeCase.tx)+" and (credit_account='fan_refund_payable' or debit_account='fan_refund_payable')"));
  assert.equal(outstanding,0);
  assert.equal(Number(as(admin,"select coalesce(sum(x.debit-x.credit),0) from jsonb_to_recordset(public.finance_overview()->'trial_balance') as x(debit numeric,credit numeric)")),0);
 });
 await check('Settlement closure preserves zero creator gain and releases only the related hold',()=>{
  const incident=psql(DB,"select id from finance_incidents where code='DISPUTE_CASE' and reference="+lit(feeCase.tx));
  const p=JSON.parse(as(admin,'select finance_case_preview('+lit(incident)+')'));
  assert.throws(()=>as(admin,'select finance_case_act('+lit(incident)+','+lit(randomUUID())+','+lit(p.hash)+",'coverage','fan','human_input','Comprobantes de cancelación','Una cancelación del fan no debe restituir ganancias por un servicio no realizado',null,null)"),/no genera ganancias/);
  psql(DB,'select finance_private.place_hold('+lit(feeCase.creator)+",'manual','unrelated-test-hold','Otro caso que no debe liberarse')");
  const args=lit(feeCase.id)+','+lit(preview(feeCase).hash)+','+lit(randomUUID())+",'Comprobantes completos y saldo del fan devuelto dentro de la misma reserva'";
  const closed=JSON.parse(as(admin,'select reserve_refund_fee_finish('+args+')'));assert.equal(closed.completed,true);assert.equal(closed.holdsReleased,false);assert.equal(closed.holdCases.length,1);
  const holdPlan=JSON.parse(as(admin,'select finance_case_preview('+lit(closed.holdCases[0])+')'));
  assert.ok(holdPlan.actions.includes('release_hold'));
  as(admin,'select finance_case_act('+lit(closed.holdCases[0])+','+lit(randomUUID())+','+lit(holdPlan.hash)+",'release_hold','provider','provider_processing','Comprobantes revisados de la misma reserva','El fan recibió el saldo y el creador no conserva ganancias por este servicio cancelado',null,null)");
  assert.equal(JSON.parse(as(admin,'select reserve_refund_fee_finish('+args+')')).completed,true);
  assert.equal(preview(feeCase).closed,true);
  assert.equal(psql(DB,"select state from finance_incidents where id="+lit(incident)),'resolved');
  assert.equal(Number(psql(DB,'select count(*) from finance_payout_holds h where h.user_id='+lit(feeCase.creator)+' and not exists(select 1 from finance_hold_releases r where r.hold_id=h.id)')),1);
  assert.equal(Number(psql(DB,'select round(amount*creator_share-creator_refund_loss,2) from transactions where id='+lit(feeCase.tx))),0);
 });
 const out=process.env.REFUND_QA_OUTPUT;
 if(out){mkdirSync(out,{recursive:true});writeFileSync(join(out,'api-sql-provider-trace.json'),JSON.stringify({provider:'synthetic',database:'disposable local PostgreSQL',providerCalls,productionCalls:0,refundPosts:posts()},null,2));}
});

