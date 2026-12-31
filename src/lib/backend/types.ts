// Shared domain types and the contract every data backend implements.
import type { PlatformBackend } from './platformTypes';
import type { AppError, MediaUpload, ModerationItem, ModerationStatus, SocialBackend } from './socialTypes';
import type { GiftsBackend } from './giftTypes';
import type { RewardsBackend } from './rewardTypes';
import type { LiveBackend } from './liveTypes';
import type { SpecialBackend } from './specialTypes';
import type { ProspectsBackend } from './prospectTypes';
import type { SocialLinks } from '../creatorLinks';
import type { BunnyUsage, InfraUsage } from '../infraUsage';
import type { MonitorData, MonitorKey, MonitorNewKey, MonitorSnapshot } from '../adminMonitor';
import type { ReserveResponseLog } from '../reserveResponseReminders';
import type { FinanceBackend } from '../creatorFinance';
import type { ReserveLocation, AttendanceLocation } from '../reserveLocation';
import type { ApprovalMode, CancellationPolicyId, CreatorCategoryId, LocationType, PurposeId, ReserveModality } from '../../config/reserve';
export type * from './platformTypes';
export type * from './socialTypes';
export type * from './giftTypes';

// Two backends exist: Supabase (real, shared across devices) and a local
// browser-only one used when Supabase is not configured (dev, tests).

export type UserRole = 'fan' | 'creator' | 'admin';

// Optional, asked at sign-up and in Ajustes. Private (only the user and admins).
// 'male' gets the blue palette; 'female', 'unspecified' and no answer keep pink.
export type Gender = 'female' | 'male' | 'unspecified';
export const GENDERS: Gender[] = ['female', 'male', 'unspecified'];
export const isGender = (v: unknown): v is Gender => typeof v === 'string' && (GENDERS as string[]).includes(v);

// Sign-in buttons: Google, and Microsoft (Supabase calls it "azure").
export type SocialProvider = 'google' | 'azure';

export interface UserSettings {
  notifications: Record<string, boolean>;
  privacy: {
    profileVisible: boolean;
    showActivity: boolean;
    contentProtection: boolean;
  };
  twoFactor: boolean;
  category?: string;
  // A creator's social networks (handles only), shown on their profile.
  socials?: SocialLinks;
  reserveAttendance?: AttendanceLocation;
}

export interface Subscription {
  creatorId: string;
  price: number;
  since: string;
  // Set when the fan cancelled: access lasts until this date, then it ends.
  cancelAt?: string;
  // Set while a PayPal dispute on one of its charges is open: exclusive content
  // stays locked until it is resolved (the server enforces it).
  pausedAt?: string;
}

export interface CreatorPost {
  id: string;
  content: string;
  isLocked: boolean;
  createdAt: string;
  mediaPath?: string;
  mediaType?: MediaUpload['type'];
  // Set when an admin published it as a platform-run profile.
  creatorProfileId?: string;
  // Saved while the creator isn't verified yet; only they see it until then.
  isDraft?: boolean;
  // Its photo or video is waiting for moderation (or was rejected): only they see it.
  moderation?: ModerationStatus;
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  // Server-confirmed singleton owner. role is its selected inspection view.
  isOwner?: boolean;
  accountRole?: UserRole;
  // Cuenta doble (fan + creador), enabled by the owner: role is the side shown now.
  isDual?: boolean;
  // Opened Fans Reserve as an installed app at least once (any phone): no more install sheet.
  appInstalled?: boolean;
  avatar: string;
  cover?: string;
  bio?: string;
  isVerified?: boolean;
  subscriptionPrice?: number;
  followers?: number;
  following?: number;
  posts?: number;
  ageVerified?: boolean;
  createdAt: string;
  settings: UserSettings;
  subscriptions: Subscription[];
  // Links a creator account to its public creator profile / VIP experiences.
  creatorProfileId?: string;
  // A creator's own @usuario (fansreserve.com/@usuario); unique.
  username?: string;
  createdPosts: CreatorPost[];
  // How the user signs in: 'email' (password), 'google' or 'azure' (Microsoft).
  authProvider?: string;
  // False right after a Google/Microsoft sign-up, until the user picks fan or
  // creator and accepts the terms (18+).
  signupCompleted?: boolean;
  // ISO country code chosen at sign-up ('ZZ' = other), and the optional phone in
  // international format (+50499998888). Private: only the user and admins see them.
  country?: string;
  phone?: string;
  // Country of the identity document, set when a creator is verified. While set,
  // country always equals it and the person can't change it.
  idCountry?: string;
  gender?: Gender;
}

