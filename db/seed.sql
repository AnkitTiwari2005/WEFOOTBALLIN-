-- WEFOOTBALLIN' Complete Standalone PostgreSQL Seed (Parity with GAMES, TOURNAMENTS, LEADERBOARD & COMMUNITY_VOICES)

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

-- 3. Leaderboard Seeded Athletes & Hosts
insert into public.profiles (id, full_name, handle, role, preferred_zone, preferred_pos, legacy_matches_count, host_bio_tag) values
  ('00000000-0000-4000-8000-000000000101', 'Farhan Khan', '@farhan9', 'player', 'South Delhi', 'FWD', 18, null),
  ('00000000-0000-4000-8000-000000000102', 'Tanya Malhotra', '@tanya_m', 'host', 'Gurgaon', 'MID', 20, 'Community Lead · 78 games'),
  ('00000000-0000-4000-8000-000000000103', 'Kabir Verma', '@kabir_v', 'host', 'South Delhi', 'MID', 23, 'Verified Host · 142 games'),
  ('00000000-0000-4000-8000-000000000104', 'Dev Kapoor', '@dev_gk', 'player', 'South Delhi', 'GK', 21, null),
  ('00000000-0000-4000-8000-000000000105', 'Ananya Roy', '@ananyar', 'host', 'Noida', 'MID', 17, 'Verified Host · 61 games'),
  ('00000000-0000-4000-8000-000000000106', 'Neil D''Souza', '@neil_saves', 'player', 'Gurgaon', 'GK', 19, null)
on conflict (handle) do nothing;

insert into public.match_player_stats (id, player_id, goals, clean_sheet, rating, is_mvp)
select gen_random_uuid(), p.id, s.goals, s.cs, s.rating, true
from (values
  ('@farhan9', 24, false, 9.4),
  ('@tanya_m', 19, true, 9.2),
  ('@kabir_v', 17, true, 9.0),
  ('@dev_gk', 0, true, 8.9),
  ('@ananyar', 15, true, 8.8),
  ('@neil_saves', 1, true, 8.7)
) as s(handle, goals, cs, rating)
join public.profiles p on p.handle = s.handle
where not exists (select 1 from public.match_player_stats m where m.player_id = p.id);

-- 4. Delhi NCR Venues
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

-- 5. Upcoming Games (relative to IST midnight + offset)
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

