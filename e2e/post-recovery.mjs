// Production adapters, synthetic HTTP only. No credentials or remote requests.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
const temp=mkdtempSync(join(tmpdir(),'fr-post-recovery-')),origin='https://post-recovery.example.invalid',rows=new Map(),objects=new Map();
const memory=new Map();globalThis.localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};globalThis.sessionStorage={getItem:()=>null,setItem:()=>{},removeItem:()=>{}};
let losePost=false,loseUpload=false,blockReads=false,checks=0;
const json=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
globalThis.fetch=async(input,init={})=>{
 const u=new URL(input instanceof Request?input.url:String(input)),method=(init.method??'GET').toUpperCase();assert.equal(u.origin,origin);
 if(u.pathname==='/rest/v1/creator_posts'){
  if(method==='POST'){const row=JSON.parse(init.body);if(rows.has(row.id))return json(409,{code:'23505',message:'duplicate'});rows.set(row.id,{...row,creator_profile_id:row.creator_profile_id??row.creator_id});if(losePost){losePost=false;throw TypeError('lost response')}return json(201,{});}
  if(blockReads)throw TypeError('offline');const row=rows.get(u.searchParams.get('id')?.replace('eq.',''));return row&&row.creator_id===u.searchParams.get('creator_id')?.replace('eq.','')?json(200,row):json(200,null);
 }
 const base='/storage/v1/object/';
 if(u.pathname.startsWith(base)){
  const path=u.pathname.slice(base.length);
  if(method==='POST'){if(objects.has(path))return json(400,{statusCode:'409',message:'exists'});const blob=init.body instanceof FormData?init.body.get(''):init.body;objects.set(path,blob);if(loseUpload){loseUpload=false;throw TypeError('lost upload response')}return json(200,{Key:path});}
  if(method==='GET'){const blob=objects.get(path);return blob?new Response(blob,{headers:{'Content-Type':blob.type}}):json(404,{message:'missing'});}
 }
 if(u.pathname==='/rest/v1/rpc/submit_media')return json(200,'approved');
 throw Error('Unexpected synthetic request '+method+' '+u.pathname);
};
await build({stdin:{contents:"export {createSupabaseBackend} from './src/lib/backend/supabase';export * from './src/lib/postDraft';",resolveDir:process.cwd()},outfile:join(temp,'test.mjs'),bundle:true,platform:'node',format:'esm',logLevel:'silent',define:{'import.meta.env':'{}'}});
const core=await import(pathToFileURL(join(temp,'test.mjs'))),api=core.createSupabaseBackend(origin,'sb_publishable_synthetic_test'),actor={id:crypto.randomUUID()};
const check=async(name,work)=>{await work();checks++;console.log('OK '+name);};
await check('Lost publication response recovers the same post',async()=>{const id=crypto.randomUUID();losePost=true;assert.equal((await api.addPost(actor,'hello',true,undefined,undefined,id)).ok,true);assert.equal(rows.size,1);});
await check('A later retry after a complete outage creates no duplicate',async()=>{const id=crypto.randomUUID();losePost=true;blockReads=true;assert.equal((await api.addPost(actor,'later',true,undefined,undefined,id)).ok,false);blockReads=false;assert.equal((await api.addPost(actor,'later',true,undefined,undefined,id)).ok,true);assert.equal([...rows.values()].filter(r=>r.id===id).length,1);});
await check('Concurrent retries and altered payloads never overwrite a post',async()=>{const id=crypto.randomUUID();const result=await Promise.all([api.addPost(actor,'same',true,undefined,undefined,id),api.addPost(actor,'same',true,undefined,undefined,id)]);assert.ok(result.every(r=>r.ok));assert.equal((await api.addPost(actor,'changed',false,undefined,undefined,id)).ok,false);assert.equal(rows.get(id).content,'same');assert.equal((await api.addPost({id:crypto.randomUUID()},'same',true,undefined,undefined,id)).ok,false);});
await check('A lost upload reuses exact bytes without replacing a different file',async()=>{const file=new File([new Uint8Array([1,2,3])],'photo.png',{type:'image/png'}),id=crypto.randomUUID();loseUpload=true;const first=await api.social.uploadMedia(actor,file,'post',id);assert.equal(first.ok,true);const second=await api.social.uploadMedia(actor,file,'post',id);assert.equal(second.media.path,first.media.path);assert.equal(objects.size,1);assert.equal((await api.social.uploadMedia(actor,new File([new Uint8Array([4,5,6])],'other.png',{type:'image/png'}),'post',id)).ok,false);});
await check('Draft scopes separate accounts and managed profiles',()=>{const a=core.postDraftScope('a'),draft={...core.freshPostDraft(),text:'private',locked:true};core.writePostDraft(a,draft);assert.equal(core.readPostDraft(core.postDraftScope('b')),null);assert.equal(core.readPostDraft(core.postDraftScope('a','m-profile')),null);assert.equal(core.readPostDraft(a).text,'private');});
await check('An old tab cannot discard a newer draft',async()=>{const key=core.postDraftScope('c'),old=core.freshPostDraft(),next=core.freshPostDraft();core.writePostDraft(key,next);await core.clearPostDraft(key,old);assert.equal(core.readPostDraft(key).id,next.id);await core.clearPostDraft(key,next);assert.equal(core.readPostDraft(key),null);});
await check('Static offline fallback never caches personal pages or intercepts payments',async()=>{const events={},entries=new Map();let offline=false;const ctx={URL,Response,Request:class extends Request{constructor(url,opts){super(new URL(url,origin),opts)}},self:{location:{origin},addEventListener:(k,v)=>events[k]=v,skipWaiting:async()=>{},clients:{claim:async()=>{}}},caches:{open:async name=>({add:async req=>{assert.equal(req.credentials,'omit');entries.set(name+':/offline.html',readFileSync('public/offline.html','utf8'))}}),match:async(path,{cacheName})=>entries.has(cacheName+':'+path)?new Response(entries.get(cacheName+':'+path)):undefined},fetch:async()=>{if(offline)throw Error('offline');return new Response('private page')}};vm.runInNewContext(readFileSync('public/sw.js','utf8'),ctx);let installed;events.install({waitUntil:p=>installed=p});await installed;const navigate=(path,method='GET',mode='navigate')=>{let result;events.fetch({request:{url:new URL(path,origin).href,method,mode},respondWith:p=>result=p});return result};assert.equal(await(await navigate('/profile')).text(),'private page');assert.equal(entries.size,1);offline=true;assert.match(await(await navigate('/profile')).text(),/Por ahora estás sin conexión/);assert.equal(navigate('/api/paypal'),undefined);assert.equal(navigate('/api/moderate','POST','cors'),undefined);assert.equal(navigate('/image.jpg','GET','cors'),undefined);});
console.log(JSON.stringify({passed:true,checks,remoteRequests:0}));