// Asked at sign-up besides name, email and password.
export interface SignupExtras {
  country?: string;
  phone?: string;
  gender?: Gender;
}

export interface AuthResult {
  ok: boolean;
  error?: string;
  // Extra information for the user (e.g. "check your inbox").
  notice?: string;
}

export interface Availability {
  days: number[]; // 0 = Sunday … 6 = Saturday
  hours: string[]; // "HH:00"
  // The creator's clock (IANA zone) the hours are in; missing = the viewer's.
  timeZone?: string;
}

export interface TakenSlot {
  date: string;
  time: string;
  timeZone?: string;
  durationMinutes?: number;
}

// pending: waiting for the creator · countered: the creator proposed other
// terms, waiting for the fan · accepted: waiting for the fan's payment ·
// confirmed: paid, confirmation email sent · rejected / cancelled: closed ·
// expired: nobody answered within RESERVE_RESPONSE_HOURS (nothing was charged).
// reschedule_requested, completed and disputed are reserved for the next phase
// (the database accepts them; "realizada" is derived from the date for now).
export type BookingStatus =
  | 'pending'
  | 'countered'
  | 'accepted'
  | 'confirmed'
  | 'rejected'
  | 'cancelled'
  | 'reschedule_requested'
  | 'completed'
  | 'disputed'
  | 'expired';

// Terms a creator proposes instead of the requested ones.
export interface CounterOffer {
  price: number;
  date: string;
  time: string;
  durationMinutes?: number;
  note: string;
  at: string;
}

// What a Reserve booking was for (vip_bookings.details). Empty on bookings made
// before Reserve: those are virtual, for one person.
export interface BookingDetails {
  sessionPolicyVersion?: string;
  refundRequest?: { id: string; state: string; reason: string; refundedTotal?:number;feeBalancePending?:number;feeReturned?:number;feeRetained?:number;serviceFee?:number };
  approvalRequired?: boolean;
  paymentExpiredAt?: string;
  country?: string;
  region?: string;
  attendance?: AttendanceLocation;
  // event = one seat in a Reserve Event (same day and time for every participant).
  kind?: 'experience' | 'custom' | 'event';
  typeId?: string;
  modality?: ReserveModality;
  purpose?: PurposeId;
  participants?: number;
  locationType?: LocationType;
  city?: string;
  venue?: string;
  // Price before a subscriber discount, and the discount applied.
  listPrice?: number;
  discountPercent?: number;
  counter?: CounterOffer;
  // Moderation flags for the creator's review (never blocking ones).
  flags?: string[];
  // Booked with a Meta de experiencia ticket (no payment), and the wheel's extra.
  ticketId?: string;
  ticketBonus?: string;
  // Cupos en vivo: the drop this slot belongs to and its place in the call order.
  liveDropId?: string;
  liveSlot?: number;
  // Cancellation (see src/lib/reserveCancellation.ts): who cancelled, and what came back.
  cancellation?: BookingCancellation;
  // The old free date change (withdrawn 2026-11-10): kept only to show the
  // history of bookings that already moved.
  rescheduled?: boolean;
  rescheduledFrom?: { date: string; time: string };
}

export interface BookingCancellation {
  reason?: string;
  refundChoice?: 'original' | 'credits';
  refundAmount?: number; // money sent back to the original method
  refundFee?: number; // PayPal collection fee kept on a voluntary cancellation
  refundServiceFee?: number; // 10% service fee kept on a voluntary cancellation 24 h+ before
  refundState?: 'pending' | 'completed';
  by: 'fan' | 'creator';
  at: string;
  paid: boolean;
  refundPercent?: number;
  refundCoins?: number;
  ticketBack?: boolean;
}

