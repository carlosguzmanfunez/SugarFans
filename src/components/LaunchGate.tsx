import React, { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import BrandLogo from './BrandLogo';
import { useAuth } from '../context/AuthContext';
import Login from '../pages/Login';
import { SOCIAL_INTENT_KEY, type SocialIntent } from './SocialLoginButtons';
import { readJSON, removeKey, writeJSON } from '../lib/storage';
import { saveDualCode } from '../lib/dualAccess';
import { ACCESS_HASHES, TESTER_CODE_SHA256, GATED_HOSTS, LAUNCHED, PUBLIC_PATHS } from '../config/launch';

const ACCESS_KEY = 'previewAccess';
// Lets the e2e suite exercise the gate away from fansreserve.com, with a test code
// that never works on the real domain.
const FORCE_KEY = 'forceLaunchGate';
const TEST_CODE = 'prueba-e2e';

const sha256 = async (text: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
};

// The installed app (home-screen icon). On iPhone it has its own storage, separate
// from Safari's, so it can't see that this device opened the private link; it can
// only have been installed from a device that had access (see below).
const installedApp = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

const gatedHere = () => !LAUNCHED && (GATED_HOSTS.includes(window.location.hostname) || readJSON(FORCE_KEY, false));
// Whether this device can use the whole site (sign up, sign in) right now.
export const siteOpenHere = () => !gatedHere() || readJSON(ACCESS_KEY, false) || installedApp();

// Until launch, the public sees "Muy pronto"; a device that opened the private link sees the site.
const OwnerReturn: React.FC = () => {
  const { loading } = useAuth();
  useEffect(() => {
    if (!loading) removeKey(SOCIAL_INTENT_KEY);
  }, [loading]);
  if (loading) return <div role="status" className="p-6">Iniciando sesión…</div>;
  return <Navigate to="/owner" replace />;
};

const LaunchGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading, backendMode } = useAuth();
  const [gated] = useState(gatedHere);
  // The server's owner_access RPC, not a device setting, determines ownership.
  // No preview flag is written. Signing out or losing privileges closes this access.
  const ownerSession = !loading && backendMode === 'supabase' &&
    user?.isOwner === true && user.signupCompleted !== false;
  const ownerRoute = location.pathname === '/owner' || location.pathname === '/owner/';
  const ownerCallback = location.pathname === '/auth/callback' &&
    readJSON<SocialIntent>(SOCIAL_INTENT_KEY, {})?.ownerEntry === true;
  const [allowed, setAllowed] = useState(() => !gated || readJSON(ACCESS_KEY, false) || installedApp());
  const code = new URLSearchParams(location.search).get('acceso');
  const [checking, setChecking] = useState(gated && !allowed && !!code);

  useEffect(() => {
    if (!code) return;
    let alive = true;
    sha256(code.trim())
      .then((hash) => {
        if (!alive) return;
        const testCode = !GATED_HOSTS.includes(window.location.hostname) && code.trim() === TEST_CODE;
        // A tester's personal code also makes their account fan + creator (see DualAccessClaimer).
        if (Object.values(TESTER_CODE_SHA256).includes(hash) || testCode) saveDualCode(code.trim());
        if (!gated) return;
        if (ACCESS_HASHES.includes(hash) || testCode) {
          writeJSON(ACCESS_KEY, true);
          setAllowed(true);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!alive) return;
        setChecking(false);
        // The code doesn't stay in the address bar (or in screenshots of it).
        const params = new URLSearchParams(location.search);
        params.delete('acceso');
        const search = params.toString();
        navigate({ pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash }, { replace: true });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, gated]);

  // Keep search engines out while the gate is up.
  useEffect(() => {
    if (!gated || allowed) return;
    const meta = document.querySelector('meta[name="robots"]');
    const previous = meta?.getAttribute('content');
    meta?.setAttribute('content', 'noindex, nofollow');
    return () => {
      if (previous) meta?.setAttribute('content', previous);
    };
  }, [gated, allowed]);

  // While the public sees "Muy pronto", the page can't be installed as an app: on
  // iPhone the installed app keeps its own storage, so it never learns this device
  // opened the private link. Without the manifest an icon added from here opens in
  // the browser, and an installed app (standalone) always comes from a device
  // that already had access.
  useEffect(() => {
    if (!gated || allowed) return;
    const link = document.querySelector('link[rel="manifest"]');
    const parent = link?.parentNode;
    const next = link?.nextSibling ?? null;
    link?.remove();
    return () => {
      if (link && parent) parent.insertBefore(link, next);
    };
  }, [gated, allowed]);

  if (gated && !allowed && backendMode === 'supabase' && ownerCallback) return <OwnerReturn />;
  if (!gated || allowed || ownerSession || PUBLIC_PATHS.some((p) => location.pathname.startsWith(p))) return <>{children}</>;
  if (checking) return <div className="min-h-screen bg-night-950" />;
  if (ownerRoute && backendMode === 'supabase') {
    return loading ? <div role="status" className="p-6">Iniciando sesión…</div> : <Login ownerEntry />;
  }

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-night-950 px-6 text-center text-white" data-testid="coming-soon">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -left-32 -top-40 h-[520px] w-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(200,27,99,0.35),transparent)]" />
        <div className="absolute -bottom-48 -right-32 h-[520px] w-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(109,60,230,0.3),transparent)]" />
      </div>
      <div className="relative z-10 flex max-w-xl flex-col items-center">
        <BrandLogo size="lg" tone="dark" to={null} />
        <h1 className="mt-8 text-sm font-semibold uppercase tracking-[0.3em] text-gold-200">Muy pronto</h1>
      </div>
    </main>
  );
};

export default LaunchGate;
