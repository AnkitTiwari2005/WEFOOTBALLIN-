-- WEFOOTBALLIN' Standalone PostgreSQL Production Schema (Prisma Postgres Compatible)
-- Pure PostgreSQL 16+ with ACID constraints, append-only financial ledger, and session tables.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- ENUMS
-- ---------------------------------------------------------------------------
do $$ begin
  create type user_role as enum ('player', 'host', 'ops_admin');
exception when duplicate_object then null; end $$;

do $$ begin
  create type pitch_pos as enum ('GK', 'DEF', 'MID', 'FWD');
exception when duplicate_object then null; end $$;

do $$ begin
  create type team_side as enum ('Volt', 'Chalk');
exception when duplicate_object then null; end $$;

do $$ begin
  create type match_format as enum ('5v5', '6v6', '7v7', '9v9');
exception when duplicate_object then null; end $$;

do $$ begin
  create type skill_tier as enum ('Casual', 'Intermediate', 'Competitive', 'Women''s Only');
exception when duplicate_object then null; end $$;

do $$ begin
  create type game_status as enum (
    'SCHEDULED', 'IN_PROGRESS', 'COMPLETED',
    'RAIN_DELAYED', 'CANCELLED_RAIN', 'CANCELLED_OPS'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type pay_method_type as enum ('upi', 'card', 'turf', 'credit');
exception when duplicate_object then null; end $$;

do $$ begin
  create type booking_status as enum (
    'HOLD', 'CONFIRMED', 'RESERVED_TURF', 'EXPIRED',
    'CANCELLED', 'REFUND_PENDING', 'REFUNDED',
    'OVERBOOKED_REFUNDED', 'CHECKED_IN', 'NO_SHOW'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type waitlist_status as enum ('WAITING', 'OFFERED', 'CLAIMED', 'EXPIRED', 'CANCELLED');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- 1. PROFILES, SESSIONS, OTP & DOUBLE-ENTRY WALLET LEDGER
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  handle text unique,
  email text unique,
  phone_e164 text unique,
  phone_verified boolean not null default false,
  role user_role not null default 'player',
  preferred_zone text,
  preferred_pos pitch_pos not null default 'MID',
  legacy_matches_count int not null default 0 check (legacy_matches_count >= 0),
  no_show_strikes int not null default 0 check (no_show_strikes >= 0),
  whatsapp_opted_out boolean not null default false,
  best_penalty_streak int not null default 0 check (best_penalty_streak >= 0),
  penalty_goals int not null default 0 check (penalty_goals >= 0),
  penalty_shots int not null default 0 check (penalty_shots >= 0),
  host_bio_tag text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.auth_otps (
  id uuid primary key default gen_random_uuid(),
  phone_e164 text not null,
  code_hash text not null,
  attempts int not null default 0 check (attempts >= 0),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_auth_otps_phone on public.auth_otps(phone_e164, created_at desc);

create table if not exists public.user_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  token_hash text unique not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_sessions_user on public.user_sessions(user_id);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_inr int not null check (amount_inr <> 0),
  reason text not null check (reason in ('CANCEL_CREDIT', 'OVERBOOK_GOODWILL', 'BOOKING_SPEND', 'BOOKING_SPEND_REVERT', 'ADMIN_ADJ')),
  reference_type text,
  reference_id uuid,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists idx_wallet_user_created on public.wallet_transactions(user_id, created_at desc);

create or replace view public.v_user_wallet_balance as
select
  user_id,
  coalesce(sum(amount_inr), 0)::int as balance_inr
from public.wallet_transactions
group by user_id;

-- ---------------------------------------------------------------------------
-- 2. VENUES & PLATFORM SETTINGS
-- ---------------------------------------------------------------------------
create table if not exists public.venues (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  neighborhood text not null,
  zone text not null,
  address text not null,
  lat double precision not null,
  lng double precision not null,
  surface text not null,
  default_amenities jsonb not null default '[]'::jsonb,
  turf_partner_name text,
  turf_partner_phone text,
  hourly_rent_inr int not null default 0 check (hourly_rent_inr >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.platform_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 3. PROMO CODES
-- ---------------------------------------------------------------------------
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  discount_type text not null check (discount_type in ('FLAT_INR', 'PERCENT')),
  value int not null check (value > 0),
  min_order_inr int not null default 0 check (min_order_inr >= 0),
  max_discount_inr int,
  max_global_uses int,
  used_count int not null default 0 check (used_count >= 0),
  max_per_user int not null default 1 check (max_per_user >= 1),
  requires_penalty_unlock boolean not null default false,
  allowed_zones jsonb,
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 4. GAMES, BOOKINGS, SLOTS & WAITLISTS
-- ---------------------------------------------------------------------------
create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  venue_id uuid not null references public.venues(id),
  host_id uuid references public.profiles(id),
  host_display_name text not null,
  host_tag text not null default 'Verified Host',
  starts_at timestamptz not null,
  duration_mins int not null check (duration_mins between 30 and 180),
  format match_format not null,
  skill skill_tier not null,
  price_inr int not null check (price_inr >= 0),
  capacity int not null check (capacity between 6 and 26),
  reserved_count int not null default 0 check (reserved_count >= 0 and reserved_count <= capacity),
  status game_status not null default 'SCHEDULED',
  allow_pay_at_turf boolean not null default true,
  is_featured boolean not null default false,
  is_private boolean not null default false,
  private_code text unique,
  host_inquiry_id uuid,
  vibe_note text not null default '',
  amenities jsonb not null default '[]'::jsonb,
  highlight_video_url text,
  weather_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_games_upcoming on public.games(starts_at asc, status) where is_private = false;

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  ticket_code text unique not null,
  qr_hmac text not null,
  game_id uuid not null references public.games(id),
  user_id uuid references public.profiles(id),
  contact_name text not null,
  contact_phone_e164 text not null,
  primary_pos pitch_pos not null default 'MID',
  requested_slots jsonb not null default '[]'::jsonb,
  spots int not null check (spots between 1 and 3),
  pay_method pay_method_type not null,
  status booking_status not null,
  subtotal_inr int not null check (subtotal_inr >= 0),
  discount_inr int not null default 0 check (discount_inr >= 0),
  wallet_used_inr int not null default 0 check (wallet_used_inr >= 0),
  total_inr int not null check (total_inr >= 0),
  promo_code_id uuid references public.promo_codes(id),
  razorpay_order_id text unique,
  razorpay_payment_id text,
  idempotency_key uuid unique not null,
  hold_expires_at timestamptz,
  turf_collected_inr int not null default 0 check (turf_collected_inr >= 0),
  turf_collected_mode text check (turf_collected_mode in ('cash', 'upi_qr')),
  checked_in_at timestamptz,
  checked_in_by uuid references public.profiles(id),
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now()
);
create index if not exists idx_bookings_game_active on public.bookings(game_id, status)
  where status in ('HOLD', 'CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN');
create index if not exists idx_bookings_phone on public.bookings(contact_phone_e164, created_at desc);
create index if not exists idx_bookings_user on public.bookings(user_id, created_at desc);
create index if not exists idx_bookings_hold_exp on public.bookings(hold_expires_at) where status = 'HOLD';

create table if not exists public.booking_slots (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  slot_index int not null check (slot_index between 1 and 26),
  player_display_name text not null,
  initials text not null,
  position pitch_pos not null,
  team team_side not null,
  matches_count int not null default 1 check (matches_count >= 1),
  is_seed boolean not null default false,
  checked_in boolean not null default false,
  unique (booking_id, slot_index)
);
create index if not exists idx_slots_game on public.booking_slots(game_id);

create or replace view public.v_public_game_roster as
select
  bs.id,
  bs.game_id,
  bs.player_display_name as name,
  bs.initials,
  bs.position as pos,
  bs.team,
  bs.matches_count as matches
from public.booking_slots bs
left join public.bookings b on b.id = bs.booking_id
where bs.is_seed = true
   or b.status in ('CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN');

create table if not exists public.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid references public.profiles(id),
  player_name text not null,
  phone_e164 text not null,
  preferred_pos pitch_pos not null default 'MID',
  spots_requested int not null default 1 check (spots_requested between 1 and 3),
  status waitlist_status not null default 'WAITING',
  offer_token text unique,
  offer_expires_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_waitlist_unique_active on public.waitlist_entries(game_id, phone_e164)
  where status in ('WAITING', 'OFFERED');
create index if not exists idx_waitlist_queue on public.waitlist_entries(game_id, status, created_at asc);

-- ---------------------------------------------------------------------------
-- 5. PROMOS, PENALTY REWARDS & PAYMENT LEDGER
-- ---------------------------------------------------------------------------
create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid not null references public.promo_codes(id),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  user_id uuid references public.profiles(id),
  phone_e164 text not null,
  discount_inr int not null check (discount_inr >= 0),
  status text not null check (status in ('HELD', 'APPLIED', 'RELEASED')),
  created_at timestamptz not null default now(),
  unique (booking_id)
);
create index if not exists idx_promo_redemp_phone on public.promo_redemptions(promo_code_id, phone_e164) where status in ('HELD', 'APPLIED');

create table if not exists public.penalty_unlocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id),
  phone_e164 text,
  session_nonce text unique not null,
  round_goals int not null check (round_goals between 0 and 5),
  streak int not null check (streak >= 0),
  promo_code text not null default 'TOPBINS50',
  unlocked_at timestamptz not null default now()
);

create table if not exists public.payment_events (
  id text primary key,
  provider text not null default 'razorpay',
  event_type text not null,
  razorpay_order_id text,
  razorpay_payment_id text,
  payload jsonb not null,
  processing_status text not null default 'PROCESSED',
  processed_at timestamptz not null default now()
);

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id),
  razorpay_payment_id text,
  razorpay_refund_id text unique,
  amount_inr int not null check (amount_inr > 0),
  reason text not null check (reason in ('USER_CANCEL', 'OVERBOOK_COMPENSATION', 'RAIN_CANCEL', 'OPS_OVERRIDE')),
  status text not null check (status in ('QUEUED', 'INITIATED', 'PROCESSED', 'FAILED')),
  attempts int not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

