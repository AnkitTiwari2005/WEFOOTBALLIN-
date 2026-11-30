-- WEFOOTBALLIN' Idempotent Seed Script
-- Seeds NCR venues, dynamic upcoming pickup matches, seeded rosters, tournaments, promos, and testimonials.

-- 1. Platform Settings
insert into public.platform_settings (key, value) values
  ('pitch_weather_status', '{"state": "dry", "label": "All Pitches Dry", "alertBanner": null}'::jsonb),
  ('active_season', '{"name": "Season 04", "label": "SEASON 04 LIVE · DELHI NCR"}'::jsonb),
  ('weather_telemetry', '{"tempC": 21, "condition": "CLEAR NIGHT", "surfaceLabel": "FIFA PRO TURF"}'::jsonb),
  ('legacy_totals', '{"gamesPerMonth": "120+", "verifiedPlayers": "2,400+", "floodlitTurfs": 18, "avgRating": "4.9"}'::jsonb),
  ('cancellation_policy', '{"fullRefundHours": 6, "partialRefundHours": 2, "partialRefundPct": 50, "holdTtlMins": 10}'::jsonb),
  ('host_pricing_matrix', '{
    "formats": {
      "5v5": {"players": 10, "basePerHr": 2800},
      "6v6": {"players": 12, "basePerHr": 3200},
      "7v7": {"players": 14, "basePerHr": 3900},
      "9v9": {"players": 18, "basePerHr": 5200}
    },
    "addons": {"film": 600, "ref": 500, "drinks": 350}
  }'::jsonb)
on conflict (key) do update set value = excluded.value, updated_at = now();

-- 2. Promo Codes
insert into public.promo_codes (
  code, discount_type, value, min_order_inr, max_per_user, requires_penalty_unlock, is_active
) values (
  'TOPBINS50', 'FLAT_INR', 50, 199, 1, true, true
)
on conflict (code) do nothing;

-- 3. Delhi NCR Venues
insert into public.venues (slug, name, neighborhood, zone, address, lat, lng, surface, default_amenities, hourly_rent_inr) values
  ('saket-sports-complex', 'Saket Sports Complex · Turf A', 'Saket', 'South Delhi', 'Saket District Centre, New Delhi 110017', 28.5245, 77.2066, 'FIFA Pro 50mm Turf', '["Floodlights","Match Bibs","Chilled Water","Free Parking"]'::jsonb, 2200),
  ('galleria-roof-arena', 'Galleria Roof Arena · DLF Phase 4', 'DLF Phase 4', 'Gurgaon', 'Galleria Market Rooftop, DLF Phase IV, Gurugram 122009', 28.4675, 77.0819, 'Shock-Absorb Cage Turf', '["Skyline View","Music System","Bibs & Balls","Lockers"]'::jsonb, 2000),
  ('vasant-kunj-arena', 'Vasant Kunj Sports Arena · Pitch 2', 'Vasant Kunj', 'South Delhi', 'Sector B Pocket 1, Vasant Kunj, New Delhi 110070', 28.5293, 77.1537, 'Pro Hybrid Turf', '["Dedicated Ref","Electrolytes","Match Stats","Parking"]'::jsonb, 2100),
  ('southpoint-chhatarpur', 'Southpoint Turf Club · North Pitch', 'Chhatarpur', 'South Delhi', '100 Feet Rd, Chhatarpur, New Delhi 110074', 28.4963, 77.1855, '60mm Cushioned Turf', '["HD Highlights","Referee","Chilled Water","Cafe Lounge"]'::jsonb, 3200),
  ('noida-104-hub', 'Sector 104 Kickoff Hub · Court 1', 'Sector 104', 'Noida', 'Hazipur, Sector 104, Noida 201304', 28.5355, 77.3672, 'FIFA Quality Turf', '["Beginner Friendly","Bibs & Balls","Metro Nearby","Water"]'::jsonb, 1700),
  ('cyberhub-skyturf', 'CyberHub SkyTurf · DLF Phase 2', 'DLF Phase 2', 'Gurgaon', 'DLF CyberHub Terrace, Gurugram 122002', 28.4950, 77.0895, 'Soft-Touch Cushion Turf', '["Women Only","Coach Warmup","Refreshments","Changing Room"]'::jsonb, 2000),
  ('siri-fort-turf', 'Siri Fort Sports Turf · South', 'Hauz Khas', 'South Delhi', 'August Kranti Marg, Siri Institutional Area, New Delhi 110049', 28.5503, 77.2156, 'FIFA Pro 50mm Turf', '["Floodlights","Match Referee","GPS Vests","Water"]'::jsonb, 2400),
  ('west-turf-punjabi-bagh', 'West Turf Arena · Punjabi Bagh', 'Punjabi Bagh', 'West Delhi', 'Club Rd, West Punjabi Bagh, New Delhi 110026', 28.6692, 77.1311, '45mm Multi-Sport Turf', '["All Levels","Free Bibs","Parking","Cold Drinks"]'::jsonb, 1600)
on conflict (slug) do nothing;

