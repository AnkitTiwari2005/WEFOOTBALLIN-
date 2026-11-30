-- WEFOOTBALLIN' Row-Level Security (RLS) & Strict PII Isolation
-- Rule: Public browsers NEVER query tables containing phone numbers, emails, GSTINs, or Razorpay IDs.

alter table public.profiles enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.venues enable row level security;
alter table public.platform_settings enable row level security;
alter table public.promo_codes enable row level security;
alter table public.games enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_slots enable row level security;
alter table public.waitlist_entries enable row level security;
alter table public.promo_redemptions enable row level security;
alter table public.penalty_unlocks enable row level security;
alter table public.payment_events enable row level security;
alter table public.refunds enable row level security;
alter table public.host_inquiries enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_teams enable row level security;
alter table public.tournament_entries enable row level security;
alter table public.invoices enable row level security;
alter table public.host_turf_settlements enable row level security;
alter table public.match_player_stats enable row level security;
alter table public.player_reviews enable row level security;
alter table public.testimonials enable row level security;
alter table public.notification_outbox enable row level security;
alter table public.audit_logs enable row level security;

-- Helper function checking current authenticated user's role safely
create or replace function public.current_user_role()
returns user_role
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'player'::user_role);
$$;

-- ---------------------------------------------------------------------------
-- PUBLIC READABLE TABLES (ZERO PII)
-- ---------------------------------------------------------------------------
drop policy if exists "public_read_venues" on public.venues;
create policy "public_read_venues" on public.venues
  for select using (is_active = true);

-- Revoke turf_partner_phone from anon/authenticated column access!
revoke select (turf_partner_phone) on public.venues from anon, authenticated;

drop policy if exists "public_read_platform_settings" on public.platform_settings;
create policy "public_read_platform_settings" on public.platform_settings
  for select using (true);

drop policy if exists "public_read_games" on public.games;
create policy "public_read_games" on public.games
  for select using (is_private = false);

drop policy if exists "public_read_tournaments" on public.tournaments;
create policy "public_read_tournaments" on public.tournaments
  for select using (true);

drop policy if exists "public_read_tournament_teams" on public.tournament_teams;
create policy "public_read_tournament_teams" on public.tournament_teams
  for select using (true);
revoke select (captain_phone_e164) on public.tournament_teams from anon, authenticated;

drop policy if exists "public_read_testimonials" on public.testimonials;
create policy "public_read_testimonials" on public.testimonials
  for select using (is_featured = true);

drop policy if exists "public_read_reviews" on public.player_reviews;
create policy "public_read_reviews" on public.player_reviews
  for select using (true);

drop policy if exists "public_read_slots" on public.booking_slots;
create policy "public_read_slots" on public.booking_slots
  for select using (
    is_seed = true
    or exists (
      select 1 from public.bookings b
      where b.id = booking_slots.booking_id
        and b.status in ('CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN')
    )
  );

-- ---------------------------------------------------------------------------
-- USER-SCOPED POLICIES
-- ---------------------------------------------------------------------------
drop policy if exists "users_read_own_profile" on public.profiles;
create policy "users_read_own_profile" on public.profiles
  for select using (auth.uid() = id or public.current_user_role() in ('host', 'ops_admin'));

drop policy if exists "users_update_own_profile" on public.profiles;
create policy "users_update_own_profile" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);

drop policy if exists "users_read_own_wallet" on public.wallet_transactions;
create policy "users_read_own_wallet" on public.wallet_transactions
  for select using (auth.uid() = user_id or public.current_user_role() = 'ops_admin');

drop policy if exists "users_read_own_bookings" on public.bookings;
create policy "users_read_own_bookings" on public.bookings
  for select using (
    auth.uid() = user_id
    or public.current_user_role() = 'ops_admin'
    or (
      public.current_user_role() = 'host'
      and exists (select 1 from public.games g where g.id = bookings.game_id and g.host_id = auth.uid())
    )
  );

drop policy if exists "users_read_own_waitlist" on public.waitlist_entries;
create policy "users_read_own_waitlist" on public.waitlist_entries
  for select using (auth.uid() = user_id or public.current_user_role() = 'ops_admin');

drop policy if exists "users_insert_own_review" on public.player_reviews;
create policy "users_insert_own_review" on public.player_reviews
  for insert with check (auth.uid() = user_id);

-- Internal / Ops-only tables have zero anon/authenticated policies -> accessible ONLY via service_role RPCs & server API routes:
-- promo_codes, promo_redemptions, penalty_unlocks, payment_events, refunds,
-- host_inquiries, tournament_entries, invoices, host_turf_settlements, notification_outbox, audit_logs.

-- Grant safe views to anon/authenticated
grant select on public.v_public_game_roster to anon, authenticated;
grant select on public.v_season_leaderboard to anon, authenticated;
grant select on public.v_user_wallet_balance to authenticated;