-- ---------------------------------------------------------------------------
-- 6. HOST INQUIRIES, TOURNAMENTS, INVOICES, SETTLEMENTS & COMMUNITY
-- ---------------------------------------------------------------------------
create table if not exists public.host_inquiries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id),
  captain_name text,
  captain_phone_e164 text not null,
  zone text not null,
  format match_format not null,
  duration_mins int not null check (duration_mins in (60, 90, 120)),
  addons jsonb not null default '{}'::jsonb,
  preferred_date date,
  preferred_time_window text,
  need_community_fill boolean not null default false,
  estimated_total_inr int not null check (estimated_total_inr > 0),
  estimated_per_player_inr int not null check (estimated_per_player_inr > 0),
  status text not null check (status in ('NEW', 'CONTACTED', 'QUOTED', 'DEPOSIT_PAID', 'CONVERTED', 'CLOSED')) default 'NEW',
  converted_game_id uuid references public.games(id),
  ops_notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.tournaments (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  season text not null,
  tagline text not null,
  zone text not null,
  venue_id uuid references public.venues(id),
  venue_name text not null,
  format_label text not null,
  teams_count int not null check (teams_count > 0),
  entry_fee_inr int not null default 0,
  prize_pool_label text not null,
  status text not null,
  date_range_label text not null,
  allow_solo_draft boolean not null default false,
  gst_invoice_available boolean not null default false,
  perks jsonb not null default '[]'::jsonb,
  highlight_label text not null,
  highlight_value text not null,
  top_scorer_name text not null default '',
  top_scorer_team text not null default '',
  top_scorer_goals int not null default 0,
  sort_order int not null default 0
);

