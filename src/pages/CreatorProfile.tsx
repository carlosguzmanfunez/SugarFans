import { useReserveDestination } from '../components/reserve/ReserveCitySelector';
import { reserveOfferEnabled } from '../lib/reserveOffer';
import { visibleAtLocation } from '../lib/reserveLocation';
import React, { useCallback, useEffect, useState } from 'react';
import Icon from '../components/Icon';
import { useParams, Link, useNavigate, useLocation } from 'react-router-dom';
import { posts, creators as demoCreators, type Creator } from '../data/mockData';
import { useCreatorCatalog, fromPublic } from '../lib/catalog';
import ManagedBadge from '../components/ManagedBadge';
import { isDemoProfile } from '../lib/demoProfiles';
import { BRAND } from '../config/brand';
import { useLanguage } from '../context/LanguageContext';
import { usePageMeta } from '../hooks/usePageMeta';
import Avatar from '../components/Avatar';
import { CoverImage, isPlaceholderImage } from '../components/CoverArt';
import LevelBadge, { MedalBadges } from '../components/LevelBadge';
import GiftCelebration from '../components/GiftCelebration';
import type { Gift } from '../lib/gifts';
import { useBadges } from '../lib/rewards';
import ExperienceGoalCard from '../components/ExperienceGoalCard';
import { useAuth } from '../context/AuthContext';
import CheckoutDialog from '../components/CheckoutDialog';
import ReportDialog from '../components/ReportDialog';
import PostCard, { type DisplayPost } from '../components/PostCard';
import MediaViewer from '../components/MediaViewer';
import { MEDIA_REFRESH_MS } from '../lib/backend/signedMedia';
import VideoPreview from '../components/VideoPreview';
import ProfileImageButton from '../components/ProfileImageButton';
import ProfileImageViewer from '../components/ProfileImageViewer';
import TipDialog from '../components/TipDialog';
import GiftDialog from '../components/GiftDialog';
import NewPostForm from '../components/NewPostForm';
import AccessLadder, { useFollow } from '../components/reserve/AccessLadder';
import CreatorSubscriptionSummary from '../components/CreatorSubscriptionSummary';
import { useCreatorSetup } from '../hooks/useCreatorSetup';
import { FIRST_STEPS_PATH } from '../lib/creatorSetup';
import CreatorReserveSection, { UpcomingAccess, openReserve } from '../components/reserve/CreatorReserveSection';
import { useCurrentLive } from '../lib/live';
import { ReserveNotice } from '../components/reserve/ReserveBits';
import { backend } from '../lib/backend';
import type { VipExperience } from '../lib/vip';
import { socialApi, compactCount, type PublicCreator } from '../lib/social';
import { useDismiss } from '../hooks/useDismiss';
import { profileLink, socialLinkList } from '../lib/creatorLinks';
import {
  usePlatformQuery,
  platformApi,
  platformChanged,
  iBlocked as hasBlocked,
  blockedByProfile,
  blockUser,
  unblockUser,
  addMonths,
} from '../lib/platform';

const formatDay = (iso: string) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
const formatShortDay = (iso: string) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');

