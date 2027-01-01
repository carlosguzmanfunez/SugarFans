import { attendanceLocation, attendanceError, inPerson, locationLabel, visibleAtLocation } from '../../lib/reserveLocation';
import { reserveOfferEnabled } from '../../lib/reserveOffer';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import ReserveModal from './ReserveModal';
import ReserveScheduleTime from './ReserveScheduleTime';
import ReserveAccessNotice, { useReserveAccess } from './ReserveAccessNotice';
import { EventFacts, ExperienceFacts, ExperienceTerms, PriceTag, ReserveNotice } from './ReserveBits';
import { bookLabel } from './ReserveExperienceCard';
import BookingCalendar from '../BookingCalendar';
import { backend } from '../../lib/backend';
import { money } from '../../lib/platform';
import { moderate } from '../../lib/moderation';
import {
  DEFAULT_AVAILABILITY,
  detailsOf,
  experienceAvailability,
  isEventExperience,
  needsApproval,
  reserveProductOf,
  seatsLeft,
  priceFor,
  typeOf,
  type Availability,
  type TakenSlot,
  type VipExperience,
} from '../../lib/vip';
import type { User } from '../../context/AuthContext';
import { rewardsApi, type ExperienceTicket } from '../../lib/rewards';
import { RESERVE_COPY, RESERVE_FLOW, RESERVE_RESPONSE_HOURS, isHomeService } from '../../config/reserve';
import { experienceCopy, reserveTypeName, RESERVE_READING } from '../../content/reserveCatalog';
import { useReserveLanguage } from './ReserveLanguageSelector';

interface Props {
  exp: VipExperience;
  user: User | null;
  // Opens straight on the booking step ("Solicitar"/"Reservar") instead of the details.
  startBooking?: boolean;
  onNeedLogin: () => void;
  onClose: () => void;
  // Reserve Event: seats already held.
  seatsTaken?: number;
  // Meta de experiencia: books with a ticket, choosing only day and time, at no charge.
  ticket?: ExperienceTicket;
}