create table if not exists public.tournament_teams (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  name text not null,
  company_name text,
  captain_phone_e164 text,
  played int not null default 0,
  won int not null default 0,
  drawn int not null default 0,
  lost int not null default 0,
  gf int not null default 0,
  ga int not null default 0,
  pts int not null default 0,
  sort_pos int not null default 1
);

create table if not exists public.tournament_entries (
  id uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references public.tournaments(id) on delete cascade,
  entry_type text not null check (entry_type in ('SQUAD', 'FREE_AGENT')),
  team_name text not null,
  captain_phone_e164 text not null,
  captain_email text,
  company_name text,
  gstin text,
  preferred_pos pitch_pos,
  status text not null check (status in ('PENDING', 'APPROVED', 'PAID', 'WAITLISTED')) default 'PENDING',
  created_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_number text unique not null,
  reference_type text not null check (reference_type in ('tournament_entry', 'host_inquiry')),
  reference_id uuid not null,
  buyer_name text not null,
  buyer_gstin text,
  subtotal_inr int not null check (subtotal_inr >= 0),
  cgst_inr int not null default 0,
  sgst_inr int not null default 0,
  igst_inr int not null default 0,
  total_inr int not null check (total_inr >= 0),
  pdf_storage_path text,
  issued_at timestamptz not null default now()
);