// profileId: the profile opened at fansreserve.com/@usuario (HandleLink); otherwise /creator/:id.
const CreatorProfile: React.FC<{ profileId?: string }> = ({ profileId }) => {
  const setup = useCreatorSetup();
  const params = useParams();
  const id = profileId ?? params.id;
  const { isAuthenticated, user, isSubscribed: hasSubscription, cancelSubscription, subscriptionOf, refreshUser, deletePost } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState<'posts' | 'media' | 'about'>('posts');
  const { data: platform } = usePlatformQuery(
    async () => {
      const [removedPosts, blocks] = await Promise.all([platformApi.removedPosts(), user ? platformApi.blocks(user) : Promise.resolve([])]);
      return { removedPosts, blocks };
    },
    [user?.id],
    { removedPosts: [] as string[], blocks: [] as Awaited<ReturnType<typeof platformApi.blocks>> }
  );
  const [checkout, setCheckout] = useState(false);
  // Came back from signing in after tapping Suscribirse or a locked photo (#suscribirse).
  const [subscribeAfterLogin, setSubscribeAfterLogin] = useState(false);
  const [shared, setShared] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [reporting, setReporting] = useState<{ kind: 'post' | 'creator'; targetId: string; label: string } | null>(null);
  const [tipping, setTipping] = useState<{ postId?: string } | null>(null);
  const [tipSent, setTipSent] = useState('');
  const [gifting, setGifting] = useState<{ postId?: string } | null>(null);
  const [celebrating, setCelebrating] = useState<Gift | null>(null);
  const [composing, setComposing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState<'avatar' | 'cover' | null>(null);
  const closeEnlarged = useCallback(() => setEnlarged(null), []);
  const closeViewer = useCallback(() => setViewing(null), []);
  const [toast, setToast] = useState('');
  const [toastOk, setToastOk] = useState(true);
  const notify = (message: string, ok = true) => {
    setToastOk(ok);
    setToast(message);
  };
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(t);
  }, [toast]);
  const moreRef = useDismiss<HTMLDivElement>(moreOpen, () => setMoreOpen(false));

  // Demo creators and platform-run profiles first, then creators who signed up.
  const { creators, loading: catalogLoading } = useCreatorCatalog();
  const catalogCreator = creators.find(c => c.id === id);
  // Creators with an account (not the demo catalogue or platform-run profiles): load
  // their public card, which also carries the cover photo the catalogue list lacks.
  const accountCreator = !catalogCreator || (!catalogCreator.managed && !demoCreators.some((c) => c.id === id));
  const { data: signedUp, loading: creatorLoading } = usePlatformQuery(
    () => (catalogLoading || !id || !accountCreator ? Promise.resolve(null) : socialApi.publicCreator(id)),
    [id, catalogLoading, accountCreator],
    null as PublicCreator | null
  );
  const creator: Creator | undefined = catalogCreator
    ? signedUp?.cover ? { ...catalogCreator, cover: signedUp.cover } : catalogCreator
    : signedUp ? fromPublic(signedUp) : undefined;
  const badges = useBadges(id ? [id] : []);
  // The creator's own @usuario and social networks (accounts only; the demo catalogue has none).
  const { data: links } = usePlatformQuery(
    (): ReturnType<typeof socialApi.creatorLinks> => (id ? socialApi.creatorLinks(id) : Promise.resolve({ socials: {} })),
    [id],
    { socials: {} } as Awaited<ReturnType<typeof socialApi.creatorLinks>>
  );
  const socials = socialLinkList(links.socials);
  // Google and AI search: "<name> (@usuario): videollamada 1:1 | Fans Reserve", its own
  // description, and fansreserve.com/@usuario as the address (the name in the URL) once
  // the creator has chosen their @usuario.
  const { t } = useLanguage();
  const handle = links.username || creator?.username;
  const seoPath = links.username ? `/@${links.username}` : `/creator/${id}`;
  const seoDescription = t('seo.creator.description').replace(/\{name\}/g, creator?.name ?? '');
  usePageMeta(
    {
      title: creator ? t('seo.creator.title').replace(/\{name\}/g, handle ? `${creator.name} (@${handle})` : creator.name) : '',
      description: seoDescription,
      path: seoPath,
      jsonLd: creator
        ? {
            '@context': 'https://schema.org',
            '@type': 'ProfilePage',
            url: `${BRAND.url}${seoPath}`,
            mainEntity: {
              '@type': 'Person',
              name: creator.name,
              ...(links.username ? { alternateName: `@${links.username}` } : {}),
              description: seoDescription,
              ...(/^https?:\/\//.test(creator.avatar) ? { image: creator.avatar } : {}),
              ...(socials.length ? { sameAs: socials.map((s) => s.href) } : {}),
            },
          }
        : undefined,
    },
    !!creator,
  );
  const follow = useFollow(id, user);
  const currentLive = useCurrentLive(id);
  const { data: experiences } = usePlatformQuery(
    async () => (await backend.listExperiences()).filter((e) => e.creatorProfileId === id && e.active).filter(reserveOfferEnabled),
    [id],
    [] as VipExperience[]
  );
  const reserveDestination = useReserveDestination();
  const visibleExperiences = experiences.filter((e) => visibleAtLocation(e, reserveDestination));
  // Links to /creator/:id#reserve (the Reserve rails) land on the experiences once they load.
  useEffect(() => {
    if (location.hash === '#reserve' && experiences.length) document.getElementById('reserve')?.scrollIntoView({ block: 'start' });
  }, [location.hash, experiences.length]);
  // Deep links land on the relevant access or subscription section.
  const profileReady = !!(catalogCreator || signedUp);
  useEffect(() => {
    if (profileReady && ['#acceso', '#suscripcion'].includes(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [location.hash, profileReady]);

  useEffect(() => {
    if (location.hash !== '#suscribirse') return;
    setSubscribeAfterLogin(true);
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: location.state });
  }, [location.hash, location.pathname, location.search, location.state, navigate]);

  // Posts published from the creator panel, then like/comment totals for every post.
  const { data: feed, loading: feedLoading, reload: reloadFeed } = usePlatformQuery(
    async () => {
      if (!id) return { own: [] as DisplayPost[], engagement: {} as Awaited<ReturnType<typeof socialApi.engagement>> };
      const published = await socialApi.postsByCreator(id);
      const own: DisplayPost[] = published.map((p) => ({
        id: p.id,
        creatorProfileId: p.creatorProfileId,
        // Filled in below from the creator card.
        creatorName: '',
        creatorAvatar: '',
        content: p.content,
        mediaUrl: p.mediaUrl,
        mediaType: p.mediaType,
        isLocked: p.isLocked,
        createdAt: p.createdAt,
        isDraft: p.isDraft,
        moderation: p.moderation,
        baseLikes: 0,
        baseComments: 0,
      }));
      const ids = [...own.map((p) => p.id), ...posts.filter((p) => p.creatorId === id).map((p) => p.id)];
      return { own, engagement: await socialApi.engagement(ids, user) };
    },
    [id, user?.id],
    { own: [] as DisplayPost[], engagement: {} as Awaited<ReturnType<typeof socialApi.engagement>> }
  );

  // Evidence for PayPal disputes: a subscriber opened this profile (the server
  // checks the subscription and keeps one record every 30 minutes; no IP or device).
  const viewerSub = id ? subscriptionOf(id) : undefined;
  const logsProfile = !!user && !!viewerSub && !viewerSub.pausedAt && user.creatorProfileId !== id;
  useEffect(() => {
    if (logsProfile && id) void socialApi.logSubscriberAccess(id);
  }, [logsProfile, id]);

  // Photo and video links expire in minutes: fetch fresh ones while the page stays open.
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void reloadFeed(); }, MEDIA_REFRESH_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') void reloadFeed(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [reloadFeed]);

  if (!creator && (catalogLoading || creatorLoading)) {
    return (
      <div className="min-h-[60vh]" role="status" aria-label="Cargando">
        <div className="skeleton aspect-[2/1] md:aspect-[27/10] md:max-w-5xl md:mx-auto md:rounded-b-3xl"></div>
        <div className="max-w-4xl mx-auto px-4 -mt-12 md:-mt-16">
          <div className="skeleton h-24 w-24 md:h-32 md:w-32 rounded-full ring-4 ring-canvas"></div>
          <div className="skeleton mt-4 h-7 w-56 rounded-lg"></div>
          <div className="skeleton mt-2 h-4 w-32 rounded-lg"></div>
          <div className="skeleton mt-6 h-12 w-full md:w-80 rounded-full"></div>
          <div className="skeleton mt-6 h-28 w-full rounded-2xl"></div>
        </div>
      </div>
    );
  }

  if (!creator) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="text-center">
          <i aria-hidden="true" className="fas fa-user-slash text-5xl text-gray-300 mb-4"></i>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Creador no encontrado</h1>
          <p className="text-gray-600 mb-6">Este perfil no existe o fue eliminado.</p>
          <Link to="/explore" className="bg-gradient-to-r from-pink-500 to-purple-600 text-white px-6 py-3 rounded-xl font-medium">
            Explorar creadores
          </Link>
        </div>
      </div>
    );
  }

  const catalogPosts: DisplayPost[] = posts
    .filter((p) => p.creatorId === creator.id)
    .map((p) => ({
      id: p.id,
      creatorProfileId: p.creatorId,
      creatorName: p.creatorName,
      creatorAvatar: p.creatorAvatar,
      content: p.content,
      mediaUrl: p.media,
      mediaType: p.mediaType,
      isLocked: p.isLocked,
      price: p.price,
      createdAt: p.createdAt,
      baseLikes: p.likes,
      baseComments: p.comments,
    }));
  const creatorPosts = [...feed.own.map((p) => ({ ...p, creatorName: creator.name, creatorAvatar: creator.avatar })), ...catalogPosts].filter(
    (p) => !platform.removedPosts.includes(p.id)
  );
  const iBlocked = !!user && hasBlocked(platform.blocks, user.id, creator.id);
  const blockedMe = !!user && blockedByProfile(platform.blocks, user.id, creator.id);
  // Admins run the platform's own profiles (e.g. "Perfil IA") and publish for them.
  const managesProfile = user?.role === 'admin' && !!creator.managed;
  const isOwner = managesProfile || (!!user?.creatorProfileId && user.creatorProfileId === creator.id);
  // The creator changes their own photo and cover here (demo and platform-run profiles keep theirs).
  const editsImages = isOwner && !managesProfile && !demoCreators.some((c) => c.id === creator.id);
  const isSubscribed = hasSubscription(creator.id) && !iBlocked && !blockedMe;
  const mySub = subscriptionOf(creator.id);
  // A PayPal dispute on one of its charges pauses access (the server hides the content).
  const accessPaused = isSubscribed && !!mySub?.pausedAt;
  const canView = (p: DisplayPost) => !p.isLocked || (isSubscribed && !accessPaused) || isOwner;
  // Evidence for PayPal disputes: when a subscriber opens exclusive posts (no IP or device data).
  const openPost = (post: DisplayPost) => {
    if (post.isLocked && isSubscribed && !accessPaused && !isOwner) void socialApi.logSubscriberAccess(creator.id, post.id);
    setViewing(post.id);
  };
  // A creator who hasn't verified yet can't be paid (the server refuses it), so no payment buttons.
  const acceptsPayments = !(!catalogCreator && signedUp && !signedUp.isVerified);
  // Subscribing is for fans (visitors are sent to log in); creators and admins don't subscribe.
  const canSubscribe = !isOwner && !iBlocked && acceptsPayments && user?.role !== 'creator' && user?.role !== 'admin';
  const subscribing = checkout || (subscribeAfterLogin && !!user && canSubscribe && !isSubscribed);
  // What the full-screen viewer swipes through: photos and videos this visitor may see.
  const viewable = creatorPosts.filter((p) => p.mediaUrl && canView(p));
  const videoCount = creatorPosts.filter((post) => post.mediaType === 'video' && !post.isDraft && (!post.moderation || post.moderation === 'approved')).length;
  const removePost = async (postId: string) => {
    if (!window.confirm('¿Eliminar esta publicación? También se borrará su foto o video.')) return;
    const result = await deletePost(postId);
    if (result.ok) platformChanged();
    setTipSent(result.ok ? 'Publicación eliminada.' : result.error || 'No se pudo eliminar');
  };
  const goLogin = () => navigate('/login', { state: { from: location.pathname } });

  const handleSubscribe = () => {
    if (!isAuthenticated) {
      // Back on this profile after signing in, the subscription opens by itself.
      navigate('/login', { state: { from: `${location.pathname}#suscribirse` } });
      return;
    }
    if (isSubscribed) {
      if (mySub?.cancelAt) {
        // Still inside the paid month: a new PayPal subscription whose first
        // charge waits until the paid month ends.
        setCheckout(true);
        return;
      }
      if (!window.confirm(`¿Cancelar tu suscripción a ${creator.name}? Seguirás viendo su contenido hasta el final del mes que ya pagaste.`)) return;
      cancelSubscription(creator.id).then((r) =>
        setTipSent(r.ok ? `Suscripción cancelada. Tienes acceso hasta el ${formatDay(r.until!)}.` : r.error || 'No se pudo cancelar')
      );
      return;
    }
    setCheckout(true);
  };
  const openTip = (postId?: string) => (!isAuthenticated ? goLogin() : setTipping({ postId }));
  const openGift = (postId?: string) => (!isAuthenticated ? goLogin() : setGifting({ postId }));

  const confirmPayment = async (methodId: string) => {
    const result = await platformApi.subscribeAndPay(user!, creator.id, creator.name, creator.subscriptionPrice, methodId);
    if (!result.ok) return result;
    await refreshUser();
    platformChanged();
    setCheckout(false);
    setSubscribeAfterLogin(false);
    return result;
  };

  // Share sheet on phones; elsewhere copy the link and say so on the button.
  const shareProfile = async () => {
    const url = `${window.location.origin}/creator/${creator.id}`;
    try {
      if (navigator.share) await navigator.share({ title: creator.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setShared(true);
        setTimeout(() => setShared(false), 2000);
      }
    } catch {
      // share sheet dismissed
    }
  };

  const handleReport = (kind: 'post' | 'creator', targetId: string, label: string) => {
    if (!isAuthenticated) {
      navigate('/login', { state: { from: location.pathname } });
      return;
    }
    setReporting({ kind, targetId, label });
  };

  const handleBlock = async () => {
    if (!user) return;
    if (iBlocked) {
      await unblockUser(user, creator.id);
      return;
    }
    if (!window.confirm(`¿Bloquear a ${creator.name}? No podrá contactarte ni ver tu actividad, dejarás de ver su contenido y se cancelará tu suscripción.`)) return;
    await blockUser(user, creator.id, creator.name);
    // Through PayPal too: deleting the row alone would leave PayPal charging.
    if (hasSubscription(creator.id)) await cancelSubscription(creator.id);
  };

  if (blockedMe) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="text-center">
          <i aria-hidden="true" className="fas fa-user-lock text-5xl text-gray-300 mb-4"></i>
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Perfil no disponible</h1>
          <p className="text-gray-600 mb-6">No puedes ver el contenido de este perfil.</p>
          <Link to="/explore" className="bg-gradient-to-r from-pink-500 to-purple-600 text-white px-6 py-3 rounded-xl font-medium">
            Explorar creadores
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas">
      {setup.step === 'photo' && <div className="mx-auto max-w-4xl px-4 py-3"><Link to={FIRST_STEPS_PATH} className="inline-flex min-h-11 items-center text-sm font-semibold text-brand-700 underline underline-offset-4">Volver a Primeros pasos</Link><p className="text-sm text-muted">Añade tu foto de perfil y tu portada. Cuando ambas estén guardadas, volverás a la lista.</p></div>}
      {viewing && viewable.some((p) => p.id === viewing) && (
        <MediaViewer posts={viewable} startId={viewing} onClose={closeViewer} viewer={isOwner ? null : user} />
      )}
      {toast && (
        <div role="status" className="toast-in fixed bottom-24 left-1/2 z-[90] -translate-x-1/2 rounded-full bg-ink px-5 py-3 text-sm font-medium text-white shadow-xl md:bottom-8" data-testid="toast">
          <Icon name={toastOk ? 'fa-check' : 'fa-exclamation-circle'} className={`mr-2 ${toastOk ? 'text-emerald-400' : 'text-red-400'}`} />{toast}
        </div>
      )}
      {enlarged && (
        <ProfileImageViewer
          kind={enlarged}
          src={enlarged === 'avatar' ? creator.avatar : creator.cover}
          name={creator.name}
          seed={creator.id + creator.name}
          canEdit={editsImages}
          onDone={notify}
          onClose={closeEnlarged}
        />
      )}
      {/* Cover */}
      {/* 2:1 on phones; on computers a wider band of the same photo, like Facebook. */}
      <CoverImage src={creator.cover || null} seed={creator.id + creator.name} className="aspect-[2/1] md:aspect-[27/10] md:max-w-5xl md:mx-auto md:rounded-b-3xl">
        <div className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent"></div>
        {(editsImages || !isPlaceholderImage(creator.cover)) && (
          <button
            type="button"
            onClick={() => setEnlarged('cover')}
            aria-label="Ver portada"
            data-testid="cover-open"
            className="absolute inset-0 cursor-pointer"
          />
        )}
        {editsImages && (
          // Top corner: the profile header overlaps the bottom of the cover and would cover it.
          <div className="absolute inset-x-0 top-0 z-10">
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pt-3 flex justify-end">
              <ProfileImageButton kind="cover" onDone={notify} className="h-10 w-10 sm:w-auto sm:px-4 rounded-full sm:rounded-xl" />
            </div>
          </div>
        )}
      </CoverImage>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Profile Header */}
        <div className="relative -mt-14 mb-6">
          <div className="relative w-fit">
            {editsImages || !isPlaceholderImage(creator.avatar) ? (
              <button type="button" onClick={() => setEnlarged('avatar')} aria-label="Ver foto de perfil" data-testid="avatar-open" className="block rounded-full cursor-pointer">
                <Avatar src={creator.avatar} name={creator.name} size={112} decorative className="ring-4 ring-white shadow-lg" />
              </button>
            ) : (
              <Avatar src={creator.avatar} name={creator.name} size={112} className="ring-4 ring-white shadow-lg" />
            )}
            {editsImages && (
              <ProfileImageButton kind="avatar" onDone={notify} className="absolute bottom-1 right-1 h-9 w-9 rounded-full border border-line" />
            )}
          </div>
          <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-display-md text-ink">{creator.name}</h1>
                {creator.isVerified && !isDemoProfile(creator) && (
                  <span className="flex items-center bg-iris-50 text-iris-700 px-2 py-0.5 rounded-full text-xs font-medium">
                    <Icon name="fa-check-circle" className="mr-1" /> Verificado
                  </span>
                )}
                <ManagedBadge creator={creator} size="md" />
                <LevelBadge level={badges[creator.id]?.level} />
                <MedalBadges badges={badges[creator.id]} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <p className="text-gray-500">@{links.username || creator.username}</p>
                {/* The creator's own link, right where they look: easy to paste in their bios. */}
                {isOwner && !managesProfile && (links.username || creator.username) && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(profileLink(links.username || creator.username)).then(() => setLinkCopied(true), () => undefined);
                      setTimeout(() => setLinkCopied(false), 2000);
                    }}
                    className="text-sm text-pink-600 font-medium hover:text-pink-700"
                    data-testid="copy-my-link"
                  >
                    <Icon name={linkCopied ? 'fa-check' : 'fa-link'} className="mr-1" />
                    {linkCopied ? 'Enlace copiado' : 'Copiar mi enlace'}
                  </button>
                )}
              </div>
              {socials.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-2" data-testid="creator-socials" aria-label={`Redes de ${creator.name}`}>
                  {socials.map((s) => (
                    <a
                      key={s.key}
                      href={s.href}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-sm text-ink/80 hover:border-ink/25"
                    >
                      <i aria-hidden="true" className={s.icon}></i>
                      <span>{s.label}</span>
                    </a>
                  ))}
                </div>
              )}

            </div>
            {/* Nobody can pay a creator who hasn't verified yet (the server refuses it). */}
            {!isOwner && !catalogCreator && signedUp && !signedUp.isVerified && (
              <p className="mb-3 text-sm text-ink/60 bg-ink/5 rounded-xl px-3 py-2" data-testid="unverified-creator-note">
                <i aria-hidden="true" className="fas fa-id-card mr-1"></i>
                {creator.name.split(' ')[0]} está verificando su identidad. Pronto podrás suscribirte y reservar.
              </p>
            )}
            {/* Reserve and monthly subscriptions, then the gift and
                a "⋯" menu with the less frequent actions (propina, bloquear). */}
            <div className="grid grid-cols-[1fr_auto_auto] gap-2 md:flex md:flex-wrap md:items-center">
              {!isOwner && !iBlocked && (
                <button
                  type="button"
                  onClick={() => openReserve()}
                  aria-controls="reserve"
                  data-testid="profile-reserve-button"
                  className="btn btn-lg btn-gold"
                >
                  <Icon name="fa-ticket" className="mr-2" />Reserve
                </button>
              )}
              {iBlocked ? (
                <button onClick={handleBlock} className="col-span-3 px-6 py-3 rounded-full font-bold bg-gray-200 text-gray-700 hover:bg-gray-300">
                  <Icon name="fa-unlock" className="mr-2" />Desbloquear
                </button>
              ) : isAuthenticated && (canSubscribe || isSubscribed) ? (
                <button
                  onClick={handleSubscribe}
                  className={`btn btn-lg col-span-3 order-first md:order-none ${isSubscribed ? 'bg-ink/5 text-ink hover:bg-ink/10' : 'btn-primary'}`}
                >
                  {isSubscribed && mySub?.cancelAt ? (
                    // Two short pieces that wrap onto a second line on narrow phones instead of overflowing.
                    <span className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 whitespace-normal text-center leading-tight" data-testid="subscription-reactivate">
                      <span><i aria-hidden="true" className="fas fa-redo mr-2"></i>Activa hasta el {formatShortDay(mySub.cancelAt)}</span>
                      <span className="font-bold underline underline-offset-2">Reactivar</span>
                    </span>
                  ) : isSubscribed ? (
                    <><Icon name="fa-check" className="mr-2" />Suscrito · Cancelar</>
                  ) : (
                    <><Icon name="fa-star" className="mr-2" />Suscribirse ${creator.subscriptionPrice}/mes</>
                  )}
                </button>
              ) : !isAuthenticated && canSubscribe ? (
                <Link to="/login" state={{ from: location.pathname }} className="btn btn-primary btn-lg col-span-3 order-first md:order-none">
                  Suscribirse ${creator.subscriptionPrice}/mes
                </Link>
              ) : null}
              {managesProfile && (
                <button
                  onClick={() => setComposing(!composing)}
                  className="btn btn-lg btn-primary col-span-3"
                >
                  <Icon name="fa-plus" className="mr-2" />Publicar como {creator.name}
                </button>
              )}
              {isOwner && !managesProfile && (
                <Link to="/creator/dashboard?tab=content#nuevo" className="btn btn-lg btn-primary col-span-3">
                  <Icon name="fa-plus" className="mr-2" />Nueva publicación
                </Link>
              )}
              {!isOwner && !iBlocked && acceptsPayments && (
                <button
                  onClick={() => openGift()}
                  aria-label="Enviar regalo"
                  title="Enviar regalo"
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-gold-200 bg-gold-50 text-gold-600 transition hover:border-gold-300 active:scale-[0.96]"
                >
                  <Icon name="fa-gift" />
                </button>
              )}
              {!isOwner && !iBlocked && (
                <div ref={moreRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setMoreOpen((o) => !o)}
                    aria-label="Más opciones"
                    aria-expanded={moreOpen}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-line bg-white text-ink/60 transition hover:text-ink active:scale-[0.96]"
                  >
                    <Icon name="fa-ellipsis" />
                  </button>
                  {moreOpen && (
                    <div role="menu" className="menu-pop absolute right-0 top-12 z-50 w-56 overflow-hidden rounded-2xl border border-line bg-white py-1.5 shadow-xl">
                      {acceptsPayments && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMoreOpen(false); openTip(); }}
                        aria-label="Enviar propina"
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-ink/80 hover:bg-canvas"
                      >
                        <Icon name="fa-hand-holding-dollar" className="w-4 text-ink/45" />Enviar propina
                      </button>
                      )}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => { setMoreOpen(false); setReporting({ kind: 'creator', targetId: creator.id, label: creator.name }); }}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-ink/80 hover:bg-canvas"
                      >
                        <Icon name="fa-flag" className="w-4 text-ink/45" />Reportar perfil
                      </button>
                      {isAuthenticated && (
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => { setMoreOpen(false); handleBlock(); }}
                          aria-label="Bloquear"
                          className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-red-600 hover:bg-red-50"
                        >
                          <Icon name="fa-ban" className="w-4" />Bloquear
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Content totals; engagement counts stay out of the profile header. */}
          <dl className="mt-6 flex gap-6 text-sm" data-testid="creator-content-stats">
            <div className="flex flex-col text-center">
              <dt className="order-last text-gray-500">Publicaciones</dt>
              <dd className="font-bold text-gray-900">{accountCreator ? creatorPosts.length : creator.postsCount + feed.own.length}</dd>
            </div>
            <div className="flex flex-col text-center">
              <dt className="order-last text-gray-500">Videos</dt>
              <dd className="font-bold text-gray-900" aria-label={feedLoading && !feed.own.length ? 'Cargando cantidad de videos' : undefined}>{feedLoading && !feed.own.length ? '…' : videoCount}</dd>
            </div>
          </dl>
          {isDemoProfile(creator) && (
            <p className="mt-4 flex gap-2 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2" data-testid="demo-profile-note">
              <i aria-hidden="true" className="fas fa-circle-info mt-[3px] shrink-0"></i>
              <span>Perfil de ejemplo para mostrarte cómo funciona {BRAND.name}. Sus publicaciones y estadísticas son ilustrativas, y no acepta pagos.</span>
            </p>
          )}
        </div>

        {/* Bio: a card on wider screens; on phones it sits right under the header, without the card. */}
        <div className="mb-5 px-1 sm:mb-6 sm:rounded-2xl sm:bg-white sm:p-6 sm:shadow-sm" data-testid="creator-bio">
          <p className="text-gray-700">{creator.bio}</p>
          <div className="flex flex-wrap gap-2 mt-3 sm:mt-4">
            {creator.tags.map((tag) => (
              <span key={tag} className="bg-pink-50 text-pink-700 px-3 py-1 rounded-full text-sm">
                #{tag}
              </span>
            ))}
          </div>
        </div>

        {!iBlocked && !blockedMe && (
          <>
            <AccessLadder
              creator={{ ...creator, followers: creator.followers + follow.count }}
              user={user}
              isOwner={isOwner}
              isSubscribed={isSubscribed}
              following={follow.following}
              experiences={isOwner ? experiences.length : visibleExperiences.length}
              onSubscribe={handleSubscribe}
              onNeedLogin={goLogin}
              editsPrice={isOwner && !managesProfile}
            />
            <CreatorReserveSection creator={creator} experiences={experiences} user={user} isOwner={isOwner} onNeedLogin={goLogin} />
            {!isOwner && <ExperienceGoalCard creatorProfileId={creator.id} creatorName={creator.name} experiences={experiences} user={user} onNeedLogin={goLogin} onGift={() => openGift()} />}
            <UpcomingAccess isOwner={isOwner} creatorId={creator.id} experiences={experiences} liveTitle={currentLive?.mode === 'subscriber' ? currentLive.title : null} />
            <CreatorSubscriptionSummary creator={creator} posts={creatorPosts} isSubscribed={isSubscribed} isOwner={isOwner} onViewPosts={() => setActiveTab('posts')} />
          </>
        )}

        {accessPaused && (
          <p role="status" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900" data-testid="subscription-paused-banner">
            {t('subscriptionDispute.profileBanner')}
          </p>
        )}

        {/* Tabs */}
        <div id="publicaciones" className="flex scroll-mt-28 space-x-1 bg-white rounded-xl p-1 shadow-sm mb-6">
          <button
            onClick={() => setActiveTab('posts')}
            className={`flex-auto sm:flex-1 whitespace-nowrap px-2 py-2.5 rounded-lg text-[13px] sm:text-sm font-medium transition ${activeTab === 'posts' ? 'bg-pink-100 text-pink-700' : 'text-gray-600 hover:bg-gray-50'}`}
          >
            <i aria-hidden="true" className="fas fa-stream mr-1 max-sm:hidden!"></i> Publicaciones
          </button>
          <button
            onClick={() => setActiveTab('media')}
            className={`flex-auto sm:flex-1 whitespace-nowrap px-2 py-2.5 rounded-lg text-[13px] sm:text-sm font-medium transition ${activeTab === 'media' ? 'bg-pink-100 text-pink-700' : 'text-gray-600 hover:bg-gray-50'}`}
          >
            <Icon name="fa-images" className="mr-1 max-sm:hidden!" /> Media
          </button>
          <button
            onClick={() => setActiveTab('about')}
            className={`flex-auto sm:flex-1 whitespace-nowrap px-2 py-2.5 rounded-lg text-[13px] sm:text-sm font-medium transition ${activeTab === 'about' ? 'bg-pink-100 text-pink-700' : 'text-gray-600 hover:bg-gray-50'}`}
          >
            <i aria-hidden="true" className="fas fa-info-circle mr-1 max-sm:hidden!"></i> <span className="sm:hidden">Info</span><span className="hidden sm:inline">Acerca de</span>
          </button>
        </div>

        {iBlocked && (
          <div className="bg-white rounded-2xl p-4 sm:p-6 shadow-sm mb-6 text-center text-gray-600">
            <Icon name="fa-ban" className="text-3xl text-gray-300 mb-2" />
            <p>Has bloqueado a {creator.name}. Desbloquéalo para volver a ver su contenido.</p>
          </div>
        )}

        {/* Content */}
        {!iBlocked && activeTab === 'posts' && (
          <div className="space-y-4 sm:space-y-6">
            {composing && managesProfile && (
              <NewPostForm
                verified
                asProfileId={creator.id}
                onPublished={(inReview) => { setComposing(false); setTipSent(inReview ? 'Publicación creada. Su archivo está en revisión.' : 'Publicación creada.'); }}
                onCancel={() => setComposing(false)}
              />
            )}
            {tipSent && (
              <div role="status" className="px-4 py-3 rounded-xl border bg-green-50 border-green-200 text-green-700">{tipSent}</div>
            )}
            {creatorPosts.length > 0 ? creatorPosts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                engagement={feed.engagement[post.id]}
                viewer={user}
                canView={canView(post)}
                isOwner={isOwner}
                subscribeLabel={`Suscribirse $${creator.subscriptionPrice}/mes`}
                onSubscribe={canSubscribe && !accessPaused ? handleSubscribe : undefined}
                onNeedLogin={goLogin}
                onTip={() => openTip(post.id)}
                onGift={() => openGift(post.id)}
                onDelete={feed.own.some((p) => p.id === post.id) && isOwner ? () => removePost(post.id) : undefined}
                onReport={() => handleReport('post', post.id, `Publicación de ${creator.name}: "${post.content.slice(0, 40)}"`)}
                onOpen={() => openPost(post)}
              />
            )) : (
              <div className="text-center py-12 bg-white rounded-2xl">
                <Icon name="fa-image" className="text-4xl text-gray-300 mb-4" />
                <p className="text-gray-500">No hay publicaciones aún</p>
              </div>
            )}
          </div>
        )}

        {!iBlocked && activeTab === 'media' && (
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {creatorPosts.filter(p => p.mediaUrl || p.mediaType).map((post) => (
              <a
                key={post.id}
                href={`#post-${post.id}`}
                onClick={(e) => {
                  if (post.mediaUrl && canView(post)) {
                    e.preventDefault();
                    setViewing(post.id);
                  } else if (!canView(post) && canSubscribe) {
                    // Locked for this fan or visitor: straight to Suscribirse.
                    e.preventDefault();
                    handleSubscribe();
                  } else setActiveTab('posts');
                }}
                data-testid="media-tile"
                draggable={false}
                onContextMenu={isOwner ? undefined : (e) => e.preventDefault()}
                className={`relative aspect-square rounded-xl overflow-hidden group cursor-pointer ${isOwner ? '' : 'protected-media'}`}>
                {post.mediaType === 'video' && post.mediaUrl && canView(post) ? (
                  <VideoPreview seed={`post-${post.id}`} src={post.mediaUrl} className="w-full h-full" />
                ) : (
                  <CoverImage
                    src={canView(post) && !isPlaceholderImage(post.mediaUrl) ? post.mediaUrl : null}
                    seed={`post-${post.id}`}
                    className="h-full w-full"
                    imgClassName="group-hover:scale-105 transition-transform"
                  />
                )}
                {post.mediaType === 'video' && canView(post) && (
                  <span className="absolute top-2 right-2 bg-black/60 text-white text-xs px-2 py-1 rounded-full"><i aria-hidden="true" className="fas fa-play"></i></span>
                )}
                {!canView(post) && (
                  <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                    <i aria-hidden="true" className="fas fa-lock text-white text-xl"></i>
                  </div>
                )}
                <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent p-2 opacity-0 group-hover:opacity-100 transition">
                  <div className="flex items-center space-x-3 text-white text-xs">
                    <span><Icon name="fa-heart" className="mr-1" />{compactCount(post.baseLikes + (feed.engagement[post.id]?.likes ?? 0))}</span>
                    <span><i aria-hidden="true" className="fas fa-comment mr-1"></i>{compactCount(post.baseComments + (feed.engagement[post.id]?.comments ?? 0))}</span>
                  </div>
                </div>
              </a>
            ))}
          </div>
        )}

        {!iBlocked && activeTab === 'about' && (
          <div className="bg-white rounded-2xl p-4 sm:p-6 shadow-sm">
            <h3 className="font-bold text-lg text-gray-900 mb-4">Acerca de {creator.name}</h3>
            <div className="space-y-4 text-gray-600">
              <div className="flex items-center space-x-3">
                <i aria-hidden="true" className="fas fa-map-marker-alt text-pink-500 w-5"></i>
                <span>Latinoamérica</span>
              </div>
              {creator.isVerified && (
                <div className="flex items-center space-x-3">
                  <i aria-hidden="true" className="fas fa-shield-alt text-pink-500 w-5"></i>
                  <span>Identidad verificada</span>
                </div>
              )}
            </div>
            <hr className="my-6" />
            <div className="flex space-x-4">
              {!isOwner && (
                <button onClick={() => handleReport('creator', creator.id, `Perfil de ${creator.name}`)} className="text-gray-500 hover:text-pink-500 transition">
                  <Icon name="fa-flag" className="text-sm" /> Reportar perfil
                </button>
              )}
              <button onClick={shareProfile} className="text-gray-500 hover:text-pink-500 transition" data-testid="share-profile">
                <i aria-hidden="true" className="fas fa-share text-sm"></i> {shared ? 'Enlace copiado' : 'Compartir perfil'}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="h-8 sm:h-16"></div>

      {subscribing && user && (
        <CheckoutDialog
          user={user}
          title={`Suscripción a ${creator.name}`}
          amount={creator.subscriptionPrice}
          note={`Mensual. Se renueva el día ${addMonths(new Date().toISOString(), 1).getDate()} de cada mes; cancela cuando quieras.`}
          confirmLabel="Suscribirme y pagar"
          extra={<ReserveNotice kind="subscription" />}
          paypal={{ kind: 'subscription', params: { creatorProfileId: creator.id } }}
          onConfirm={confirmPayment}
          onClose={() => { setCheckout(false); setSubscribeAfterLogin(false); }}
        />
      )}
      {tipping && user && (
        <TipDialog
          user={user}
          creatorProfileId={creator.id}
          creatorName={creator.name}
          postId={tipping.postId}
          onDone={(amount) => {
            setTipping(null);
            setTipSent(`¡Gracias! Tu propina de $${amount.toFixed(2)} llegó a ${creator.name}.`);
            setActiveTab('posts');
          }}
          onClose={() => setTipping(null)}
        />
      )}
      {gifting && user && (
        <GiftDialog
          user={user}
          creatorProfileId={creator.id}
          creatorName={creator.name}
          postId={gifting.postId}
          onSent={(gift) => {
            setGifting(null);
            setCelebrating(gift);
            setTipSent(`¡${gift.icon} ${gift.name} enviado a ${creator.name}!`);
          }}
          onClose={() => setGifting(null)}
        />
      )}
      {celebrating && <GiftCelebration gift={celebrating} caption={`¡${celebrating.name} para ${creator.name}!`} onDone={() => setCelebrating(null)} />}
      {reporting && (
        <ReportDialog kind={reporting.kind} targetId={reporting.targetId} targetLabel={reporting.label} onClose={() => setReporting(null)} />
      )}
    </div>
  );
};

export default CreatorProfile;
