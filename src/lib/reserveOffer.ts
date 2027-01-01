import { RESERVE_CALLS_ONLY } from '../config/features';

type Offer = {
  type: string;
  durationMinutes?: number;
  details?: { modality?: string; format?: string; maxParticipants?: number };
};

// Offer eligibility is separate from historical booking access and accounting.
export const isOneToOneOffer = (offer: Offer) =>
  offer.type === 'video-call' && !!offer.durationMinutes &&
  (offer.details?.modality ?? 'virtual') === 'virtual' &&
  offer.details?.format !== 'event' && (offer.details?.maxParticipants ?? 1) === 1;

export const reserveOfferEnabled = (offer: Offer) => !RESERVE_CALLS_ONLY || isOneToOneOffer(offer);
