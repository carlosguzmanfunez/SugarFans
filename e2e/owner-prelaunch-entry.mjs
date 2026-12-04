// Local browser against the actual app and a synthetic Supabase server.
// Build with VITE_SUPABASE_URL=http://127.0.0.1:4178 VITE_SUPABASE_ANON_KEY=synthetic-public-key.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';

const base = 'http://127.0.0.1:4178';
const owner = '00000000-0000-4000-8000-000000000010', other = '00000000-0000-4000-8000-000000000020';
const userFor = (id, mfa = false) => ({
  id, email: id === owner ? 'owner@example.invalid' : 'other@example.invalid',
  role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {},
  email_confirmed_at: new Date().toISOString(), factors: mfa ? [{ id: 'test-factor', status: 'verified', factor_type: 'totp' }] : [],
});
const jwt = (id, mfa = false) => [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
  Buffer.from(JSON.stringify({ sub: id, aal: 'aal1', amr: [{ method: 'password' }], testMfa: mfa, exp: Math.floor(Date.now()/1000)+3600 })).toString('base64url'), Buffer.alloc(32).toString('base64url')].join('.');
const appErrors = [];
let ownerEnabled = true;
let failMfaStatus = false;
const server = createServer(async (req, res) => {
  const url = new URL(req.url, base);
  const p = decodeURIComponent(url.pathname);
  const reply = (body, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const part = req.headers.authorization?.split('.')[1];
  const claims = part ? JSON.parse(Buffer.from(part, 'base64url').toString()) : {};
  if (p === '/auth/v1/token') {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const { email, password } = JSON.parse(Buffer.concat(chunks).toString());
    if (password !== 'test-only-password' || !email) return reply({ msg: 'Invalid login credentials', code: 'invalid_credentials' }, 400);
    const id = email.startsWith('owner') ? owner : other;
    const mfa = email.startsWith('owner-mfa');
    return reply({ access_token: jwt(id, mfa), refresh_token: 'test-only-refresh', token_type: 'bearer', expires_in: 3600, user: userFor(id, mfa) });
  }
  if (p === '/auth/v1/user') return failMfaStatus ? reply({ msg: 'synthetic check failure' }, 400) : reply(userFor(claims.sub, claims.testMfa));
  if (p === '/auth/v1/logout') return reply({});
  if (p === '/rest/v1/rpc/owner_access') return reply({ owner: ownerEnabled && claims.sub === owner, view: 'admin' });
  if (p === '/rest/v1/profiles') return reply({
    id: claims.sub, name: 'Cuenta de prueba', email: userFor(claims.sub).email,
    role: 'admin', age_verified: true, is_verified: true, settings: {}, created_at: '2026-01-01',
  });
  if (p.startsWith('/rest/') || p.startsWith('/api/')) return reply([]);
  const dist = resolve('dist');
  let f = resolve(dist, '.' + p);
  if (!f.startsWith(dist + sep) || !existsSync(f) || !statSync(f).isFile()) f = resolve(dist, 'index.html');
  const mime = { '.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
  res.writeHead(200, { 'content-type': mime[extname(f)] ?? 'application/octet-stream' });
  res.end(readFileSync(f));
});

await new Promise(resolve => server.listen(4178, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined, headless: true });
  const makePage = async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 850 }, serviceWorkers: 'block' });
    await context.route('**/*', r => r.request().url().startsWith(base + '/') ? r.continue() : r.abort());
    await context.addInitScript(() => localStorage.setItem('fansreserve_forceLaunchGate', 'true'));
    const page = await context.newPage();
    page.on('pageerror', err => appErrors.push(err.message));
    return { context, page };
  };
  const gate = page => page.getByTestId('coming-soon');
  const entry = page => page.getByRole('heading', { name: 'Acceso de propietario' });
  const submit = async (page, email, password = 'test-only-password') => {
    await page.locator('input[type=email]').fill(email);
    await page.locator('input[type=password]').fill(password);
    await page.locator('button[type=submit]').click();
  };
  {
    const { context, page } = await makePage();
    await page.goto(base + '/'); await gate(page).waitFor();
    await page.goto(base + '/admin'); await gate(page).waitFor();
    await page.goto(base + '/owner'); await entry(page).waitFor();
    assert.equal(await page.locator('a[href="/register"]').count(), 0);
    await submit(page, 'owner@example.invalid', 'invalid-password');
    await page.locator('.bg-red-50').waitFor();
    assert.equal(await page.locator('#owner-title').count(), 0);
    await submit(page, 'owner@example.invalid');
    await page.getByRole('heading', { name: 'Dirección general' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('fansreserve_previewAccess')), null);
    await page.reload(); await page.getByRole('heading', { name: 'Dirección general' }).waitFor();
    await page.evaluate(() => localStorage.setItem('fansreserve_social_intent', JSON.stringify({ ownerEntry: true })));
    await page.goto(base + '/auth/callback');
    await page.waitForURL(base + '/owner');
    await page.getByRole('heading', { name: 'Dirección general' }).waitFor();
    console.log('PASS public page, invalid password, owner login, refresh and callback routing on mobile');
    ownerEnabled = false;
    await page.reload();
    await page.getByText('Esta sesión no tiene acceso de propietario.').waitFor();
    assert.equal(await page.locator('[data-testid^=owner-view-]').count(), 0);
    ownerEnabled = true;
    console.log('PASS server ownership revocation closes access');
    await context.close();
  }
  {
    const { context, page } = await makePage();
    await page.goto(base + '/owner'); await entry(page).waitFor();
    await submit(page, 'other@example.invalid');
    await page.getByText('Esta sesión no tiene acceso de propietario.').waitFor();
    assert.equal(await page.locator('[data-testid^=owner-view-]').count(), 0);
    await page.goto(base + '/admin'); await gate(page).waitFor();
    console.log('PASS non-owner with admin profile stays blocked');
    await context.close();
  }
  {
    const { context, page } = await makePage();
    await page.goto(base + '/owner'); await entry(page).waitFor();
    await submit(page, 'owner-mfa@example.invalid');
    await page.getByTestId('mfa-gate').waitFor();
    assert.equal(await page.locator('[data-testid^=owner-view-]').count(), 0);
    console.log('PASS enrolled MFA blocks panel until verification');
    await context.close();
  }
  {
    const { context, page } = await makePage();
    failMfaStatus = true;
    try {
      await page.goto(base + '/owner'); await entry(page).waitFor();
      await submit(page, 'owner@example.invalid');
      await page.getByText('No se pudo comprobar la seguridad de la sesión.').waitFor();
      assert.equal(await page.locator('[data-testid^=owner-view-]').count(), 0);
      console.log('PASS failed MFA status check does not reveal the panel');
    } finally {
      failMfaStatus = false;
      await context.close();
    }
  }
  assert.deepEqual(appErrors, []);
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
