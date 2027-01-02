// Reversible Reserve scope: real helpers + offline app, no providers or payments.
import assert from 'node:assert/strict';
import {build as bundle} from 'esbuild';
import {build,preview} from 'vite';
import {chromium} from 'playwright';
import {mkdtempSync,mkdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=mkdtempSync(join(tmpdir(),'fr-calls-only-'));
const out=resolve(process.env.CALLS_ONLY_OUTPUT||join(dir,'evidence'));mkdirSync(out,{recursive:true});
const results=[],errors=[];
const check=(name)=>{results.push({name,ok:true});console.log('OK '+name);};
const browser=await chromium.launch();const original=process.env.VITE_RESERVE_CALLS_ONLY;
try{
 const nodeFlags=join(dir,'node-flags.mjs');
 await bundle({entryPoints:['src/config/features.ts'],outfile:nodeFlags,bundle:true,platform:'node',format:'esm',logLevel:'silent'});
 const defaults=await import(pathToFileURL(nodeFlags).href);
 assert.equal(defaults.RESERVE_CALLS_ONLY,false);assert.ok(Object.values(defaults.FEATURES).every(v=>v===false));
 check('Node sin entorno de navegador conserva los servicios opcionales apagados');
 for(const on of [false,true]){
  const module=join(dir,`helpers-${on}.mjs`);
  await bundle({stdin:{contents:`export * from './src/config/reserve';export * from './src/lib/vip';export * from './src/lib/reserveOffer';`,resolveDir:process.cwd(),loader:'ts'},outfile:module,bundle:true,platform:'node',format:'esm',define:{'import.meta.env':JSON.stringify({VITE_RESERVE_CALLS_ONLY:String(on)})},logLevel:'silent'});
  const core=await import(pathToFileURL(module).href);
  const call={type:'video-call',title:'Llamada de prueba',description:'Una conversación sobre proyectos creativos.',price:25,durationMinutes:30,active:true,details:{...core.defaultDetails(),categoryId:'fitness',approval:'automatic'}};
  if(on){
   for(const c of core.CREATOR_CATEGORIES)assert.deepEqual(core.experienceTypesFor(c).map(t=>t.id),['video-call']);
   assert.equal(core.validateExperience(call,'fitness').ok,true);
   assert.equal(core.reserveOfferEnabled({...call,details:{...call.details,format:'event'}}),false);
   assert.equal(core.reserveOfferEnabled({...call,details:{...call.details,maxParticipants:2}}),false);
   assert.equal(core.validateExperience({...call,type:'custom-content'}).ok,false);
   assert.equal(core.validateCustomRequest({modality:'virtual',participants:2}).ok,false);
   assert.equal(core.canBeEvent('workshop'),false);
   check('ON: una sola oferta en todas las categorías y validación de formato/participantes');
  }else{
   assert.ok(core.experienceTypesFor(core.categoryFor('fitness')).some(t=>t.id==='training-1-1'));
   assert.equal(core.reserveOfferEnabled({...call,type:'workshop'}),true);
   assert.equal(core.canBeEvent('workshop'),true);
   check('OFF: se conserva el catálogo y la capacidad de eventos');
  }
  process.env.VITE_RESERVE_CALLS_ONLY=String(on);
  const buildDir=join(dir,'dist-'+on);
  await build({mode:'offline',logLevel:'error',build:{outDir:buildDir,emptyOutDir:true}});
  const server=await preview({mode:'offline',logLevel:'error',build:{outDir:buildDir},preview:{host:'127.0.0.1',port:0,open:false}});
  const base=`http://127.0.0.1:${server.httpServer.address().port}`;
  try{
   for(const [device,viewport]of [['mobile',{width:390,height:844}],['desktop',{width:1366,height:900}]]){
    const context=await browser.newContext({viewport});
    await context.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    await context.addInitScript(()=>{localStorage.setItem('fansreserve_age_verified','true');localStorage.setItem('fansreserve_installSheet',JSON.stringify({done:true}));});
    const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
    await page.addLocatorHandler(page.getByTestId('install-sheet'),sheet=>sheet.getByRole('button',{name:'Ahora no',exact:true}).click());
    await page.goto(base+'/login');await page.locator('input[type=email]').fill('fan@sugarfans.com');await page.locator('input[type=password]').fill('demo1234');await page.locator('form button[type=submit]').click();await page.waitForURL(u=>u.pathname!=='/login');
    await page.goto(base);await page.locator('.pass-experience').first().waitFor();
    assert.equal(await page.locator('.pass-experience').count(),on?3:4);
    assert.equal(await page.locator('.pass-experience').filter({hasText:'Experiencias en grupo'}).count(),on?0:1);
    await page.goto(base+'/reserve');
    await page.getByRole('searchbox',{name:'Buscar en Reserve',exact:true}).waitFor();
    assert.equal(await page.getByTestId('reserve-products').count(),on?0:1);
    assert.equal(await page.getByRole('group',{name:'Modalidad',exact:true}).count(),on?0:1);
    await page.screenshot({path:join(out,`reserve-${on}-${device}.png`),fullPage:true});
    await page.getByRole('button',{name:'Menú de cuenta',exact:true}).click();await page.getByRole('button',{name:'Cerrar sesión',exact:true}).click();
    await page.goto(base+'/login');await page.locator('input[type=email]').fill('creator@sugarfans.com');await page.locator('input[type=password]').fill('demo1234');await page.locator('form button[type=submit]').click();await page.waitForURL(u=>u.pathname!=='/login');
    await page.goto(base+'/creator/dashboard?tab=vip');await page.getByRole('button',{name:/Crear experiencia/}).click();
    const form=page.getByTestId('experience-form');await form.waitFor();
    if(on){
     assert.ok((await form.getByTestId('wizard-step').innerText()).includes('Paso 1 de 9'));
     assert.equal(await form.getByTestId('allowed-types').count(),0);
     const next=()=>form.getByRole('button',{name:'Siguiente',exact:true}).click();
     await form.locator('[name=expTitle]').fill('QA llamada de prueba');await next();
     await form.locator('[name=expDescription]').fill('Una conversación sobre proyectos creativos y sus ideas.');await next();
     await form.locator('[name=expMinutes]').fill('30');await next();
     await form.locator('[name=expPrice]').fill('25');await next();
     await form.locator('[name=expNotice]').selectOption('1');await next();
     await next();await next();await form.getByTestId('experience-preview').waitFor();
     await page.screenshot({path:join(out,`wizard-${device}.png`),fullPage:true});await next();
     await form.getByRole('button',{name:'Publicar experiencia',exact:true}).click();await form.waitFor({state:'hidden'});
     const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('fansreserve_vip_experiences_v1')||'[]').filter(e=>e.title==='QA llamada de prueba'));
     assert.equal(saved.length,1);assert.equal(saved[0].type,'video-call');assert.equal(saved[0].details.modality,'virtual');assert.equal(saved[0].details.maxParticipants,1);assert.equal(saved[0].details.approval,'automatic');
     await page.goto(base+'/creator/1');
     await page.getByTestId('reserve-toggle').click();
     // Creators cannot propose to another creator, so open a separate fan context.
     const fan=await browser.newContext({viewport});await fan.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
     const p=await fan.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(e.message));
     await p.addLocatorHandler(p.getByTestId('install-sheet'),sheet=>sheet.getByRole('button',{name:'Ahora no',exact:true}).click());
     await p.goto(base+'/login');await p.locator('input[type=email]').fill('fan@sugarfans.com');await p.locator('input[type=password]').fill('demo1234');await p.locator('form button[type=submit]').click();await p.waitForURL(u=>u.pathname!=='/login');
     await p.goto(base+'/creator/1#reserve');
     await p.getByRole('button',{name:'Proponer una llamada 1:1',exact:true}).click();
     const dialog=p.getByTestId('custom-request');await dialog.waitFor();assert.ok((await dialog.getByTestId('custom-step').innerText()).includes('Paso 1 de 3'));
     await p.waitForTimeout(400);
     assert.equal(await dialog.locator('[name=participants]').count(),0);
     assert.equal(await dialog.getByRole('button',{name:'Presencial',exact:true}).count(),0);
     await p.screenshot({path:join(out,`proposal-${device}.png`),fullPage:true});await fan.close();
     check(`ON ${device}: catálogo limpio, nueve pasos, guardado único automático y propuesta 1:1 en tres pasos`);
    }else{
     assert.ok((await form.getByTestId('wizard-step').innerText()).includes('Paso 1 de 14'));
     assert.ok(await form.getByTestId('allowed-types').getByRole('radio').count()>1);
     check(`OFF ${device}: siguen el formulario completo y las tarjetas de formatos anteriores`);
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await context.close();
   }
  }finally{await new Promise(r=>server.httpServer.close(r));}
 }
 assert.deepEqual(errors,[]);writeFileSync(join(out,'results.json'),JSON.stringify({passed:true,results,pageErrors:errors,offline:true,productionModified:false,paymentsExecuted:0},null,2));
}finally{await browser.close();if(original===undefined)delete process.env.VITE_RESERVE_CALLS_ONLY;else process.env.VITE_RESERVE_CALLS_ONLY=original;}