export type CancelResult = AuthResult & { refundCoins?: number; refundPercent?: number; refundState?: string; refundAmount?: number; refundFee?: number; refundServiceFee?: number };

export interface VipBooking {
  incomePolicyVersion?: string;
  rulesVersion?: number;
  paymentDueAt?: string;
  paymentChecking?: boolean;
  id: string;
  experienceId: string;
  creatorProfileId: string;
  title: string;
  creatorName: string;
  price: number;
  fanId: string;
  fanName: string;
  fanEmail: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:00
  message: string;
  status: BookingStatus;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  emailSentAt?: string;
  // Minutes of the experience (the live video session when it is virtual).
  durationMinutes?: number;
  details?: BookingDetails;
  // When the creator first saw the request (the fan sees "Vista").
  seenAt?: string;
  // Deadline to answer a pending request (creator) or a counter-offer (fan);
  // past it the booking becomes 'expired'.
  respondBy?: string;
  // Clock the date and time are in (IANA zone); missing = the viewer's.
  timeZone?: string;
}

// The creator, title and price come from the experience itself (server side).
export interface BookingInput {
  timeZone?: string;
  experienceId: string;
  date: string;
  time: string;
  message: string;
  participants?: number;
}

// "Solicitar experiencia personalizada": a structured proposal to a creator.
export interface CustomRequestInput {
  timeZone?: string;
  creatorProfileId: string;
  modality: ReserveModality;
  purpose: PurposeId;
  purposeNote: string;
  date: string;
  time: string;
  durationMinutes: number;
  participants: number;
  locationType: LocationType;
  city: string;
  venue: string;
  budget: number;
  message: string;
}

export interface CounterInput {
  price: number;
  date: string;
  time: string;
  durationMinutes?: number;
  note: string;
}

export type ReserveFormat = 'private' | 'event';

// The five original ids plus the Reserve catalogue (src/config/reserve.ts).
export type ExperienceType = string;

// How an experience is offered (vip_experiences.details). Experiences created
// before Reserve have none: they read as virtual, online, manual approval.
export interface ReserveDetails {
  // Hidden experience a Cupos en vivo drop books on (never listed).
  liveDrop?: boolean;
  country?: string;
  region?: string;
  // This experience's category, independent of its creator's profile category.
  // Absent on older experiences, which keep the profile category as a fallback.
  categoryId?: CreatorCategoryId;
  modality: ReserveModality;
  locationTypes: LocationType[];
  city?: string;
  venue?: string;
  includes: string[];
  excludes: string[];
  requirements: { verifiedFans: boolean; subscribersOnly: boolean; notes?: string };
  minNoticeHours: number;
  maxParticipants: number;
  approval: ApprovalMode;
  cancellationPolicy: CancellationPolicyId;
  conditions?: string;
  // Explicit subscriber perk: % off this experience.
  subscriberDiscount?: number;
  // Days (0–6) and hours this experience can be booked, within the creator's availability.
  days?: number[];
  hours?: string[];
  // 'event' = Reserve Event: a group experience on a fixed day and time where each fan
  // books one seat (maxParticipants = seats). Absent or 'private' = Reserve 1:1 or
  // another private experience, booked on the creator's calendar.
  format?: ReserveFormat;
  eventDate?: string; // YYYY-MM-DD, creator's local time
  eventTime?: string; // HH:MM
}

export interface VipExperienceInput {
  timeZone?: string;
  title: string;
  description: string;
  type: ExperienceType;
  price: number;
  // Minutes of the experience; undefined for delivered content without a session.
  durationMinutes?: number;
  image: string;
  active: boolean;
  details?: ReserveDetails;
}

export interface VipExperience extends VipExperienceInput {
  id: string;
  creatorProfileId: string;
  creatorName: string;
  createdAt: string;
  // Clock an event's date and time are in (IANA zone); missing = the viewer's.
  timeZone?: string;
}

export type ProfilePatch = Partial<Pick<User, 'name' | 'email' | 'avatar' | 'bio' | 'subscriptionPrice' | 'settings' | 'ageVerified' | 'country' | 'phone' | 'username' | 'gender'>>;