-- 4. Upcoming Games (relative to IST midnight + offset so seed never goes stale)
with
  ist_today as (select ((now() at time zone 'Asia/Kolkata')::date::timestamp at time zone 'Asia/Kolkata') as base),
  v as (select slug, id from public.venues)
insert into public.games (
  slug, title, venue_id, host_display_name, host_tag, starts_at, duration_mins, format, skill, price_inr, capacity, reserved_count, is_featured, vibe_note, amenities
)
values
  (
    'saket-floodlight-7v7', 'Friday Floodlight 7v7',
    (select id from v where slug='saket-sports-complex'), 'Kabir Verma', 'Verified Host · 142 games',
    (select base + interval '20 hours 30 minutes' from ist_today), 90, '7v7', 'Intermediate', 399, 14, 11, true,
    'Balanced squads drafted 10 mins pre-kickoff. High tempo, zero slide tackles.',
    '["Floodlights","Match Bibs","Chilled Water","Free Parking"]'::jsonb
  ),
  (
    'galleria-rooftop-5v5', 'Skyline Rooftop Cage 5v5',
    (select id from v where slug='galleria-roof-arena'), 'Meera Kapoor', 'Verified Host · 86 games',
    (select base + interval '21 hours 30 minutes' from ist_today), 60, '5v5', 'Casual', 449, 10, 8, false,
    'Fast 5-minute winner-stays rotations. Perfect post-work sweat session.',
    '["Skyline View","Music System","Bibs & Balls","Lockers"]'::jsonb
  ),
  (
    'vasant-kunj-dawn-7v7', 'Dawn Patrol Competitive 7v7',
    (select id from v where slug='vasant-kunj-arena'), 'Reyansh Gill', 'Verified Host · 190 games',
    (select base + interval '1 day 7 hours' from ist_today), 90, '7v7', 'Competitive', 349, 14, 14, false,
    'Full-intensity 90-minute match with rolling subs and dedicated match official.',
    '["Dedicated Ref","Electrolytes","Match Stats","Parking"]'::jsonb
  ),
  (
    'chhatarpur-bigpitch-9v9', 'Chhatarpur Under Lights 9v9',
    (select id from v where slug='southpoint-chhatarpur'), 'Kabir Verma', 'Verified Host · 142 games',
    (select base + interval '1 day 20 hours' from ist_today), 90, '9v9', 'Intermediate', 499, 18, 14, false,
    'Wide wings, full offside-free flow, and 4K tripod highlight reel sent next morning.',
    '["HD Highlights","Referee","Chilled Water","Cafe Lounge"]'::jsonb
  ),
  (
    'noida-104-social-6v6', 'Noida Night Social 6v6',
    (select id from v where slug='noida-104-hub'), 'Ananya Roy', 'Verified Host · 61 games',
    (select base + interval '1 day 21 hours' from ist_today), 75, '6v6', 'Casual', 299, 12, 7, false,
    'Super welcoming first-timer friendly session. Come solo, leave with a squad.',
    '["Beginner Friendly","Bibs & Balls","Metro Nearby","Water"]'::jsonb
  ),
  (
    'cyberhub-womens-7v7', 'HerPitch Floodlight 7v7',
    (select id from v where slug='cyberhub-skyturf'), 'Tanya Malhotra', 'Community Lead · 78 games',
    (select base + interval '2 days 19 hours 30 minutes' from ist_today), 90, '7v7', 'Women''s Only', 349, 14, 10, false,
    'All skill levels welcome! 15-min guided rondo warm-up followed by 75 mins of match play.',
    '["Women Only","Coach Warmup","Refreshments","Changing Room"]'::jsonb
  ),
  (
    'sirifort-sat-7v7', 'Siri Fort Prime Time 7v7',
    (select id from v where slug='siri-fort-turf'), 'Reyansh Gill', 'Verified Host · 190 games',
    (select base + interval '2 days 20 hours 30 minutes' from ist_today), 90, '7v7', 'Competitive', 429, 14, 12, false,
    'Fast-paced Saturday flagship game. Rotating keepers if fewer than 2 GKs book.',
    '["Floodlights","Match Referee","GPS Vests","Water"]'::jsonb
  ),
  (
    'punjabi-bagh-sun-5v5', 'Sunday Evening Mixer 5v5',
    (select id from v where slug='west-turf-punjabi-bagh'), 'Jatin Oberoi', 'Verified Host · 54 games',
    (select base + interval '3 days 19 hours' from ist_today), 60, '5v5', 'Casual', 329, 10, 6, false,
    'Wind down Sunday evening with clean passing football and chai post-match.',
    '["All Levels","Free Bibs","Parking","Cold Drinks"]'::jsonb
  )
on conflict (slug) do nothing;

