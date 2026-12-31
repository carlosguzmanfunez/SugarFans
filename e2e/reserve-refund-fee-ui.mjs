// Offline UI verification; no remote database, mail or PayPal requests.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {chromium} from 'playwright';
const base='http://127.0.0.1:61938',results=[],out=process.env.REFUND_QA_OUTPUT;
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','61938','--strictPort'],{windowsHide:true,stdio:'pipe'});
const browser=await chromium.launch();
const check=async(name,fn)=>{await fn();results.push({name,ok:true});console.log('✓ '+name);};
try{
 for(let i=0;i<40;i++){try{if((await fetch(base)).ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
 const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:'America/Tegucigalpa',reducedMotion:'reduce'});
 await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const page=await context.newPage();page.setDefaultTimeout(12000);
 await page.goto(base+'/login');await page.locator('input[type=email]').fill('fan@sugarfans.com');await page.locator('input[type=password]').fill('demo1234');await page.locator('form button[type=submit]').click();await page.waitForURL(u=>u.pathname!='/login');
 const seed=async(pending)=>page.evaluate(pending=>{
  const now=new Date().toISOString(),details={kind:'experience',modality:'virtual',
   cancellation:{paid:true,by:'fan',refundChoice:'original',refundAmount:20.97,refundFee:1.53,refundServiceFee:2.5,refundState:'completed',refundPercent:100},
   refundRequest:{id:'refund-fee-ui',state:'completed',reason:'voluntary',refundedTotal:pending?20.97:22.06,feeBalancePending:pending?1.03:0,feeReturned:pending?1.03:1.09,feeRetained:pending?.5:.44,serviceFee:2.5}};
  localStorage.setItem('fansreserve_vip_bookings',JSON.stringify([{id:'fee-ui-booking',experienceId:'test',creatorProfileId:'1',title:'Reserva de prueba',creatorName:'Valentina Rose',price:25,fanId:'demo-fan',fanName:'Fan QA',fanEmail:'fan@sugarfans.com',date:new Date(Date.now()+4*86400000).toISOString().slice(0,10),time:'14:00',timeZone:'America/Tegucigalpa',durationMinutes:30,status:'cancelled',createdAt:now,updatedAt:now,details}]));
 },pending);
 await seed(true);await page.goto(base+'/profile');
 await check('El fan ve un solo resumen con lo ya devuelto y el saldo pendiente',async()=>{
  const panel=page.getByTestId('refund-request-status');await panel.waitFor();const text=await panel.innerText();
  assert.match(text,/confirmada en parte/);assert.match(text,/20[.,]97/);assert.match(text,/1[.,]03/);
  assert.equal(await page.getByTestId('refund-amount').count(),0,'El importe inicial no debe presentarse como otro total final');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 });
 await seed(false);await page.reload();
 await check('El cierre muestra el total acumulado y conserva el costo real y el cargo por cancelación',async()=>{
  const text=await page.getByTestId('refund-request-status').innerText();assert.match(text,/22[.,]06/);assert.match(text,/0[.,]44/);assert.match(text,/2[.,]50/);assert.match(text,/No queda saldo pendiente/);
  assert.equal(await page.getByTestId('refund-amount').count(),0);
  if(out){mkdirSync(out,{recursive:true});await page.screenshot({path:out+'/fan-refund-fee-mobile.png',fullPage:true});}
 });
 await page.evaluate(()=>{localStorage.setItem('fansreserve_session',JSON.stringify('demo-admin'));sessionStorage.removeItem('fansreserve_session');localStorage.setItem('fansreserve_reserve_refund_requests',JSON.stringify([{id:'refund-fee-ui',bookingId:'fee-ui-booking',fanId:'demo-fan',title:'Reserva de prueba',fanName:'Fan QA',amount:20.97,reason:'voluntary',state:'completed',createdAt:new Date().toISOString(),funding:'original',refundedTotal:22.06,feeReturned:1.09,feeRetained:.44,serviceFee:2.5,feeBalancePending:0,feeParts:[{id:'part-1',amount:1.03,refundId:'QA-1',completed:true},{id:'part-2',amount:.05,refundId:'QA-2',completed:true},{id:'part-3',amount:.01,refundId:'QA-3',completed:true}]}]));});
 await page.goto(base+'/admin?section=reports');
 await check('El administrador consulta los comprobantes dentro de una sola tarjeta, sin activar envíos offline',async()=>{
  const panel=page.getByTestId('refund-fee-summary');await panel.waitFor();assert.equal(await panel.count(),1);assert.match(await panel.innerText(),/22[.,]06/);
  await panel.locator('summary').click();assert.match(await panel.innerText(),/QA-1/);assert.match(await panel.innerText(),/QA-3/);
  assert.equal(await page.getByTestId('refund-fee-actions').count(),0);
  await page.setViewportSize({width:1360,height:1000});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(out){await page.evaluate(()=>{window.scrollTo(0,0);document.getAnimations().forEach(a=>{try{a.finish()}catch{}})});await page.screenshot({path:out+'/admin-refund-fee-desktop.png',fullPage:true});}
 });
}catch(e){console.error(e.message);results.push({ok:false,error:e.message});process.exitCode=1;}
finally{if(out)writeFileSync(out+'/refund-fee-ui-results.json',JSON.stringify(results,null,2));await browser.close();server.kill();}