// Cupos en vivo (fansreserve.com/@usuario/ahora): today's 1:1 slots a creator opens
// during a live on another network. Times are ISO instants; `now` is the server's.
export interface LiveDrop {
  id: string;
  slots: number;
  minutes: number;
  price: number;
  opensAt: string;
  firstStartAt: string;
  timeZone: string;
  closed: boolean;
  left: number;
  nextStart?: string;
  // Every slot in order. Missing only while the database is on the older version.
  board?: LiveSlot[];
}
// free: can be reserved; held: someone is paying it (15 minutes); taken: paid, or the
// creator is busy at that time; past: its time arrived with nobody in it.
export type LiveSlotState = 'free' | 'held' | 'taken' | 'past';
export interface LiveSlot {
  n: number; // 1-based
  start: string; // ISO instant
  state: LiveSlotState;
}
export interface LiveSlotsStatus {
  creatorId: string;
  creatorName: string;
  now: string;
  drop?: LiveDrop;
  // The signed-in fan's slot in this drop (to pay, or already paid).
  mine?: { bookingId: string; status: BookingStatus; slot: number; date: string; time: string; paymentDueAt?: string; price: number };
}
export interface LiveSlotsInput {
  slots: number;
  minutes: number;
  price: number;
  opensIn: number; // minutes until fans can take them (0 = now)
  gap: number; // minutes from the opening to the first call
}

export interface Backend {
  mode: 'supabase' | 'local';
  // The signed-in session's token for the app's own server functions (null in the local store).
  accessToken(): Promise<string | null>;
  getCurrentUser(): Promise<User | null>;
  ownerSwitchView?(view: UserRole): Promise<AuthResult>;
  // Cuentas dobles: the personal code makes the account fan + creator; then switch sides.
  dualClaim?(code: string, view: UserRole): Promise<AuthResult>;
  dualSwitchView?(view: UserRole): Promise<AuthResult>;
  // Remembers on the account that the app is installed (stops the install sheet everywhere).
  markAppInstalled?(): Promise<void>;
  // Fires when the session or the signed-in user's data may have changed elsewhere.
  onChange(cb: () => void): () => void;
  login(email: string, password: string, remember: boolean): Promise<AuthResult>;
  register(name: string, email: string, password: string, role: UserRole, ref?: string, extras?: SignupExtras): Promise<AuthResult & { needsConfirmation?: boolean }>;
  // Leaves the site for the provider's sign-in page; comes back to `redirectTo`.
  signInWithProvider(provider: SocialProvider, redirectTo: string): Promise<AuthResult>;
  // Finishes a Google/Microsoft sign-up: account type, 18+ and terms.
  completeSocialSignup(role: UserRole, ref?: string, extras?: SignupExtras): Promise<AuthResult>;
  // "Hazte creador": a fan account becomes a creator account, keeping everything.
  becomeCreator(user: User): Promise<AuthResult>;
  logout(): Promise<void>;
  updateProfile(user: User, patch: ProfilePatch): Promise<AuthResult>;
  // Profile photo or cover photo, already shrunk to a JPEG by the browser. tag: the
  // cover's chosen band (profileImage.ts prepareCover), kept in the file name.
  setProfileImage(user: User, kind: 'avatar' | 'cover', image: Blob, tag?: string): Promise<AuthResult>;
  // Admins: uploads waiting for (or blocked by) moderation, and their decision.
  moderationQueue(): Promise<ModerationItem[]>;
  reviewMedia(bucket: ModerationItem['bucket'], path: string, approve: boolean, reason?: string): Promise<AuthResult>;
  // Admins: errors recorded in production, newest first.
  appErrors(): Promise<AppError[]>;
  // Admins: this month's use of each provider's plan ("Consumo" tab), and the plans
  // in use plus the share of income set aside for providers.
  infraUsage(): Promise<InfraUsage | null>;
  // Admins: Bunny Stream videos, storage, views and (with the account key) GB served and balance.
  bunnyUsage(): Promise<BunnyUsage | null>;
  // Admins: "Mano derecha" (hourly snapshots, daily ledger, 12 AM / 12 PM reports).
  monitor(): Promise<MonitorData>;
  // Admins: take a snapshot now ("Actualizar ahora"); at most one per minute.
  monitorRefresh(): Promise<MonitorSnapshot | null>;
  // Owner only: private keys for the phone control page (/control).
  monitorKeys(): Promise<MonitorKey[]>;
  monitorKeyCreate(label: string): Promise<MonitorNewKey>;
  monitorKeyRevoke(id: string): Promise<boolean>;
  finance: FinanceBackend;
  setInfraSettings(plans: InfraUsage['plans'], fundPct: number): Promise<AuthResult>;
  changePassword(user: User, current: string, next: string): Promise<AuthResult>;
  // `password` is ignored for Google/Microsoft accounts, which have none.
  deleteAccount(user: User, password: string): Promise<AuthResult>;
  // Removes a subscription at once (used when blocking a creator).
  setSubscription(user: User, creatorId: string, price: number, subscribed: boolean): Promise<AuthResult>;
  // Stops renewing; access lasts until the end of the paid month (returned as `until`).
  cancelSubscription(user: User, creatorId: string): Promise<AuthResult & { until?: string }>;
  // Emails a link to choose a new password (says nothing about whether the account exists).
  requestPasswordReset(email: string): Promise<AuthResult>;
  // Sets the new password from the emailed link (`token` is only used by the local store).
  resetPassword(password: string, token?: string): Promise<AuthResult>;
  // Admins can publish as a platform-run profile (asProfileId "m-…").
  addPost(user: User, content: string, isLocked: boolean, media?: MediaUpload, asProfileId?: string, submissionId?: string): Promise<AuthResult>;
  deletePost(user: User, postId: string): Promise<AuthResult>;
  listAccounts(): Promise<User[]>;

