import { COUNTRIES, countryName } from '../../config/countries';
import { RESERVE_CALLS_ONLY } from '../../config/features';
import { validReserveLocation } from '../../lib/reserveLocation';
import React, { useState } from 'react';
import { BRAND } from '../../config/brand';
import { backend } from '../../lib/backend';
import type { User } from '../../context/AuthContext';
import {
  EXPERIENCE_START_TIMES,
  WEEKDAYS,
  DEFAULT_EXPERIENCE_IMAGE,
  MIN_EXPERIENCE_PRICE,
  MAX_EXPERIENCE_PRICE,
  defaultDetails,
  experienceCategory,
  bookingWindow,
  canBeEvent,
  validateExperience,
  type Availability,
  type ReserveDetails,
  type VipExperience,
  type VipExperienceInput,
} from '../../lib/vip';
import {
  CANCELLATION_RULE,
  CREATOR_CATEGORIES,
  LOCATION_TYPES,
  MIN_NOTICE_OPTIONS,
  MAX_PARTICIPANTS,
  MIN_EVENT_SEATS,
  RESERVE_FORMATS,
  RESERVE_MODALITIES,
  SUBSCRIBER_DISCOUNTS,
  categoryFor,
  experienceTypeById,
  experienceTypesFor,
  isHomeService,
  locationsFor,
  modalitiesFor,
  noticeLabel,
  type CreatorCategory,
  type CreatorCategoryId,
  type ReserveModality,
} from '../../config/reserve';
import { moderate } from '../../lib/moderation';
import { ExperienceFacts, ExperienceTerms } from './ReserveBits';
import ReserveExperienceCard from './ReserveExperienceCard';
import ReserveTimeZoneSelector from './ReserveTimeZoneSelector';
import { viewerTimeZone, zoneCity } from '../../lib/timeZones';

interface Props {
  user: User;
  category: CreatorCategory;
  availability: Availability;
  editing?: VipExperience;
  onSaved: (text: string) => void;
  onCancel: () => void;
}

export const WIZARD_STEPS = [
  'Tipo de experiencia',
  'Nombre',
  'Descripción',
  'Modalidad',
  'Duración',
  'Precio',
  'Disponibilidad',
  'Ubicación',
  'Participantes',
  'Requisitos',
  'Aprobación',
  'Cancelación',
  'Vista previa',
  'Publicar',
] as const;

const field = 'mt-1 block w-full rounded-xl border border-line px-3 py-2.5 text-sm';
const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