-- 5. Seed Roster Slots (idempotent check per game)
insert into public.booking_slots (booking_id, game_id, slot_index, player_display_name, initials, position, team, matches_count, is_seed)
select null, g.id, s.idx, s.name, s.initials, s.pos::pitch_pos, s.team::team_side, s.matches, true
from public.games g
cross join lateral (
  values
    (1, 'Kabir V.', 'KV', 'MID', 'Volt', 48),
    (2, 'Rohan M.', 'RM', 'FWD', 'Volt', 22),
    (3, 'Aryan S.', 'AS', 'DEF', 'Volt', 31),
    (4, 'Dev K.', 'DK', 'GK', 'Volt', 19),
    (5, 'Siddharth', 'SG', 'MID', 'Volt', 14),
    (6, 'Zaid A.', 'ZA', 'DEF', 'Volt', 27),
    (7, 'Vikram P.', 'VP', 'FWD', 'Chalk', 35),
    (8, 'Nikhil R.', 'NR', 'MID', 'Chalk', 41),
    (9, 'Tarun B.', 'TB', 'DEF', 'Chalk', 16),
    (10, 'Karan J.', 'KJ', 'MID', 'Chalk', 29),
    (11, 'Yash D.', 'YD', 'DEF', 'Chalk', 12)
) as s(idx, name, initials, pos, team, matches)
where g.slug = 'saket-floodlight-7v7'
  and not exists (select 1 from public.booking_slots bs where bs.game_id = g.id and bs.is_seed = true);

-- 6. Tournaments & Standings
insert into public.tournaments (
  slug, name, season, tagline, zone, venue_name, format_label, teams_count, entry_fee_inr,
  prize_pool_label, status, date_range_label, allow_solo_draft, gst_invoice_available,
  perks, highlight_label, highlight_value, top_scorer_name, top_scorer_team, top_scorer_goals, sort_order
) values
  (
    'ncr-night-league', 'NCR Night League', 'Season 04',
    '16 squads battling every Thursday under Saket floodlights.',
    'South Delhi', 'Saket Sports Complex', '7v7 League + Knockout Playoffs', 16, 18000,
    '₹1,20,000', 'Quarterfinals Live', 'Oct 18 — Dec 14', false, true,
    '["4K Match Film + Analytics","Official Refs & Linesmen","Custom Matchday Jerseys","Live Table & Golden Boot"]'::jsonb,
    'Goals Scored', '214', 'Farhan Khan', 'Saket Athletic', 16, 1
  ),
  (
    'monsoon-cup', 'Floodlight Knockout Cup', 'Winter Edition',
    'Two intense nights. Sudden-death penalties. One trophy.',
    'Gurgaon', 'DLF Phase 4 Rooftop & Turf', '6v6 Group + Sudden Death', 12, 9500,
    '₹50,000', 'Registration Open', 'Dec 06 — Dec 07', false, false,
    '["Guaranteed 3 Group Matches","Winner-Takes-All Trophy","Pro Photographer On Pitch","Post-Final Courtyard Social"]'::jsonb,
    'Spots Remaining', '3 Teams', 'Defending: Kabir V.', 'Volt XI', 9, 2
  ),
  (
    'sunday-coed-classic', 'Sunday Morning Co-Ed Classic', 'Vol. 09',
    'High vibes, balanced mixed squads, live acoustic sets & cold brew.',
    'South Delhi', 'Vasant Kunj Sports Arena', '7v7 Co-Ed Social Cup', 8, 6000,
    'Trophies + Kits', 'Next Sunday', 'Dec 01 · 8:00 AM', true, false,
    '["Sign Up Solo or As Squad","Specialty Coffee Pop-Up","Minimum 2 Women On Pitch","Zero Ego Fair-Play Award"]'::jsonb,
    'Solo Signups', 'Open', 'Tanya Malhotra', 'Chalk Collective', 7, 3
  ),
  (
    'corporate-turf-showdown', 'NCR Corporate Turf Showdown', 'Q4 Championship',
    'Startups, studios & tech teams settle scores outside Slack.',
    'Noida', 'Sector 104 Kickoff Hub', '6v6 Friday League', 12, 22000,
    '₹75,000 + Shield', 'Entries Closing', 'Dec 12 — Jan 16', false, true,
    '["Company Branding On Broadcast","Friday 8 PM Prime Slots","Physio & First Aid On Site","GST Invoice Available"]'::jsonb,
    'Company Squads', '10 / 12', 'Prateek Sharma', 'Zomato Striker XI', 11, 4
  )
on conflict (slug) do nothing;

-- 7. Testimonials
insert into public.testimonials (quote, author, role_label, zone, sort_order)
select * from (values
  ('Moved to Gurgaon knowing nobody. Booked a Tuesday 7v7 solo, now we have a 14-man WhatsApp group that hasn''t missed a week in 8 months.', 'Arjun Nair', 'Product Designer · 47 games played', 'Gurgaon', 1),
  ('No flaky last-minute cancellations. Teams are actually balanced before kickoff and the floodlit pitches in Saket are immaculate.', 'Tanya Malhotra', 'HerPitch Captain · 78 games played', 'South Delhi', 2),
  ('The 4K highlight clips from the Night League are ridiculous. My dad still watches the volley I scored at Chhatarpur.', 'Rohan Malhotra', 'Saket Regular · 34 games played', 'South Delhi', 3)
) as t(quote, author, role_label, zone, sort_order)
where not exists (select 1 from public.testimonials);