create table if not exists public.host_turf_settlements (
  id uuid primary key default gen_random_uuid(),
  game_id uuid unique not null references public.games(id),
  gross_online_inr int not null default 0,
  gross_turf_cash_inr int not null default 0,
  turf_rent_inr int not null default 0,
  host_fee_inr int not null default 0,
  razorpay_fee_inr int not null default 0,
  net_platform_margin_inr int not null default 0,
  payout_status text not null check (payout_status in ('UNSETTLED', 'SCHEDULED', 'PAID')) default 'UNSETTLED',
  payout_reference text,
  settled_at timestamptz
);

create table if not exists public.match_player_stats (
  id uuid primary key default gen_random_uuid(),
  game_id uuid references public.games(id) on delete cascade,
  tournament_id uuid references public.tournaments(id) on delete cascade,
  player_id uuid not null references public.profiles(id) on delete cascade,
  goals int not null default 0 check (goals >= 0),
  clean_sheet boolean not null default false,
  rating numeric(3,1) check (rating between 1.0 and 10.0),
  is_mvp boolean not null default false,
  created_at timestamptz not null default now()
);

create or replace view public.v_season_leaderboard as
select
  p.id as player_id,
  p.full_name as name,
  coalesce(p.handle, '@' || lower(regexp_replace(split_part(p.full_name, ' ', 1), '[^a-zA-Z0-9]', '', 'g'))) as handle,
  coalesce(p.preferred_zone, 'South Delhi') as zone,
  p.preferred_pos as pos,
  coalesce(sum(s.goals), 0)::int as goals,
  coalesce(sum(case when s.clean_sheet then 1 else 0 end), 0)::int as clean_sheets,
  (p.legacy_matches_count + count(s.id))::int as appearances,
  coalesce(round(avg(s.rating), 1), 8.5)::numeric(3,1) as rating
from public.profiles p
left join public.match_player_stats s on s.player_id = p.id
where p.role in ('player', 'host', 'ops_admin')
group by p.id;

create table if not exists public.player_reviews (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  unique (game_id, user_id)
);

create table if not exists public.testimonials (
  id uuid primary key default gen_random_uuid(),
  quote text not null,
  author text not null,
  role_label text not null,
  zone text not null,
  is_featured boolean not null default true,
  sort_order int not null default 0
);

-- ---------------------------------------------------------------------------
-- 7. RELIABILITY OUTBOX & AUDIT LOGS
-- ---------------------------------------------------------------------------
create table if not exists public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  channel text not null check (channel in ('whatsapp', 'email')),
  event_type text not null,
  recipient text not null,
  payload jsonb not null,
  status text not null check (status in ('PENDING', 'SENDING', 'SENT', 'RETRYING', 'DEAD_LETTER')) default 'PENDING',
  attempts int not null default 0,
  next_retry_at timestamptz not null default now(),
  provider_used text,
  provider_message_id text,
  last_error text,
  dedupe_key text unique,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists idx_outbox_pending on public.notification_outbox(next_retry_at)
  where status in ('PENDING', 'RETRYING');

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid,
  actor_role text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