// "Crear experiencia": the creator defines a Reserve step by step, choosing only
// among the options allowed by this experience's category. Choosing a category
// changes only the draft; the creator's profile is never updated here.
const ReserveExperienceWizard: React.FC<Props> = ({ user, category: profileCategory, availability, editing, onSaved, onCancel }) => {
  const initialType = editing ? experienceTypeById(editing.type) : experienceTypesFor(profileCategory)[0];
  const steps: number[] = RESERVE_CALLS_ONLY ? [1, 2, 4, 5, 6, 9, 11, 12, 13] : WIZARD_STEPS.map((_, i) => i);
  const [step, setStep] = useState(editing || RESERVE_CALLS_ONLY ? 1 : 0);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [input, setInput] = useState<VipExperienceInput & { details: ReserveDetails }>(() => {
    const base = editing ?? {
      title: '',
      description: '',
      type: initialType?.id ?? 'video-call',
      price: 0,
      durationMinutes: initialType?.minutes ? initialType.defaultMinutes : undefined,
      image: DEFAULT_EXPERIENCE_IMAGE,
      active: true,
    };
    return { ...base, timeZone: editing?.timeZone ?? availability.timeZone ?? viewerTimeZone(), details: { ...defaultDetails(), ...(editing?.details ?? {}), categoryId: editing?.details?.categoryId ?? profileCategory.id, ...(RESERVE_CALLS_ONLY ? { modality: 'virtual' as const, locationTypes: ['online' as const], maxParticipants: 1, approval: 'automatic' as const, format: undefined, eventDate: undefined, eventTime: undefined } : {}) } };
  });
  // The price as typed, so "0" → "25" doesn't become "025" and clearing the field works.
  const [priceText, setPriceText] = useState(String(input.price));

  const category = experienceCategory(input, profileCategory.id);
  const allowedTypes = experienceTypesFor(category);
  const type = experienceTypeById(input.type) ?? allowedTypes[0];
  const d = input.details;
  const set = (patch: Partial<VipExperienceInput>) => {
    setInput((x) => ({ ...x, ...patch }));
    setError('');
  };
  const setD = (patch: Partial<ReserveDetails>) => {
    setInput((x) => ({ ...x, details: { ...x.details, ...patch } }));
    setError('');
  };

  const pickType = (id: string, selectedCategory = category) => {
    const t = experienceTypeById(id)!;
    const modality: ReserveModality = modalitiesFor(selectedCategory, t)[0] ?? 'virtual';
    const locations = locationsFor(selectedCategory, t, modality);
    setInput((x) => ({
      ...x,
      type: id,
      durationMinutes: t.minutes ? t.defaultMinutes ?? t.minutes[0] : undefined,
      details: {
        ...x.details,
        categoryId: selectedCategory.id,
        modality,
        locationTypes: modality === 'virtual' ? ['online'] : locations.slice(0, 1),
        maxParticipants: Math.min(x.details.maxParticipants, t.maxParticipants),
        approval: t.alwaysManual ? 'manual' : x.details.approval,
        // Only some types can be a Reserve Event.
        ...(canBeEvent(id) ? {} : { format: undefined, eventDate: undefined, eventTime: undefined }),
      },
    }));
    setError('');
  };

  const isEvent = d.format === 'event';
  const pickFormat = (format: 'private' | 'event') =>
    setD(
      format === 'event'
        ? { format, maxParticipants: Math.max(d.maxParticipants, 10), eventTime: d.eventTime ?? '20:00' }
        : { format: undefined, eventDate: undefined, eventTime: undefined, maxParticipants: Math.min(d.maxParticipants, type?.maxParticipants ?? 1) }
    );

  const pickModality = (modality: ReserveModality) => {
    const locations = locationsFor(category, type, modality);
    setD({ modality, locationTypes: modality === 'virtual' ? ['online'] : locations.slice(0, 1) });
  };

  const switchCategory = (id: CreatorCategoryId) => {
    if (id === category.id) return;
    const selected = categoryFor(id);
    const first = experienceTypesFor(selected)[0];
    if (first) pickType(first.id, selected);
  };

  const typePrice = (raw: string) => {
    let v = raw.replace(',', '.').replace(/[^\d.]/g, '');
    const dot = v.indexOf('.');
    if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '').slice(0, 2);
    v = v.replace(/^0+(?=\d)/, '');
    if (v.startsWith('.')) v = `0${v}`;
    setPriceText(v);
    set({ price: v === '' ? NaN : Number(v) });
  };
  // Fans only confirm they're 18+ at sign-up and anyone registered can book, so an
  // experience never limits who books it; "Incluye / No incluye" left the wizard too.
  const current = (): VipExperienceInput => ({
    ...input,
    details: { ...d, includes: [], excludes: [], requirements: { verifiedFans: false, subscribersOnly: false, notes: d.requirements.notes } },
  });

  // What each step needs before moving on; "Cancelación" (the last editable step) runs the full validation.
  const stepError = (i: number): string | null => {
    const mod = (texts: Array<string | undefined>) => {
      const r = moderate(texts, 'experience');
      return r.ok ? null : r.error!;
    };
    if (i === 0 && !type) return 'Elige el tipo de experiencia';
    if (i === 1) return input.title.trim().length < 3 || input.title.trim().length > 80 ? 'El nombre debe tener entre 3 y 80 caracteres' : mod([input.title]);
    if (i === 2) return input.description.trim().length < 10 ? 'Describe la experiencia (mínimo 10 caracteres)' : mod([input.description]);
    if (i === 6 && isEvent && (!d.eventDate || !d.eventTime)) return 'Indica la fecha y la hora del evento';
    if (i === 6 && !isEvent && (d.days?.length === 0 || d.hours?.length === 0)) return 'Elige al menos un día y una hora';
    if (i === 5 && (!Number.isFinite(input.price) || input.price < MIN_EXPERIENCE_PRICE || input.price > MAX_EXPERIENCE_PRICE))
      return `El precio debe estar entre $${MIN_EXPERIENCE_PRICE} y $${MAX_EXPERIENCE_PRICE}`;
    if (i === 7 && d.modality !== 'virtual') {
      if (!validReserveLocation(d)) return 'Indica el país, el departamento o estado y la ciudad de la experiencia';
      if (!d.locationTypes.length || (d.city ?? '').trim().length < 2) return 'Elige el tipo de lugar e indica la ciudad';
      return mod([d.venue, d.city]);
    }
    if (i === 9) return mod([d.conditions]);
    if (i === 11) {
      const check = validateExperience(current(), category.id);
      return check.ok ? null : check.error!;
    }
    return null;
  };

  const next = () => {
    const e = stepError(step);
    if (e) return setError(e);
    setStep(steps[steps.indexOf(step) + 1]);
  };

  const publish = async () => {
    const final = current();
    const check = validateExperience(final, category.id);
    if (!check.ok) return setError(check.error!);
    setSaving(true);
    const result = await backend.saveExperience(user, final, editing?.id);
    setSaving(false);
    if (!result.ok) return setError(result.error || 'No se pudo guardar');
    onSaved(editing ? 'Experiencia actualizada.' : final.active ? 'Experiencia publicada.' : 'Experiencia guardada como oculta.');
  };

  const preview: VipExperience = { ...current(), id: editing?.id ?? 'preview', creatorProfileId: user.creatorProfileId ?? '', creatorName: user.name, createdAt: '' };
  const option = (active: boolean) =>
    `flex items-start gap-3 rounded-2xl border p-3 text-left transition ${active ? 'border-ink bg-ink/[0.03] ring-1 ring-ink' : 'border-line hover:border-ink/30'}`;

  return (
    <div className="rounded-2xl border border-line bg-white p-4 sm:p-6" data-testid="experience-form">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-700">{editing ? 'Editar experiencia' : 'Crear experiencia'} · {category.name}</p>
          <h3 className="mt-1 text-lg font-bold text-ink" data-testid="wizard-step">
            Paso {steps.indexOf(step) + 1} de {steps.length} · {WIZARD_STEPS[step]}
          </h3>
        </div>
        <button type="button" onClick={onCancel} className="text-sm font-medium text-ink/60 hover:text-ink">Cancelar</button>
      </div>
      <ol className="mb-5 flex gap-1" aria-label="Progreso">
        {steps.map((i, index) => (
          <li key={i} className="flex-1">
            <button
              type="button"
              aria-label={`Paso ${index + 1}: ${WIZARD_STEPS[i]}`}
              aria-current={i === step ? 'step' : undefined}
              disabled={!editing && i > step}
              onClick={() => setStep(i)}
              className={`block h-1.5 w-full rounded-full ${i <= step ? 'bg-brand-600' : 'bg-gray-200'} disabled:cursor-default`}
            ></button>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <div>
          <div className="mb-4">
            <p className="mb-2 text-sm font-semibold text-ink">Categoría de esta experiencia</p>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Categoría de esta experiencia" data-testid="wizard-categories">
              {CREATOR_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={c.id === category.id}
                  onClick={() => switchCategory(c.id)}
                  className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${c.id === category.id ? 'border-ink bg-ink text-white' : 'border-line text-ink/70 hover:border-ink/30'}`}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-muted">Solo clasifica esta experiencia. Tu perfil seguirá en {profileCategory.name}.</p>
          </div>
          <p className="mb-3 text-sm text-ink/70">Actividades permitidas para <strong>{category.name}</strong>:</p>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de experiencia" data-testid="allowed-types">
            {allowedTypes.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={input.type === t.id} onClick={() => pickType(t.id)} className={option(input.type === t.id)} data-type={t.id}>
                <i aria-hidden="true" className={`fas ${t.icon} mt-0.5 w-4 text-brand-600`}></i>
                <span>
                  <span className="block text-sm font-semibold text-ink">{t.name}</span>
                  <span className="block text-xs text-ink/60">{t.description}</span>
                  <span className="mt-1 block text-[11px] text-muted">{t.modalities.filter((m) => category.modalities.includes(m)).map((m) => RESERVE_MODALITIES[m].label).join(' · ')}</span>
                </span>
              </button>
            ))}
          </div>
          {category.contentLine && <p className="mt-3 rounded-xl bg-gray-50 p-3 text-xs text-ink/70"><i aria-hidden="true" className="fas fa-shield-halved mr-1.5"></i>{category.contentLine}</p>}
        </div>
      )}

      {step === 1 && (
        <label className="block text-sm">
          <span className="font-semibold text-ink">Nombre de la experiencia</span>
          <input name="expTitle" maxLength={80} value={input.title} onChange={(e) => set({ title: e.target.value })} placeholder={`Ej.: ${type?.name} con ${user.name.split(' ')[0]}`} className={field} />
          <span className="mt-1 block text-xs text-muted">Concreto y descriptivo: qué es, no a quién se conoce.</span>
        </label>
      )}

      {step === 2 && (
        <label className="block text-sm">
          <span className="font-semibold text-ink">Descripción</span>
          <textarea name="expDescription" rows={4} maxLength={600} value={input.description} onChange={(e) => set({ description: e.target.value })} placeholder="Qué pasa durante la experiencia, qué se lleva el fan y para quién es." className={field} />
        </label>
      )}

      {step === 3 && type && canBeEvent(type.id) && (
        <div className="mb-4">
          <p className="mb-2 text-sm font-semibold text-ink">Formato</p>
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Formato" data-testid="format-picker">
            {(['private', 'event'] as const).map((f) => (
              <button key={f} type="button" role="radio" aria-checked={(f === 'event') === isEvent} onClick={() => pickFormat(f)} className={option((f === 'event') === isEvent)}>
                <i aria-hidden="true" className={`fas ${RESERVE_FORMATS[f].icon} mt-0.5 text-brand-600`}></i>
                <span>
                  <span className="block text-sm font-semibold text-ink">{RESERVE_FORMATS[f].label}</span>
                  <span className="block text-xs text-ink/60">{RESERVE_FORMATS[f].description}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 3 && type && (
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Modalidad">
          {modalitiesFor(category, type).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={d.modality === m} onClick={() => pickModality(m)} className={option(d.modality === m)}>
              <i aria-hidden="true" className={`fas ${RESERVE_MODALITIES[m].icon} mt-0.5 text-brand-600`}></i>
              <span>
                <span className="block text-sm font-semibold text-ink">{RESERVE_MODALITIES[m].label}</span>
                <span className="block text-xs text-ink/60">{RESERVE_MODALITIES[m].description}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {step === 4 && type && (
        type.minutes ? (
          <label className="block text-sm">
            <span className="font-semibold text-ink">Duración (minutos)</span>
            <input name="expMinutes" type="number" min={type.minutes[0]} max={type.minutes[1]} step={5} value={input.durationMinutes ?? ''} onChange={(e) => set({ durationMinutes: Number(e.target.value) || undefined })} className={field} />
            <span className="mt-1 block text-xs text-muted">Entre {type.minutes[0]} y {type.minutes[1]} minutos para {type.name}.{d.modality === 'virtual' ? (isEvent ? ' Se hace en la sala del evento en Fans Reserve.' : ' Se hace en la Sala 1:1 de Fans Reserve.') : ''}</span>
          </label>
        ) : (
          <p className="rounded-xl bg-gray-50 p-3 text-sm text-ink/70"><i aria-hidden="true" className="fas fa-box-open mr-2"></i>{type.name} se entrega en la app; no tiene sesión en vivo.</p>
        )
      )}

      {step === 5 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="font-semibold text-ink">Precio (USD)</span>
            <input
              name="expPrice"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={priceText}
              onFocus={(e) => priceText === '0' && e.target.select()}
              onChange={(e) => typePrice(e.target.value)}
              className={field}
            />
            <span className="mt-1 block text-xs text-muted">Entre ${MIN_EXPERIENCE_PRICE} y ${MAX_EXPERIENCE_PRICE}.</span>
          </label>
          <div className="block text-sm sm:col-span-2" data-testid="discount-box">
            <label className="flex cursor-pointer items-center justify-between gap-3">
              <span className="font-semibold text-ink">Descuento para suscriptores</span>
              <input
                name="expDiscountOn"
                type="checkbox"
                role="switch"
                checked={!!d.subscriberDiscount}
                onChange={(e) => setD({ subscriberDiscount: e.target.checked ? 10 : undefined })}
                className="h-5 w-5"
              />
            </label>
            {d.subscriberDiscount ? (
              <>
                <select name="expDiscount" aria-label="Porcentaje de descuento" value={d.subscriberDiscount} onChange={(e) => setD({ subscriberDiscount: Number(e.target.value) || undefined })} className={field}>
                  {SUBSCRIBER_DISCOUNTS.filter((p) => p > 0).map((p) => <option key={p} value={p}>{p}%</option>)}
                </select>
                <p className="mt-1 text-xs text-muted" data-testid="discount-note">
                  Solo para tus suscriptores. El descuento sale de tu parte: la comisión de {BRAND.name} se calcula sobre el precio completo.
                </p>
              </>
            ) : (
              <span className="mt-1 block text-xs text-muted">Opcional. Si lo activas, tus suscriptores verán el precio rebajado; si no, nadie ve descuento.</span>
            )}
          </div>
        </div>
      )}

      {step === 6 && isEvent && (
        <div className="grid gap-3 sm:grid-cols-2" data-testid="event-schedule">
          <label className="block text-sm">
            <span className="font-semibold text-ink">Fecha del evento</span>
            <input name="eventDate" type="date" min={bookingWindow(new Date(), input.timeZone).min} max={bookingWindow(new Date(), input.timeZone).max} value={d.eventDate ?? ''} onChange={(e) => setD({ eventDate: e.target.value })} className={field} />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-ink">Hora</span>
            <input name="eventTime" type="time" step={900} value={d.eventTime ?? ''} onChange={(e) => setD({ eventTime: e.target.value })} className={field} />
          </label>
          <div className="sm:col-span-2"><ReserveTimeZoneSelector value={input.timeZone ?? ''} onChange={timeZone => set({ timeZone })} name="eventTimeZone" /></div>
          <p className="text-sm text-ink/70 sm:col-span-2">La fecha y la hora son las mismas para todos. Los fans también verán su hora local. Las plazas ya reservadas conservan su horario.</p>
        </div>
      )}

      {step === 6 && !isEvent && (
        <div className="space-y-4">
          <p className="text-sm text-ink/70">Elige cualquier día de la semana y cualquier hora del día. Empieza marcado con tus horarios generales.</p>
          <p className="text-sm text-ink/70">Hora de {zoneCity(availability.timeZone ?? input.timeZone)}. Puedes cambiar tu zona en Disponibilidad; las reservas anteriores conservan su hora acordada.</p>
          <label className="block text-sm sm:max-w-xs">
            <span className="font-semibold text-ink">Anticipación mínima</span>
            <select name="expNotice" value={d.minNoticeHours} onChange={(e) => setD({ minNoticeHours: Number(e.target.value) })} className={field}>
              {MIN_NOTICE_OPTIONS.map((h) => <option key={h} value={h}>{noticeLabel(h)}</option>)}
            </select>
            <span className="mt-1 block text-xs text-muted">Define cuánto tiempo necesitas para prepararte. Si eliges 1 hora, podrán reservar hoy los horarios que comiencen dentro de una hora o más.</span>
          </label>
          <div>
            <p className="mb-2 text-sm font-semibold text-ink">Días</p>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((w, i) => {
                const on = (d.days ?? availability.days).includes(i);
                return (
                  <button key={w} type="button" aria-pressed={on} onClick={() => setD({ days: toggle(d.days ?? availability.days, i) })} className={`h-10 w-12 rounded-xl border text-sm font-medium ${on ? 'border-ink bg-ink text-white' : 'border-line text-ink/70'}`}>
                    {w}
                  </button>
                );
              })}
            </div>
          </div>
          <div>
            <p className="mb-2 text-sm font-semibold text-ink">Horarios de inicio</p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
              {EXPERIENCE_START_TIMES.map((h) => {
                const on = (d.hours ?? availability.hours).includes(h);
                return (
                  <button key={h} type="button" aria-pressed={on} onClick={() => setD({ hours: toggle(d.hours ?? availability.hours, h) })} className={`h-10 rounded-xl border text-sm font-medium ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-line text-ink/70'}`}>
                    {h}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-muted">Marca cuándo puede comenzar cada reserva. Para sesiones de media hora puedes elegir, por ejemplo, 11:00, 11:30 y 12:00.</p>
          </div>
        </div>
      )}

      {step === 7 && (
        d.modality === 'virtual' ? (
          <p className="rounded-xl bg-gray-50 p-3 text-sm text-ink/70"><i aria-hidden="true" className="fas fa-video mr-2 text-brand-600"></i>{LOCATION_TYPES.online.label}: no hace falta ubicación.</p>
        ) : (
          <div className="space-y-3">
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-ink">Tipos de lugar permitidos</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {locationsFor(category, type, d.modality).map((l) => (
                  <label key={l} className={option(d.locationTypes.includes(l))}>
                    <input type="checkbox" className="mt-1" checked={d.locationTypes.includes(l)} onChange={() => {
                      const locationTypes = toggle(d.locationTypes, l);
                      setD(isHomeService(locationTypes) ? { locationTypes, approval: 'manual' } : { locationTypes });
                    }} />
                    <span>
                      <span className="block text-sm font-semibold text-ink">{LOCATION_TYPES[l].label}</span>
                      <span className="block text-xs text-ink/60">{LOCATION_TYPES[l].hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">
                {locationsFor(category, type, d.modality).some((l) => isHomeService([l]))
                  ? 'A domicilio solo para servicios profesionales: siempre apruebas cada solicitud y el fan te indica la dirección en su solicitud. Nunca hoteles ni lugares discretos.'
                  : 'Fans Reserve no ofrece domicilios, hoteles ni lugares privados o discretos como ubicación.'}
              </p>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm"><span className="font-semibold text-ink">País de la experiencia</span>
                <select name="expCountry" value={d.country ?? ''} onChange={(e) => setD({ country: e.target.value })} className={`${field} text-base`}>
                  <option value="">Selecciona un país</option>
                  {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{countryName(c.code, 'es', '')}</option>)}
                </select>
              </label>
              <label className="block text-sm"><span className="font-semibold text-ink">Departamento o estado</span>
                <input name="expRegion" maxLength={60} value={d.region ?? ''} onChange={(e) => setD({ region: e.target.value })} className={`${field} text-base`} />
              </label>
              <label className="block text-sm">
                <span className="font-semibold text-ink">Ciudad</span>
                <input name="expCity" maxLength={60} value={d.city ?? ''} onChange={(e) => setD({ city: e.target.value })} className={field} />
              </label>
              <label className="block text-sm">
                <span className="font-semibold text-ink">Venue (opcional)</span>
                <input name="expVenue" maxLength={80} value={d.venue ?? ''} onChange={(e) => setD({ venue: e.target.value })} placeholder="Nombre del venue o evento" className={field} />
              </label>
            </div>
          </div>
        )
      )}

      {step === 8 && type && isEvent && (
        <label className="block text-sm sm:max-w-xs">
          <span className="font-semibold text-ink">Plazas</span>
          <select name="expSeats" value={d.maxParticipants} onChange={(e) => setD({ maxParticipants: Number(e.target.value) })} className={field}>
            {Array.from({ length: MAX_PARTICIPANTS - MIN_EVENT_SEATS + 1 }, (_, i) => i + MIN_EVENT_SEATS).map((n) => <option key={n} value={n}>{n} plazas</option>)}
          </select>
          <span className="mt-1 block text-xs text-muted">Cada fan reserva y paga una plaza. El precio es por participante.</span>
        </label>
      )}

      {step === 8 && type && !isEvent && (
        <label className="block text-sm sm:max-w-xs">
          <span className="font-semibold text-ink">Número máximo de participantes</span>
          <select name="expParticipants" value={d.maxParticipants} onChange={(e) => setD({ maxParticipants: Number(e.target.value) })} className={field}>
            {Array.from({ length: type.maxParticipants }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n === 1 ? '1 (solo el fan)' : n}</option>)}
          </select>
        </label>
      )}

      {step === 9 && (
        <div className="space-y-4">
          <label className="block text-sm">
            <span className="font-semibold text-ink">Condiciones adicionales (opcional)</span>
            <textarea name="expConditions" rows={2} maxLength={400} value={d.conditions ?? ''} onChange={(e) => setD({ conditions: e.target.value })} placeholder="Ej.: llega 10 minutos antes; se requiere acreditación del evento." className={field} />
          </label>
        </div>
      )}

      {step === 10 && type && (
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Aprobación">
          {(['manual', 'automatic'] as const).map((a) => {
            const home = isHomeService(d.locationTypes);
            const locked = a === 'automatic' && (!!type.alwaysManual || home);
            return (
              <button key={a} type="button" role="radio" aria-checked={d.approval === a} disabled={locked} onClick={() => setD({ approval: a })} className={`${option(d.approval === a)} disabled:opacity-40`}>
                <i aria-hidden="true" className={`fas ${a === 'manual' ? 'fa-user-check' : 'fa-bolt'} mt-0.5 text-brand-600`}></i>
                <span>
                  <span className="block text-sm font-semibold text-ink">{a === 'manual' ? 'Apruebo cada solicitud' : 'Confirmación automática'}</span>
                  <span className="block text-xs text-ink/60">
                    {a === 'manual' ? 'El fan ve “Solicitar”. Tú aceptas, rechazas o envías una contraoferta.' : locked ? (home && !type.alwaysManual ? 'Las experiencias a domicilio siempre requieren tu aprobación.' : `${type.name} siempre requiere tu aprobación.`) : 'El fan ve “Reservar” y paga directamente en tus horarios.'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {step === 11 && (
        <div className="rounded-2xl border border-line bg-gray-50 p-4" data-testid="cancellation-rule">
          <p className="text-sm font-semibold text-ink">{CANCELLATION_RULE.label}</p>
          <p className="mt-1 text-xs text-ink/60">La misma para todas las experiencias. La devolución se solicita al medio original; los Créditos son opcionales.</p>
          <ul className="mt-3 space-y-1.5 text-sm text-ink/80">
            {CANCELLATION_RULE.bullets.map((x) => (
              <li key={x} className="flex gap-2"><i aria-hidden="true" className="fas fa-check mt-1 text-[11px] text-emerald-600"></i><span>{x}</span></li>
            ))}
          </ul>
        </div>
      )}

      {step === 12 && (
        <div className="space-y-4" data-testid="experience-preview">
          <p className="text-sm text-ink/70">Así verán los fans tu experiencia:</p>
          <div className="max-w-md">
            <ReserveExperienceCard exp={preview} onDetails={() => undefined} onBook={() => undefined} />
          </div>
          <ExperienceFacts exp={preview} />
          <ExperienceTerms exp={preview} />
        </div>
      )}

      {step === 13 && (
        <div className="space-y-3">
          <label className="flex items-center gap-3 text-sm text-ink">
            <input type="checkbox" checked={input.active} onChange={(e) => set({ active: e.target.checked })} />
            Visible para los fans en mi perfil y en Reserve
          </label>
          <p className="rounded-xl bg-gray-50 p-3 text-xs leading-relaxed text-ink/70">
            Al publicar confirmas que la experiencia coincide con su descripción, que cumple las políticas de Fans Reserve y las leyes aplicables, y que puedes rechazar cualquier solicitud.
          </p>
        </div>
      )}

      {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      <div className="mt-6 flex items-center justify-between gap-3">
        <button type="button" onClick={() => (step === steps[0] ? onCancel() : setStep(steps[steps.indexOf(step) - 1]))} className="h-11 rounded-full border border-line px-5 text-sm font-semibold text-ink">
          {step === steps[0] ? 'Cancelar' : 'Atrás'}
        </button>
        {step < WIZARD_STEPS.length - 1 ? (
          <button type="button" onClick={next} className="h-11 rounded-full bg-ink px-6 text-sm font-semibold text-white">Siguiente</button>
        ) : (
          <button type="button" onClick={publish} disabled={saving} className="h-11 rounded-full bg-gradient-to-r from-brand-600 to-iris-600 px-6 text-sm font-semibold text-white disabled:opacity-60">
            {editing ? 'Guardar cambios' : 'Publicar experiencia'}
          </button>
        )}
      </div>
    </div>
  );
};

export default ReserveExperienceWizard;
