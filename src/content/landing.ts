// Copy of the public landing page, in one place so marketing text can change
// without touching layout. Brand values come from the central config.
import { BRAND } from '../config/brand';
import { RESERVE_CALLS_ONLY } from '../config/features';

// The thesis behind the copy: social networks build the audience; Fans Reserve
// monetizes access to, and the relationship with, the part of it that wants more.
export const THESIS =
  'Fans Reserve no busca reemplazar las redes sociales donde los creadores construyen su audiencia. Fans Reserve existe para ayudarles a monetizar acceso, experiencias y relaciones estructuradas con esa audiencia.';

export const HERO = {
  titleLead: 'Acceso reservado a',
  titleAccent: 'tu creador de contenido favorito.',
  subtitle: RESERVE_CALLS_ONLY ? 'Reserva una videollamada 1:1, disfruta sus publicaciones gratuitas o suscríbete a su contenido exclusivo.' : 'Reserva videollamadas y eventos con tus creadores favoritos, o suscríbete para ver su contenido exclusivo.',
  primaryCta: 'Crear cuenta gratis',
  // Fans get a search bar instead of buttons (Carlos 2026-11-13).
  search: { placeholder: 'Explorar creadores', label: 'Buscar creadores por nombre o @usuario' },
  // Signed-in visitors already have an account: offer their next step instead.
  member: {
    fan: { primary: { label: 'Ver experiencias', to: '/reserve', icon: 'fa-ticket' }, secondary: { label: 'Explorar creadores', to: '/explore', icon: 'fa-compass' } },
    creator: { primary: { label: 'Ir a mi panel', to: '/creator/dashboard', icon: 'fa-chart-line' }, secondary: { label: 'Explorar creadores', to: '/explore', icon: 'fa-compass' } },
    admin: { primary: { label: 'Panel de administración', to: '/admin', icon: 'fa-shield-halved' }, secondary: { label: 'Explorar creadores', to: '/explore', icon: 'fa-compass' } },
  },
};

// Product examples in the hero; these do not represent bookable creator profiles.
export const HERO_EXPERIENCES = [
  {
    id: 'one-to-one',
    title: 'Platiquemos 1:1',
    description: 'Una conversación sobre lo que te interesa.',
    badge: 'Videollamada 1:1',
    icon: 'fa-video',
    image: '/hero-experiences/one-to-one.webp',
    alt: 'Una persona conversa por videollamada con una creadora desde su laptop.',
    action: 'Explorar Reserve',
    to: '/reserve',
  },
  {
    id: 'group-experience',
    title: 'Aprende y participa',
    description: 'Clases, talleres y eventos con tus creadores.',
    badge: 'Experiencias en grupo',
    icon: 'fa-people-group',
    image: '/hero-experiences/group-experience.webp',
    alt: 'Una creadora enseña a preparar pasta a dos participantes en una clase de cocina.',
    action: 'Ver experiencias',
    to: '/reserve',
  },
  {
    id: 'exclusive-content',
    title: 'Contenido exclusivo',
    description: 'Fotos y videos para su comunidad de suscriptores.',
    badge: 'Suscripción mensual',
    icon: 'fa-star',
    image: '/hero-experiences/exclusive-content.webp',
    alt: 'Una creadora con vestido lavanda y sombrero de playa junto al mar de agua cristalina.',
    action: 'Ver creadores',
    to: '/explore',
  },
  {
    id: 'your-proposal',
    title: 'Tu idea también cuenta',
    description: RESERVE_CALLS_ONLY ? 'Propón el tema, la fecha y tu presupuesto para una llamada 1:1.' : 'Proponla y el creador la convierte en experiencia.',
    badge: 'A tu medida',
    icon: 'fa-pen-to-square',
    image: '/hero-experiences/your-proposal.webp',
    alt: 'Una persona prepara su idea en una libreta junto a su laptop y un calendario.',
    action: 'Elegir creador',
    to: '/explore',
  },
];

// Fans read an invitation to find creators; creators keep the "bring your
// community" message, which is about them.
export const CATEGORIES = {
  titleLead: 'Encuentra a los creadores que sigues,',
  titleAccent: 'y a los que vas a seguir',
  subtitle: 'Entra a una categoría y conecta con ellos: síguelos, suscríbete o reserva una experiencia.',
  creator: {
    titleLead: 'Cada creador trae a su comunidad,',
    titleAccent: 'sea cual sea su contenido',
    subtitle: 'Entrenamientos, recetas, música, gaming o un poco de todo. Las categorías solo te ayudan a encontrarlos.',
  },
};

export const HOW = {
  titleLead: 'Elige cómo',
  titleAccent: 'conectar',
};

export const LIVE_NOW = {
  title: 'Está pasando ahora',
  subtitle: 'Creators con comunidad propia: suscríbete para sus Lives exclusivos o reserva un evento o una videollamada 1:1.',
  // Only with ENABLE_OPEN_LIVE (src/config/features.ts).
  openLiveSubtitle: 'Lives gratis con su comunidad. Entra, comenta y envía un regalo sin salir de la página.',
};

export const VIP = {
  titleLead: 'Propón tu',
  titleAccent: RESERVE_CALLS_ONLY ? 'llamada 1:1' : 'experiencia',
  subtitle: RESERVE_CALLS_ONLY ? 'Cuéntale desde su perfil de qué te gustaría hablar y propón una fecha y un presupuesto.' : 'Si tienes algo en mente que el creador todavía no ofrece, cuéntale tu idea desde su perfil.',
  cta: 'Elegir creador',
  steps: [
    { title: 'Cuéntale tu idea', description: RESERVE_CALLS_ONLY ? 'Describe el tema de la llamada e indica una fecha y un presupuesto.' : 'Describe la actividad e indica una fecha y un presupuesto.' },
    { title: 'Revisa su respuesta', description: 'El creador puede aceptar tu propuesta o sugerir cambios en la fecha, el precio o la duración.' },
    { title: 'Confirma y paga', description: 'Si el creador acepta y tú confirmas los detalles, puedes hacer el pago.' },
  ],
};

export const CREATOR_CTA = {
  title: 'Trae a tu comunidad, sea cual sea tu contenido.',
  subtitle: RESERVE_CALLS_ONLY ? `Sigue construyendo tu audiencia en TikTok, Instagram o YouTube. En ${BRAND.name} comparte publicaciones gratuitas, ofrece contenido por suscripción y recibe reservas de videollamadas 1:1 con tus precios.` : `Sigue construyendo tu audiencia en TikTok, Instagram o YouTube. En ${BRAND.name} monetizas a la parte de esa audiencia que quiere más acceso a ti: membresías, eventos y videollamadas 1:1 con tus precios.`,
  cta: 'Empezar como creador',
  memberCta: 'Ir a mi panel',
  // Short muted loop of a person creating their account on the phone. Until the
  // real clip is in public/creator-cta/, the photo below is shown instead.
  video: '',
  poster: '/creators/photos/valentina.jpg',
  // Example notifications on the panel (illustration only).
  notifications: [
    { title: 'Nueva reserva solicitada', text: 'Asesoría 1:1, sábado 16:00' },
  ],
};