  getAvailability(creatorProfileId: string): Promise<Availability>;
  setAvailability(creatorProfileId: string, availability: Availability): Promise<AuthResult>;
  takenSlots(creatorProfileId: string): Promise<TakenSlot[]>;
  // Cupos en vivo. Status is public (null = no such creator); claim returns the booking to pay.
  liveSlotsStatus(username: string): Promise<LiveSlotsStatus | null>;
  liveSlotsOpen(user: User, input: LiveSlotsInput): Promise<AuthResult & { dropId?: string }>;
  liveSlotsClose(user: User, dropId: string): Promise<AuthResult>;
  // slot = the one the fan ticked on the board; without it, the next free one.
  liveSlotsClaim(user: User, dropId: string, slot?: number): Promise<AuthResult & { bookingId?: string }>;
  // The fan closed the payment without paying: their live slot goes back on the board
  // at once. Does nothing once a payment is under way or done.
  liveSlotsRelease(user: User, bookingId: string): Promise<AuthResult>;
  // Calls onChange whenever that creator's board changes (a slot held, paid, freed,
  // slots opened or closed) and onLive with whether the instant channel is working.
  // Returns how to stop listening.
  liveSlotsWatch(creatorId: string, onChange: () => void, onLive?: (live: boolean) => void): () => void;
  createBooking(user: User, input: BookingInput): Promise<AuthResult>;
  selectAttendanceLocation(user: User, location: ReserveLocation): Promise<AuthResult>;
  confirmBookingAttendance(user: User, bookingId: string): Promise<AuthResult>;
  // Reserve Event: one seat for the signed-in fan (day and time come from the event).
  bookEventSeat(user: User, experienceId: string, message: string, timeZone?: string): Promise<AuthResult>;
  // Seats already held per event (pending, accepted or confirmed), without who holds them.
  eventSeats(experienceIds: string[]): Promise<Record<string, number>>;
  // Creator accepts/rejects, fan cancels. Paying goes through payBooking.
  updateBooking(user: User, bookingId: string, next: BookingStatus): Promise<AuthResult>;
  // Reserve: a fan's structured custom request, the creator's counter-offer
  // (other price, date, time or duration, or a request for changes) and the fan's answer.
  requestCustomExperience(user: User, input: CustomRequestInput): Promise<AuthResult>;
  counterOffer(user: User, bookingId: string, input: CounterInput): Promise<AuthResult>;
  respondCounter(user: User, bookingId: string, accept: boolean): Promise<AuthResult>;
  // Charges an accepted booking to a saved payment method and confirms it.
  payBooking(user: User, bookingId: string, methodId: string): Promise<AuthResult>;
  // Pays an accepted booking with the fan's Créditos (all of it) and confirms it.
  payBookingWithCredits(user: User, bookingId: string): Promise<AuthResult>;
  // Cancels a booking (either side). After payment the fan gets Créditos back by
  // the single rule in src/lib/reserveCancellation.ts.
  cancelBooking(user: User, bookingId: string, choice?: import('../reserveControl').RefundChoice, reason?: import('../reserveControl').CancellationReason): Promise<CancelResult>;
  reserveAccess(user: User): Promise<import('../reserveControl').ReserveAccess>;
  reserveRefunds(user: User): Promise<import('../reserveControl').ReserveRefundRequest[]>;
  decideReserveRefund(user: User, id: string, decision: 'approve' | 'decline' | 'legal', note: string): Promise<AuthResult>;
  // Active experiences of every creator, plus the signed-in creator's inactive ones.
  listExperiences(): Promise<VipExperience[]>;
  saveExperience(user: User, input: VipExperienceInput, id?: string): Promise<AuthResult>;
  deleteExperience(user: User, id: string): Promise<AuthResult>;
  fanBookings(fanId: string): Promise<VipBooking[]>;
  // The creator opened their requests: the waiting ones count as seen.
  markBookingsSeen(user: User): Promise<void>;
  // The creator opened a reminder about a request still without answer (?reserveNudge=).
  openReserveNudge(id: string): Promise<void>;
  // Admins: reminders sent to creators about Reserve requests without answer.
  reserveResponseLog(days?: number): Promise<ReserveResponseLog>;
  // This device's Web Push subscription (phone alerts), tied to the signed-in person.
  savePushSubscription(sub: { endpoint: string; p256dh: string; auth: string }): Promise<AuthResult>;
  deletePushSubscription(endpoint: string): Promise<AuthResult>;
  creatorBookings(creatorProfileId: string): Promise<VipBooking[]>;

