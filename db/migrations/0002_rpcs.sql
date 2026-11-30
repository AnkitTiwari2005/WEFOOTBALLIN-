-- WEFOOTBALLIN' Atomic PL/pgSQL RPCs for Standalone / Prisma Postgres

create or replace function public.fn_pick_balanced_team(
  p_game_id uuid,
  p_position pitch_pos
)
returns team_side
language plpgsql
as $$
declare
  v_volt_total int;
  v_chalk_total int;
  v_volt_gk int;
  v_chalk_gk int;
begin
  select
    count(*) filter (where team = 'Volt'),
    count(*) filter (where team = 'Chalk'),
    count(*) filter (where team = 'Volt' and pos = 'GK'),
    count(*) filter (where team = 'Chalk' and pos = 'GK')
  into v_volt_total, v_chalk_total, v_volt_gk, v_chalk_gk
  from public.v_public_game_roster
  where game_id = p_game_id;

  if p_position = 'GK' then
    if v_volt_gk < v_chalk_gk then
      return 'Volt'::team_side;
    elsif v_chalk_gk < v_volt_gk then
      return 'Chalk'::team_side;
    end if;
  end if;

  if v_volt_total <= v_chalk_total then
    return 'Volt'::team_side;
  end if;
  return 'Chalk'::team_side;
end;
$$;

create or replace function public.fn_assign_booking_slots(
  p_booking_id uuid,
  p_game_id uuid,
  p_contact_name text,
  p_primary_pos pitch_pos,
  p_spots int,
  p_slots_json jsonb default '[]'::jsonb
)
returns void
language plpgsql
as $$
declare
  v_idx int;
  v_item jsonb;
  v_raw_name text;
  v_disp_name text;
  v_initials text;
  v_pos pitch_pos;
  v_team team_side;
  v_parts text[];
begin
  delete from public.booking_slots where booking_id = p_booking_id;

  for v_idx in 1..p_spots loop
    v_item := coalesce(p_slots_json -> (v_idx - 1), '{}'::jsonb);
    v_raw_name := nullif(trim(coalesce(v_item ->> 'name', '')), '');
    if v_raw_name is null then
      if v_idx = 1 then
        v_raw_name := trim(p_contact_name);
      else
        v_raw_name := split_part(trim(p_contact_name), ' ', 1) || ' +' || (v_idx - 1)::text;
      end if;
    end if;

    v_pos := coalesce(nullif(v_item ->> 'position', '')::pitch_pos, p_primary_pos);
    v_parts := regexp_split_to_array(v_raw_name, '\s+');
    if array_length(v_parts, 1) >= 2 then
      v_disp_name := v_parts[1] || ' ' || left(v_parts[2], 1) || '.';
      v_initials := upper(left(v_parts[1], 1) || left(v_parts[2], 1));
    else
      v_disp_name := v_parts[1];
      v_initials := upper(left(v_parts[1], 2));
    end if;

    v_team := public.fn_pick_balanced_team(p_game_id, v_pos);

    insert into public.booking_slots (
      booking_id, game_id, slot_index, player_display_name, initials, position, team, matches_count
    ) values (
      p_booking_id, p_game_id, v_idx, v_disp_name, v_initials, v_pos, v_team, 1
    );
  end loop;
end;
$$;

create or replace function public.fn_reap_and_count_occupied(p_game_id uuid)
returns int
language plpgsql
as $$
declare
  v_occupied int;
  v_rec record;
begin
  for v_rec in
    update public.bookings
       set status = 'EXPIRED'
     where game_id = p_game_id
       and status = 'HOLD'
       and hold_expires_at < now()
    returning id, user_id, wallet_used_inr
  loop
    update public.promo_redemptions
       set status = 'RELEASED'
     where booking_id = v_rec.id and status = 'HELD';

    if v_rec.wallet_used_inr > 0 and v_rec.user_id is not null then
      insert into public.wallet_transactions (user_id, amount_inr, reason, reference_type, reference_id, note)
      values (v_rec.user_id, v_rec.wallet_used_inr, 'BOOKING_SPEND_REVERT', 'booking', v_rec.id, 'Expired checkout hold revert');
    end if;
  end loop;

  select coalesce(sum(spots), 0)::int
    into v_occupied
    from public.bookings
   where game_id = p_game_id
     and (
       status in ('CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN')
       or (status = 'HOLD' and hold_expires_at >= now())
     );

  v_occupied := v_occupied + (
    select count(*)::int from public.booking_slots where game_id = p_game_id and booking_id is null
  );

  update public.games
     set reserved_count = least(capacity, v_occupied),
         updated_at = now()
   where id = p_game_id;

  return v_occupied;