-- 6. Seed Rosters for all 8 games
with slot_seed(slug, idx, name, initials, pos, team, matches) as (
  values
    ('saket-floodlight-7v7',1,'Kabir V.','KV','MID','Volt',48), ('saket-floodlight-7v7',2,'Rohan M.','RM','FWD','Volt',22),
    ('saket-floodlight-7v7',3,'Aryan S.','AS','DEF','Volt',31), ('saket-floodlight-7v7',4,'Dev K.','DK','GK','Volt',19),
    ('saket-floodlight-7v7',5,'Siddharth','SG','MID','Volt',14), ('saket-floodlight-7v7',6,'Zaid A.','ZA','DEF','Volt',27),
    ('saket-floodlight-7v7',7,'Vikram P.','VP','FWD','Chalk',35), ('saket-floodlight-7v7',8,'Nikhil R.','NR','MID','Chalk',41),
    ('saket-floodlight-7v7',9,'Tarun B.','TB','DEF','Chalk',16), ('saket-floodlight-7v7',10,'Karan J.','KJ','MID','Chalk',29),
    ('saket-floodlight-7v7',11,'Yash D.','YD','DEF','Chalk',12),

    ('galleria-rooftop-5v5',1,'Meera K.','MK','MID','Volt',33), ('galleria-rooftop-5v5',2,'Arjun N.','AN','FWD','Volt',18),
    ('galleria-rooftop-5v5',3,'Sahil T.','ST','DEF','Volt',21), ('galleria-rooftop-5v5',4,'Pranav','PK','GK','Volt',15),
    ('galleria-rooftop-5v5',5,'Ishaan','IM','MID','Chalk',24), ('galleria-rooftop-5v5',6,'Rishabh','RS','FWD','Chalk',19),
    ('galleria-rooftop-5v5',7,'Anmol','AG','DEF','Chalk',9), ('galleria-rooftop-5v5',8,'Vansh','VB','MID','Chalk',11),

    ('vasant-kunj-dawn-7v7',1,'Reyansh','RG','MID','Volt',64), ('vasant-kunj-dawn-7v7',2,'Farhan','FK','FWD','Volt',42),
    ('vasant-kunj-dawn-7v7',3,'Gaurav','GS','DEF','Volt',38), ('vasant-kunj-dawn-7v7',4,'Manav','MP','GK','Volt',29),
    ('vasant-kunj-dawn-7v7',5,'Chirag','CB','MID','Volt',31), ('vasant-kunj-dawn-7v7',6,'Harsh','HV','DEF','Volt',25),
    ('vasant-kunj-dawn-7v7',7,'Aditya','AT','FWD','Volt',19), ('vasant-kunj-dawn-7v7',8,'Neil','ND','GK','Chalk',30),
    ('vasant-kunj-dawn-7v7',9,'Samar','SK','DEF','Chalk',44), ('vasant-kunj-dawn-7v7',10,'Varun','VM','MID','Chalk',52),
    ('vasant-kunj-dawn-7v7',11,'Kunal','KC','FWD','Chalk',37), ('vasant-kunj-dawn-7v7',12,'Dhruv','DP','MID','Chalk',28),
    ('vasant-kunj-dawn-7v7',13,'Shaurya','SR','DEF','Chalk',21), ('vasant-kunj-dawn-7v7',14,'Lakshay','LN','FWD','Chalk',16),

    ('chhatarpur-bigpitch-9v9',1,'Kabir V.','KV','MID','Volt',48), ('chhatarpur-bigpitch-9v9',2,'Uday S.','US','FWD','Volt',26),
    ('chhatarpur-bigpitch-9v9',3,'Armaan','AM','MID','Volt',31), ('chhatarpur-bigpitch-9v9',4,'Raghav','RT','DEF','Volt',20),
    ('chhatarpur-bigpitch-9v9',5,'Tanishq','TG','DEF','Volt',14), ('chhatarpur-bigpitch-9v9',6,'Parth','PB','GK','Volt',18),
    ('chhatarpur-bigpitch-9v9',7,'Mohit','MC','FWD','Volt',23), ('chhatarpur-bigpitch-9v9',8,'Shubham','SD','MID','Chalk',29),
    ('chhatarpur-bigpitch-9v9',9,'Kshitij','KR','DEF','Chalk',17), ('chhatarpur-bigpitch-9v9',10,'Omkar','OP','GK','Chalk',22),
    ('chhatarpur-bigpitch-9v9',11,'Tushar','TN','FWD','Chalk',34), ('chhatarpur-bigpitch-9v9',12,'Akash','AK','MID','Chalk',19),
    ('chhatarpur-bigpitch-9v9',13,'Naman','NJ','DEF','Chalk',15), ('chhatarpur-bigpitch-9v9',14,'Vivek','VS','MID','Chalk',28),

    ('noida-104-social-6v6',1,'Ananya R.','AR','MID','Volt',39), ('noida-104-social-6v6',2,'Devansh','DS','FWD','Volt',12),
    ('noida-104-social-6v6',3,'Ritik','RK','DEF','Volt',8), ('noida-104-social-6v6',4,'Sohail','SA','GK','Volt',14),
    ('noida-104-social-6v6',5,'Mayank','MG','MID','Chalk',11), ('noida-104-social-6v6',6,'Prateek','PS','FWD','Chalk',17),
    ('noida-104-social-6v6',7,'Harshit','HT','DEF','Chalk',10),

    ('cyberhub-womens-7v7',1,'Tanya M.','TM','MID','Volt',51), ('cyberhub-womens-7v7',2,'Rhea S.','RS','FWD','Volt',29),
    ('cyberhub-womens-7v7',3,'Nandini','NP','DEF','Volt',22), ('cyberhub-womens-7v7',4,'Kavya','KB','GK','Volt',18),
    ('cyberhub-womens-7v7',5,'Sanya','SD','MID','Volt',15), ('cyberhub-womens-7v7',6,'Ira G.','IG','FWD','Chalk',27),
    ('cyberhub-womens-7v7',7,'Aditi','AV','DEF','Chalk',31), ('cyberhub-womens-7v7',8,'Niharika','NK','MID','Chalk',14),
    ('cyberhub-womens-7v7',9,'Pooja','PM','DEF','Chalk',19), ('cyberhub-womens-7v7',10,'Zoya','ZK','FWD','Chalk',21),

    ('sirifort-sat-7v7',1,'Reyansh','RG','MID','Volt',64), ('sirifort-sat-7v7',2,'Aravind','AK','DEF','Volt',40),
    ('sirifort-sat-7v7',3,'Karan M.','KM','FWD','Volt',35), ('sirifort-sat-7v7',4,'Vikrant','VS','MID','Volt',29),
    ('sirifort-sat-7v7',5,'Samir','SN','DEF','Volt',23), ('sirifort-sat-7v7',6,'Rohan G.','RG','GK','Volt',18),
    ('sirifort-sat-7v7',7,'Aakash','AP','FWD','Chalk',41), ('sirifort-sat-7v7',8,'Nitin','NS','MID','Chalk',33),
    ('sirifort-sat-7v7',9,'Shreyas','SB','DEF','Chalk',28), ('sirifort-sat-7v7',10,'Deepak','DJ','MID','Chalk',24),
    ('sirifort-sat-7v7',11,'Anshul','AC','DEF','Chalk',19), ('sirifort-sat-7v7',12,'Piyush','PT','FWD','Chalk',22),

    ('punjabi-bagh-sun-5v5',1,'Jatin O.','JO','MID','Volt',30), ('punjabi-bagh-sun-5v5',2,'Keshav','KG','FWD','Volt',14),
    ('punjabi-bagh-sun-5v5',3,'Manish','MB','DEF','Volt',19), ('punjabi-bagh-sun-5v5',4,'Gagan','GS','MID','Chalk',17),
    ('punjabi-bagh-sun-5v5',5,'Sumit','SR','FWD','Chalk',21), ('punjabi-bagh-sun-5v5',6,'Raghav','RV','DEF','Chalk',13)
)
insert into public.booking_slots (booking_id, game_id, slot_index, player_display_name, initials, position, team, matches_count, is_seed)
select null, g.id, s.idx, s.name, s.initials, s.pos::pitch_pos, s.team::team_side, s.matches, true
from slot_seed s
join public.games g on g.slug = s.slug
where not exists (select 1 from public.booking_slots bs where bs.game_id = g.id and bs.is_seed = true);

