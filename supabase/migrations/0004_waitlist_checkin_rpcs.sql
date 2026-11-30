-- WEFOOTBALLIN' Waitlist Claim, Host QR Gate Check-in & Waitlist Cascade RPCs

create or replace function public.rpc_claim_waitlist_offer(
  p_offer_token text,
  p_idempotency_key uuid,
  p_ticket_code text,
  p_qr_hmac text,
  p_hold_ttl_mins int default 10
)
returns jsonb
language plpgsql
security definer
set search_path = public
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
security definer
set search_path = public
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