end;
$$;

create or replace function public.rpc_create_booking_hold(
  p_idempotency_key uuid,
  p_game_id uuid,
  p_user_id uuid,
  p_contact_name text,
  p_contact_phone_e164 text,
  p_primary_pos pitch_pos,
  p_spots int,
  p_pay_method pay_method_type,
  p_ticket_code text,
  p_qr_hmac text,
  p_promo_code text default null,
  p_use_wallet boolean default false,
  p_slots_json jsonb default '[]'::jsonb,
  p_hold_ttl_mins int default 10
)
returns jsonb
language plpgsql
as $$
declare
  v_existing public.bookings%rowtype;
  v_game public.games%rowtype;
  v_venue_zone text;
  v_occupied int;
  v_available int;
  v_promo public.promo_codes%rowtype;
  v_promo_id uuid := null;
  v_prior_promo_uses int := 0;
  v_has_penalty_unlock boolean := false;
  v_subtotal int;
  v_discount int := 0;
  v_wallet_bal int := 0;
  v_wallet_used int := 0;
  v_total int;
  v_status booking_status;
  v_hold_exp timestamptz := null;
  v_booking_id uuid;
  v_active_turf_count int;
  v_strikes int := 0;
begin
  select * into v_existing from public.bookings where idempotency_key = p_idempotency_key;
  if found then
    return jsonb_build_object(
      'idempotent', true,
      'bookingId', v_existing.id,
      'ticketCode', v_existing.ticket_code,
      'status', v_existing.status,
      'totalInr', v_existing.total_inr,
      'subtotalInr', v_existing.subtotal_inr,
      'discountInr', v_existing.discount_inr,
      'walletUsedInr', v_existing.wallet_used_inr,
      'razorpayOrderId', v_existing.razorpay_order_id,
      'holdExpiresAt', v_existing.hold_expires_at
    );
  end if;

  select g.* into v_game from public.games g where g.id = p_game_id for update;
  if not found then
    raise exception 'WF404:Match not found' using errcode = 'P0002';
  end if;
  if v_game.status <> 'SCHEDULED' then
    raise exception 'WF409:This match is currently %', v_game.status;
  end if;
  if v_game.starts_at <= now() + interval '5 minutes' then
    raise exception 'WF409:Bookings close 5 minutes before kickoff';
  end if;

  select zone into v_venue_zone from public.venues where id = v_game.venue_id;

  v_occupied := public.fn_reap_and_count_occupied(p_game_id);
  v_available := v_game.capacity - v_occupied;
  if v_available < p_spots then
    raise exception 'WF409:Only % spot(s) left for this match', greatest(0, v_available);
  end if;

  if p_pay_method = 'turf' then
    if p_user_id is null then
      raise exception 'WF401:Sign in with WhatsApp OTP to book Pay at Turf';
    end if;
    if not v_game.allow_pay_at_turf then
      raise exception 'WF403:Pay at Turf is disabled for this match';
    end if;
    if v_game.starts_at <= now() + interval '2 hours' then
      raise exception 'WF409:Pay at Turf closes 2 hours before kickoff';
    end if;
    if v_available <= 2 then
      raise exception 'WF409:Final 2 spots require instant online UPI/Card confirmation';
    end if;

    select no_show_strikes into v_strikes from public.profiles where id = p_user_id;
    if coalesce(v_strikes, 0) >= 2 then
      raise exception 'WF403:Pay at Turf restricted due to prior no-shows. Please pay via UPI/Card.';
    end if;

    select count(*) into v_active_turf_count
      from public.bookings
     where status = 'RESERVED_TURF'
       and (user_id = p_user_id or contact_phone_e164 = p_contact_phone_e164);
    if v_active_turf_count >= 1 then
      raise exception 'WF409:You already have 1 active Pay at Turf reservation';
    end if;
  end if;

  v_subtotal := v_game.price_inr * p_spots;

  if nullif(trim(coalesce(p_promo_code, '')), '') is not null then
    select * into v_promo
      from public.promo_codes
     where upper(code) = upper(trim(p_promo_code))
       and is_active = true
     for update;

    if not found then
      raise exception 'WF400:Invalid or expired promo code';
    end if;
    if v_promo.starts_at > now() or (v_promo.expires_at is not null and v_promo.expires_at < now()) then
      raise exception 'WF400:This promo code has expired';
    end if;
    if v_promo.max_global_uses is not null and v_promo.used_count >= v_promo.max_global_uses then
      raise exception 'WF409:Promo code redemption cap reached';
    end if;
    if v_subtotal < v_promo.min_order_inr then
      raise exception 'WF400:Minimum order ₹% required for %', v_promo.min_order_inr, v_promo.code;
    end if;
    if v_promo.allowed_zones is not null and not (v_promo.allowed_zones ? v_venue_zone) then
      raise exception 'WF400:Promo code is not valid in %', v_venue_zone;
    end if;

    select count(*) into v_prior_promo_uses
      from public.promo_redemptions
     where promo_code_id = v_promo.id
       and status in ('HELD', 'APPLIED')
       and (phone_e164 = p_contact_phone_e164 or (p_user_id is not null and user_id = p_user_id));

    if v_prior_promo_uses >= v_promo.max_per_user then
      raise exception 'WF409:You have already used promo code %', v_promo.code;
    end if;

    if v_promo.requires_penalty_unlock then
      if p_user_id is null then
        raise exception 'WF401:Sign in to redeem your Penalty Shootout TOPBINS50 reward';
      end if;
      select exists (
        select 1 from public.penalty_unlocks
         where (user_id = p_user_id or phone_e164 = p_contact_phone_e164)
           and upper(promo_code) = upper(v_promo.code)
      ) into v_has_penalty_unlock;
      if not v_has_penalty_unlock then
        raise exception 'WF403:Score 4/5 or a 3-goal streak in the Penalty Box to unlock %', v_promo.code;
      end if;
    end if;

    if v_promo.discount_type = 'FLAT_INR' then
      v_discount := v_promo.value;
    else
      v_discount := round((v_subtotal * v_promo.value)::numeric / 100.0)::int;
      if v_promo.max_discount_inr is not null then
        v_discount := least(v_discount, v_promo.max_discount_inr);
      end if;
    end if;
    v_discount := least(v_discount, v_subtotal);
    v_promo_id := v_promo.id;
  end if;

  if p_use_wallet and p_user_id is not null then
    select coalesce(balance_inr, 0) into v_wallet_bal
      from public.v_user_wallet_balance
     where user_id = p_user_id;
    v_wallet_used := least(greatest(0, v_wallet_bal), greatest(0, v_subtotal - v_discount));
  end if;

  v_total := greatest(0, v_subtotal - v_discount - v_wallet_used);

  if p_pay_method = 'turf' then
    v_status := 'RESERVED_TURF';
  elsif v_total = 0 then
    v_status := 'CONFIRMED';
  else
    v_status := 'HOLD';
    v_hold_exp := now() + make_interval(mins => p_hold_ttl_mins);
  end if;

  insert into public.bookings (
    ticket_code, qr_hmac, game_id, user_id, contact_name, contact_phone_e164,
    primary_pos, requested_slots, spots, pay_method, status, subtotal_inr, discount_inr, wallet_used_inr,
    total_inr, promo_code_id, idempotency_key, hold_expires_at
  ) values (
    p_ticket_code, p_qr_hmac, p_game_id, p_user_id, trim(p_contact_name), p_contact_phone_e164,
    p_primary_pos, coalesce(p_slots_json, '[]'::jsonb), p_spots,
    case when v_total = 0 and p_pay_method <> 'turf' then 'credit' else p_pay_method end,
    v_status, v_subtotal, v_discount, v_wallet_used, v_total, v_promo_id, p_idempotency_key, v_hold_exp
  ) returning id into v_booking_id;

  if v_wallet_used > 0 then
    insert into public.wallet_transactions (user_id, amount_inr, reason, reference_type, reference_id, note)
    values (p_user_id, -v_wallet_used, 'BOOKING_SPEND', 'booking', v_booking_id, 'Applied to ' || p_ticket_code);
  end if;

  if v_promo_id is not null then
    insert into public.promo_redemptions (promo_code_id, booking_id, user_id, phone_e164, discount_inr, status)
    values (v_promo_id, v_booking_id, p_user_id, p_contact_phone_e164, v_discount,
      case when v_status in ('CONFIRMED', 'RESERVED_TURF') then 'APPLIED' else 'HELD' end);
    if v_status in ('CONFIRMED', 'RESERVED_TURF') then
      update public.promo_codes set used_count = used_count + 1 where id = v_promo_id;
    end if;
  end if;

  if v_status in ('CONFIRMED', 'RESERVED_TURF') then
    perform public.fn_assign_booking_slots(v_booking_id, p_game_id, p_contact_name, p_primary_pos, p_spots, p_slots_json);
  end if;

  update public.games
     set reserved_count = least(capacity, v_occupied + p_spots),
         updated_at = now()
   where id = p_game_id;

  return jsonb_build_object(
    'idempotent', false,
    'bookingId', v_booking_id,
    'ticketCode', p_ticket_code,
    'status', v_status,
    'totalInr', v_total,
    'subtotalInr', v_subtotal,
    'discountInr', v_discount,
    'walletUsedInr', v_wallet_used,
    'holdExpiresAt', v_hold_exp
  );