-- 7. Tournaments & Standings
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

with teams_seed(slug, pos, name, p, gd, pts) as (
  values
    ('ncr-night-league',1,'Saket Athletic',7,18,19), ('ncr-night-league',2,'Hauz Khas FC',7,14,17),
    ('ncr-night-league',3,'DLF Royals',7,9,14), ('ncr-night-league',4,'Vasant Rovers',7,5,12),
    ('monsoon-cup',1,'Volt XI (Holders)',0,0,0), ('monsoon-cup',2,'CyberCity Ballers',0,0,0),
    ('monsoon-cup',3,'Galleria United',0,0,0), ('monsoon-cup',4,'Your Squad?',0,0,0),
    ('sunday-coed-classic',1,'Chalk Collective',3,7,9), ('sunday-coed-classic',2,'Green Park Mix',3,4,7),
    ('sunday-coed-classic',3,'Mehrauli Sunrisers',3,1,4), ('sunday-coed-classic',4,'Noida Nomads',3,-2,3),
    ('corporate-turf-showdown',1,'Zomato Striker XI',5,12,15), ('corporate-turf-showdown',2,'Razorpay United',5,8,12),
    ('corporate-turf-showdown',3,'Design Studio FC',5,3,9), ('corporate-turf-showdown',4,'Noida Labs',5,-1,6)
)
insert into public.tournament_teams (tournament_id, name, played, gf, ga, pts, sort_pos)
select t.id, ts.name, ts.p, greatest(0, ts.gd), least(0, ts.gd) * -1, ts.pts, ts.pos
from teams_seed ts
join public.tournaments t on t.slug = ts.slug
where not exists (select 1 from public.tournament_teams tt where tt.tournament_id = t.id);

-- 8. Testimonials
insert into public.testimonials (quote, author, role_label, zone, sort_order)
select * from (values
  ('Moved to Gurgaon knowing nobody. Booked a Tuesday 7v7 solo, now we have a 14-man WhatsApp group that hasn''t missed a week in 8 months.', 'Arjun Nair', 'Product Designer · 47 games played', 'Gurgaon', 1),
  ('No flaky last-minute cancellations. Teams are actually balanced before kickoff and the floodlit pitches in Saket are immaculate.', 'Tanya Malhotra', 'HerPitch Captain · 78 games played', 'South Delhi', 2),
  ('The 4K highlight clips from the Night League are ridiculous. My dad still watches the volley I scored at Chhatarpur.', 'Rohan Malhotra', 'Saket Regular · 34 games played', 'South Delhi', 3)
) as t(quote, author, role_label, zone, sort_order)
where not exists (select 1 from public.testimonials);