  // Verification, payments, payouts, reports and blocks (see platformTypes.ts).
  platform: PlatformBackend;
  // Likes, comments, uploads and live rooms (see socialTypes.ts).
  social: SocialBackend;
  // Terrones, gifts and gift perks (see giftTypes.ts).
  gifts: GiftsBackend;
  // Creator rewards: referral link, levels, monthly goals, featured (see rewardTypes.ts).
  rewards: RewardsBackend;
  // Special accounts: admin links with Reserve al neto and extra visibility (see specialTypes.ts).
  special: SpecialBackend;
  // Admins: creators the team invites to join ("Captar creadores", see prospectTypes.ts).
  prospects: ProspectsBackend;
  // Free Live state, the fans' bell and their notifications (see liveTypes.ts).
  live: LiveBackend;
  // Two-step sign-in with an authenticator app (Supabase only; absent in the local store).
  mfa?: MfaBackend;
}

export interface MfaStatus {
  // A verified authenticator app is turned on for this account.
  enabled: boolean;
  factorId: string | null;
  // This session still has to enter the code (the account has it on, the session doesn't).
  needsCode: boolean;
}

export interface MfaBackend {
  status(): Promise<MfaStatus>;
  // Starts turning it on: the QR (SVG) and the secret to scan or type into the app.
  enroll(): Promise<{ ok: true; factorId: string; qr: string; secret: string } | { ok: false; error: string }>;
  // The 6-digit code: finishes turning it on, or unlocks this session.
  // trustDevice: this device skips the code on later sign-ins for 30 days.
  verify(factorId: string, code: string, trustDevice?: boolean): Promise<AuthResult>;
  disable(factorId: string): Promise<AuthResult>;
  forgetDevices(): Promise<AuthResult>;
}