end;
$$;

create or replace function public.rpc_confirm_paid_booking(
  p_razorpay_order_id text,
  p_razorpay_payment_id text,
  p_slots_json jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
as $$
declare
  v_booking public.bookings%rowtype;
  v_game public.games%rowtype;
  v_occupied_others int;
  v_free int;
  v_refund_id uuid;
begin
  select * into v_booking from public.bookings where razorpay_order_id = p_razorpay_order_id for update;
  if not found then
    raise exception 'WF404:Order % not linked to any booking', p_razorpay_order_id;
  end if;

  if v_booking.status in ('CONFIRMED', 'CHECKED_IN') then
    return jsonb_build_object('outcome', 'ALREADY_CONFIRMED', 'bookingId', v_booking.id, 'ticketCode', v_booking.ticket_code);
  end if;

  if v_booking.status in ('OVERBOOKED_REFUNDED', 'REFUNDED', 'REFUND_PENDING') then
    return jsonb_build_object('outcome', 'ALREADY_HANDLED', 'bookingId', v_booking.id, 'status', v_booking.status);
  end if;

  select * into v_game from public.games where id = v_booking.game_id for update;

  update public.bookings
     set status = 'EXPIRED'
   where game_id = v_booking.game_id
     and id <> v_booking.id
     and status = 'HOLD'
     and hold_expires_at < now();

  select coalesce(sum(spots), 0)::int
    into v_occupied_others
    from public.bookings
   where game_id = v_booking.game_id
     and id <> v_booking.id
     and (status in ('CONFIRMED', 'RESERVED_TURF', 'CHECKED_IN') or (status = 'HOLD' and hold_expires_at >= now()));

  v_occupied_others := v_occupied_others + (
    select count(*)::int from public.booking_slots where game_id = v_booking.game_id and booking_id is null
  );

  v_free := v_game.capacity - v_occupied_others;

  if v_free >= v_booking.spots and v_game.status = 'SCHEDULED' then
    update public.bookings
       set status = 'CONFIRMED',
           razorpay_payment_id = p_razorpay_payment_id,
           hold_expires_at = null
     where id = v_booking.id;

    if v_booking.promo_code_id is not null then
      update public.promo_redemptions set status = 'APPLIED' where booking_id = v_booking.id;
      update public.promo_codes set used_count = used_count + 1 where id = v_booking.promo_code_id;
    end if;

    perform public.fn_assign_booking_slots(
      v_booking.id,
      v_booking.game_id,
      v_booking.contact_name,
      v_booking.primary_pos,
      v_booking.spots,
      coalesce(nullif(p_slots_json, '[]'::jsonb), v_booking.requested_slots)
    );

    update public.games
       set reserved_count = least(capacity, v_occupied_others + v_booking.spots),
           updated_at = now()
     where id = v_booking.game_id;

    return jsonb_build_object(
      'outcome', 'CONFIRMED',
      'bookingId', v_booking.id,
      'ticketCode', v_booking.ticket_code,
      'phone', v_booking.contact_phone_e164,
      'gameId', v_booking.game_id
    );
  end if;

  update public.bookings
     set status = 'OVERBOOKED_REFUNDED',
         razorpay_payment_id = p_razorpay_payment_id
   where id = v_booking.id;

  insert into public.refunds (booking_id, razorpay_payment_id, amount_inr, reason, status)
  values (v_booking.id, p_razorpay_payment_id, v_booking.total_inr, 'OVERBOOK_COMPENSATION', 'QUEUED')
  returning id into v_refund_id;

  if v_booking.user_id is not null then
    insert into public.wallet_transactions (user_id, amount_inr, reason, reference_type, reference_id, note)
    values (v_booking.user_id, 50, 'OVERBOOK_GOODWILL', 'booking', v_booking.id, 'Late UPI capture compensation');
  end if;

  return jsonb_build_object(
    'outcome', 'OVERBOOKED_REFUNDED',
    'bookingId', v_booking.id,
    'refundId', v_refund_id,
    'amountInr', v_booking.total_inr,
    'razorpayPaymentId', p_razorpay_payment_id,
    'phone', v_booking.contact_phone_e164
  );
end;
$$;

create or replace function public.rpc_cancel_booking_and_promote(
  p_ticket_code text,
  p_actor_user_id uuid,
  p_is_admin boolean default false,
  p_offer_token text default null
)
returns jsonb
language plpgsql
as $$
declare
  v_booking public.bookings%rowtype;
  v_game public.games%rowtype;
  v_hours_before numeric;
  v_refund_inr int := 0;
  v_refund_id uuid := null;
  v_free_spots int;
  v_waiter public.waitlist_entries%rowtype;
  v_offer_exp timestamptz;
begin
  select * into v_booking from public.bookings where ticket_code = p_ticket_code for update;
  if not found then
    raise exception 'WF404:Ticket not found';
  end if;
  if not p_is_admin and (v_booking.user_id is null or v_booking.user_id <> p_actor_user_id) then
    raise exception 'WF403:Not authorized to release this pass';
  end if;
  if v_booking.status not in ('CONFIRMED', 'RESERVED_TURF') then
    raise exception 'WF409:Pass cannot be released from status %', v_booking.status;
  end if;

  select * into v_game from public.games where id = v_booking.game_id for update;
  if not p_is_admin and v_game.starts_at <= now() then
    raise exception 'WF409:Cannot cancel after match kickoff';
  end if;

  v_hours_before := extract(epoch from (v_game.starts_at - now())) / 3600.0;

  if v_booking.pay_method in ('upi', 'card') and v_booking.total_inr > 0 then
    if p_is_admin or v_hours_before >= 6 then
      v_refund_inr := v_booking.total_inr;
    elsif v_hours_before >= 2 then
      v_refund_inr := round(v_booking.total_inr * 0.5)::int;
    else
      v_refund_inr := 0;
    end if;
  end if;

  update public.bookings
     set status = case when v_refund_inr > 0 then 'REFUND_PENDING'::booking_status else 'CANCELLED'::booking_status end,
         cancelled_at = now()
   where id = v_booking.id;

  delete from public.booking_slots where booking_id = v_booking.id;

  if v_booking.wallet_used_inr > 0 and v_booking.user_id is not null and (p_is_admin or v_hours_before >= 2) then
    insert into public.wallet_transactions (user_id, amount_inr, reason, reference_type, reference_id, note)
    values (v_booking.user_id, v_booking.wallet_used_inr, 'CANCEL_CREDIT', 'booking', v_booking.id, 'Refunded wallet credit from ' || p_ticket_code);
  end if;

  if v_booking.promo_code_id is not null then
    update public.promo_redemptions set status = 'RELEASED' where booking_id = v_booking.id;
  end if;

  if v_refund_inr > 0 and v_booking.razorpay_payment_id is not null then
    insert into public.refunds (booking_id, razorpay_payment_id, amount_inr, reason, status)
    values (v_booking.id, v_booking.razorpay_payment_id, v_refund_inr, 'USER_CANCEL', 'QUEUED')
    returning id into v_refund_id;
  end if;

  perform public.fn_reap_and_count_occupied(v_game.id);
  select capacity - reserved_count into v_free_spots from public.games where id = v_game.id;

  select * into v_waiter
    from public.waitlist_entries
   where game_id = v_game.id
     and status = 'WAITING'
     and spots_requested <= v_free_spots
   order by created_at asc
   limit 1
   for update skip locked;

  if found and p_offer_token is not null then
    v_offer_exp := least(now() + interval '20 minutes', v_game.starts_at - interval '10 minutes');
    if v_offer_exp > now() then
      update public.waitlist_entries
         set status = 'OFFERED',
             offer_token = p_offer_token,
             offer_expires_at = v_offer_exp
       where id = v_waiter.id;
    end if;
  end if;

  return jsonb_build_object(
    'bookingId', v_booking.id,
    'refundInr', v_refund_inr,
    'refundId', v_refund_id,
    'waitlistPromotedPhone', case when v_waiter.id is not null then v_waiter.phone_e164 else null end,
    'waitlistOfferToken', case when v_waiter.id is not null then p_offer_token else null end,
    'gameTitle', v_game.title
  );
end;
$$;

create or replace function public.rpc_claim_waitlist_offer(
  p_offer_token text,
  p_idempotency_key uuid,
  p_ticket_code text,
  p_qr_hmac text,
  p_hold_ttl_mins int default 10
)
returns jsonb
language plpgsql
as $$
declare
  v_waiter public.waitlist_entries%rowtype;
  v_result jsonb;
begin
  select * into v_waiter
    from public.waitlist_entries
   where offer_token = p_offer_token
   for update;

  if not found then
    raise exception 'WF404:Invalid waitlist offer link';
  end if;
  if v_waiter.status <> 'OFFERED' then
    raise exception 'WF409:This waitlist offer is already %', v_waiter.status;
  end if;
  if v_waiter.offer_expires_at < now() then
    update public.waitlist_entries set status = 'EXPIRED' where id = v_waiter.id;
    raise exception 'WF410:Your 20-minute claim window has expired';
  end if;

  v_result := public.rpc_create_booking_hold(
    p_idempotency_key := p_idempotency_key,
    p_game_id := v_waiter.game_id,
    p_user_id := v_waiter.user_id,
    p_contact_name := v_waiter.player_name,
    p_contact_phone_e164 := v_waiter.phone_e164,
    p_primary_pos := v_waiter.preferred_pos,
    p_spots := v_waiter.spots_requested,
    p_pay_method := 'upi'::pay_method_type,
    p_ticket_code := p_ticket_code,
    p_qr_hmac := p_qr_hmac,
    p_promo_code := null,
    p_use_wallet := false,
    p_slots_json := '[]'::jsonb,
    p_hold_ttl_mins := p_hold_ttl_mins
  );

  update public.waitlist_entries set status = 'CLAIMED' where id = v_waiter.id;
  return v_result;
end;
$$;

create or replace function public.rpc_checkin_slot(
  p_ticket_code text,
  p_game_id uuid,
  p_actor_id uuid,
  p_collected_inr int default 0,
  p_collected_mode text default null
)
returns jsonb
language plpgsql
as $$
declare
  v_booking public.bookings%rowtype;
  v_role user_role;
  v_host_id uuid;
begin
  select role into v_role from public.profiles where id = p_actor_id;
  select host_id into v_host_id from public.games where id = p_game_id;

  if v_role <> 'ops_admin' and (v_role <> 'host' or v_host_id <> p_actor_id) then
    raise exception 'WF403:Only assigned match hosts or ops admins can scan gate passes';
  end if;

  select * into v_booking from public.bookings where ticket_code = p_ticket_code for update;
  if not found then
    raise exception 'WF404:Unknown pass code %', p_ticket_code;
  end if;
  if v_booking.game_id <> p_game_id then
    raise exception 'WF409:Pass belongs to a different match';
  end if;
  if v_booking.status = 'CHECKED_IN' then
    return jsonb_build_object(
      'outcome', 'ALREADY_CHECKED_IN',
      'checkedInAt', v_booking.checked_in_at,
      'playerName', v_booking.contact_name,
      'spots', v_booking.spots
    );
  end if;
  if v_booking.status not in ('CONFIRMED', 'RESERVED_TURF') then
    raise exception 'WF409:Pass is % and cannot check in', v_booking.status;
  end if;

  if v_booking.status = 'RESERVED_TURF' and p_collected_inr < v_booking.total_inr then
    raise exception 'WF400:Collect ₹% at turf before checking in Pay-at-Turf booking', v_booking.total_inr;
  end if;

  update public.bookings
     set status = 'CHECKED_IN',
         checked_in_at = now(),
         checked_in_by = p_actor_id,
         turf_collected_inr = case when v_booking.status = 'RESERVED_TURF' then p_collected_inr else turf_collected_inr end,
         turf_collected_mode = case when v_booking.status = 'RESERVED_TURF' then coalesce(p_collected_mode, 'upi_qr') else turf_collected_mode end
   where id = v_booking.id;

  update public.booking_slots set checked_in = true where booking_id = v_booking.id;

  return jsonb_build_object(
    'outcome', 'CHECKED_IN',
    'bookingId', v_booking.id,
    'playerName', v_booking.contact_name,
    'spots', v_booking.spots,
    'paymentVerified', true
  );
end;
$$;