// One experience, two steps: its full definition ("Ver detalles"), then day,
// time, participants and a note. Manual approval sends a request; automatic
// approval books it and leaves it waiting for payment.
const ReserveBookingDialog: React.FC<Props> = ({ exp, user, startBooking, onNeedLogin, onClose, seatsTaken = 0, ticket }) => {
  const d = detailsOf(exp);
  const access = useReserveAccess();
  const blocked = !!access.data.blockedUntil && new Date(access.data.blockedUntil).getTime() > Date.now();
  const type = typeOf(exp.type);
  const language = useReserveLanguage();
  const copy = experienceCopy(exp, language);
  const text = RESERVE_READING[language];
  // A Reserve Event has its own day and time: the fan books a seat, not a slot.
  const isEvent = isEventExperience(exp);
  const product = reserveProductOf(exp);
  const full = isEvent && seatsLeft(exp, seatsTaken) === 0;
  const approval = isEvent ? d.approval !== 'automatic' : needsApproval(exp);
  const isOwn = !!user?.creatorProfileId && user.creatorProfileId === exp.creatorProfileId;
  const subscribed = !!user?.subscriptions.some((s) => s.creatorId === exp.creatorProfileId);
  const price = priceFor(exp, subscribed);
  const [step, setStep] = useState<'details' | 'book' | 'done'>(startBooking && user && !isOwn ? 'book' : 'details');
  const [availability, setAvailability] = useState<Availability>(DEFAULT_AVAILABILITY);
  const [taken, setTaken] = useState<TakenSlot[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(true);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [participants, setParticipants] = useState(1);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [willAttend, setWillAttend] = useState(false);

  useEffect(() => {
    if (isEventExperience(exp)) {
      setDate(exp.details?.eventDate ?? '');
      setTime(exp.details?.eventTime ?? '');
      setLoadingSlots(false);
      return;
    }
    Promise.all([backend.getAvailability(exp.creatorProfileId), backend.takenSlots(exp.creatorProfileId)]).then(([a, t]) => {
      setAvailability(experienceAvailability(a, exp));
      setTaken(t);
      setLoadingSlots(false);
    }).catch(() => { setError('No pudimos comprobar los horarios. Cierra esta ventana y vuelve a intentarlo.'); setLoadingSlots(false); });
  }, [exp]);

  const begin = () => {
    if (!user) return onNeedLogin();
    setStep('book');
  };

  const submit = async () => {
    if (!user) return onNeedLogin();
    if (!visibleAtLocation(exp, attendanceLocation(user))) return setError(attendanceError);
    if (inPerson(d) && !willAttend) return setError('Confirma que asistirás presencialmente antes de reservar.');
    if (!date) return setError('Elige un día en el calendario');
    if (!time) return setError('Elige una hora disponible');
    const check = moderate(message, 'request', { homeAllowed: isHomeService(d.locationTypes ?? []) });
    if (!check.ok) return setError(check.error!);
    setSending(true);
    const result = ticket
      ? await rewardsApi.bookWithTicket(user, ticket.id, date, time, message.trim())
      : isEvent
      ? await backend.bookEventSeat(user, exp.id, message.trim(), exp.timeZone)
      : await backend.createBooking(user, { experienceId: exp.id, date, time, timeZone: availability.timeZone, message: message.trim(), participants });
    setSending(false);
    if (!result.ok) {
      setError(result.error || 'No se pudo enviar la reserva');
      backend.takenSlots(exp.creatorProfileId).then(setTaken).catch(() => setError('No pudimos comprobar los horarios. Cierra esta ventana y vuelve a intentarlo.'));
      return;
    }
    setError('');
    setStep('done');
  };

  const verb = bookLabel(exp, language);

  if (!reserveOfferEnabled(exp)) return (
    <ReserveModal title="Formato no disponible" onClose={onClose} size="md" testId="reserve-dialog">
      <p className="text-sm text-ink/80">Por ahora puedes reservar videollamadas 1:1. Este formato está apagado; las reservas anteriores se conservan en tu historial.</p>
    </ReserveModal>
  );

  if (step === 'done') {
    return (
      <ReserveModal title={isEvent ? (approval ? '¡Plaza solicitada!' : '¡Plaza reservada!') : approval ? '¡Solicitud enviada!' : '¡Reserva aceptada!'} onClose={onClose} size="md" testId="reserve-dialog">
        <div className="text-center">
          <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
            <i aria-hidden="true" className="fas fa-check text-xl"></i>
          </span>
          <p lang={copy.language} className="font-semibold text-ink">{copy.title}</p>
          <p className="mt-1 text-sm text-ink/70">
            <ReserveScheduleTime date={date} time={time} zone={isEvent ? exp.timeZone : availability.timeZone} />
          </p>
          <p className="mt-4 text-sm text-ink/70">
            {ticket
              ? approval
                ? `${exp.creatorName} revisará tu solicitud y tiene ${RESERVE_RESPONSE_HOURS} horas para responder. Si no puede, tu ticket sigue activo para otra fecha.`
                : 'Tu experiencia quedó confirmada con tu ticket. No pagas nada.'
              : approval
              ? `${exp.creatorName} revisará tu solicitud y tiene ${RESERVE_RESPONSE_HOURS} horas para responder. Te avisaremos cuando la vea y cuando responda. Si la acepta, pagas desde Mis reservas; si no responde a tiempo, se cierra sola y no se te cobra nada.`
              : 'Paga desde Mis reservas en un máximo de 15 minutos y siempre antes de que empiece la experiencia. Si no pagas a tiempo, el horario se libera automáticamente.'}
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button type="button" onClick={onClose} className="h-11 rounded-full border border-line px-6 text-sm font-semibold text-ink">Cerrar</button>
            <Link to="/profile" className="inline-flex h-11 items-center justify-center rounded-full bg-ink px-6 text-sm font-semibold text-white">Ver mis reservas</Link>
          </div>
        </div>
      </ReserveModal>
    );
  }

  return (
    <ReserveModal
      title={step === 'book' ? `${verb}: ${copy.title}` : copy.title}
      titleLanguage={copy.language}
      subtitle={<>{product === 'event' ? 'Reserve Event' : product === 'one-to-one' ? 'Reserve 1:1' : reserveTypeName(exp.type, language, type.name)} · con {exp.creatorName}</>}
      onClose={onClose}
      testId="reserve-dialog"
      footer={
        step === 'details' ? (
          <div className="flex items-center justify-between gap-3">
            <PriceTag exp={exp} />
            {!isOwn && (
              <button lang={language} type="button" onClick={begin} disabled={full} className="min-h-11 rounded-full bg-ink px-6 py-2 text-sm font-semibold text-white hover:bg-night-800 disabled:opacity-50">
                {full ? text.full : verb}
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <button type="button" onClick={() => setStep('details')} className="h-11 rounded-full border border-line px-5 text-sm font-semibold text-ink">
              Volver a los detalles
            </button>
            <button type="button" onClick={submit} disabled={sending || blocked || !!access.error || access.loading || (inPerson(d) && !willAttend)} className="h-11 rounded-full bg-gradient-to-r from-brand-600 to-iris-600 px-6 text-sm font-semibold text-white disabled:opacity-60">
              {ticket ? 'Reservar con mi ticket' : <>{isEvent ? (approval ? 'Solicitar plaza' : 'Reservar plaza') : approval ? 'Enviar solicitud' : 'Confirmar reserva'} · {money(price)}</>}
            </button>
          </div>
        )
      }
    >
      <ReserveAccessNotice showPolicy={false} />
      {step === 'details' ? (
        <div className="space-y-5">
          <p lang={copy.language} className="text-sm leading-relaxed text-ink/80" data-testid="experience-description">{copy.description}</p>
          {isEvent && <EventFacts exp={exp} seatsTaken={seatsTaken} />}
          <ExperienceFacts exp={exp} />
          <ExperienceTerms exp={exp} />
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" aria-label="Cómo funciona">
            {RESERVE_FLOW.slice(0, 5).map((s, i) => (
              <li key={s} className="flex items-center gap-2">
                {i > 0 && <i aria-hidden="true" className="fas fa-chevron-right text-[9px]"></i>}
                {s}
              </li>
            ))}
          </ol>
          <ReserveNotice kind={product === 'event' ? 'event' : product === 'one-to-one' ? 'oneToOne' : 'reserve'} />
        </div>
      ) : (
        <div className="space-y-5">
          {isEvent ? (
            <div className="rounded-2xl border border-line p-4">
              <p className="mb-2 text-sm font-semibold text-ink">Tu plaza</p>
              <EventFacts exp={exp} seatsTaken={seatsTaken} />
              <p className="mt-2 text-xs text-ink/70">Una plaza por fan. La fecha y la hora las fija el creador para todos los participantes.</p>
            </div>
          ) : (
          <div>
            <p className="mb-2 text-sm font-semibold text-ink">Elige día y hora</p>
            {loadingSlots ? (
              <p className="py-6 text-center text-sm text-muted">Cargando horarios…</p>
            ) : (
              <BookingCalendar
                availability={availability}
                taken={taken}
                creatorName={exp.creatorName}
                date={date}
                time={time}
                minNoticeHours={d.minNoticeHours}
                allowSameDay
                durationMinutes={exp.durationMinutes}
                onChange={(nd, nt) => { setDate(nd); setTime(nt); setError(''); }}
              />
            )}
          </div>
          )}
          {d.maxParticipants > 1 && !isEvent && !ticket && (
            <label className="block text-sm">
              <span className="font-semibold text-ink">Participantes</span>
              <select name="participants" value={participants} onChange={(e) => setParticipants(Number(e.target.value))} className="mt-1 block w-full rounded-xl border border-line px-3 py-2.5">
                {Array.from({ length: d.maxParticipants }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n === 1 ? 'Solo yo' : `${n} personas`}</option>
                ))}
              </select>
            </label>
          )}
          {inPerson(d) && <label className="flex items-start gap-2 rounded-xl border border-line p-3 text-sm text-ink">
            <input type="checkbox" checked={willAttend} onChange={(e) => setWillAttend(e.target.checked)} className="mt-1 h-4 w-4 shrink-0" />
            <span>Confirmo que asistiré presencialmente en {locationLabel(d)}. Esta experiencia requiere mi presencia.</span>
          </label>}
          <label className="block text-sm">
            <span className="font-semibold text-ink">Mensaje para {exp.creatorName.split(' ')[0]} (opcional)</span>
            <textarea
              name="message"
              rows={3}
              maxLength={500}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={(d.locationTypes ?? []).includes('fan-place') ? 'Qué te gustaría, tu nivel y, si lo quieres en tu lugar, la dirección o la zona (solo la ve el creador)' : 'Tema que te gustaría tratar, tu nivel, alguna pregunta…'}
              className="mt-1 block w-full rounded-xl border border-line px-3 py-2.5"
            />
          </label>
          {ticket ? (
          <div className="rounded-2xl bg-pink-50 p-4 text-sm" data-testid="ticket-summary">
            <div className="flex items-center justify-between">
              <span className="text-ink/70">Con tu ticket</span>
              <span className="text-lg font-bold text-ink">Sin costo</span>
            </div>
            <p className="mt-2 text-xs text-ink/70">
              {approval ? `${exp.creatorName} acepta o rechaza la fecha; si la rechaza, tu ticket sigue activo para elegir otra.` : 'Confirmación inmediata.'}
            </p>
          </div>
          ) : (
          <div className="rounded-2xl bg-gray-50 p-4 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-ink/70">Total</span>
              <span className="text-lg font-bold text-ink">{money(price)}</span>
            </div>
            {price !== exp.price && <p className="mt-1 text-xs text-iris-700">Incluye tu descuento de suscriptor ({d.subscriberDiscount}%).</p>}
            <p className="mt-2 text-xs text-ink/70">
              {approval ? `${exp.creatorName} acepta o rechaza tu solicitud. Solo pagas si la acepta; tendrás 2 horas para hacerlo. La solicitud pendiente no aparta el horario.` : 'Apartas este horario durante 15 minutos para completar el pago desde Mis reservas.'}
            </p>
          </div>
          )}
          {!ticket && <ReserveNotice kind="payments" />}
          {(d.modality??'virtual')==='virtual'&&<p className="text-xs text-ink/70">La sesión conserva su horario si llegas tarde por causas de tu lado. Mantén el celular desbloqueado y acepta cámara y micrófono al prepararla. <Link to="/legal?doc=cancellation" target="_blank" className="underline underline-offset-4">Condiciones de asistencia</Link></p>}
          {date && time && <div className="text-sm text-ink/80" aria-live="polite"><ReserveScheduleTime date={date} time={time} zone={isEvent ? exp.timeZone : availability.timeZone} /></div>}
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
          <p className="sr-only">{RESERVE_COPY.principle}</p>
        </div>
      )}
    </ReserveModal>
  );
};

export default ReserveBookingDialog;
