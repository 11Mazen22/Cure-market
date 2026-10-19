-- Reconcile the live delivery engine with the canonical branch coordinates
-- already used by shopper-native and shopper-web, then rebuild only the
-- existing zone polygons around those corrected centres. Fees, thresholds,
-- surge settings, IDs, and order history are intentionally untouched.

with corrected(id, lat, lng) as (
  values
    ('gardenia',          30.0683587::double precision, 31.3880317::double precision),
    ('maadi',             29.9776648::double precision, 31.2842375::double precision),
    ('masakin-dhabbat',   30.0482374::double precision, 31.3909549::double precision),
    ('masakin-dhabbat-2', 30.0569117::double precision, 31.4005032::double precision),
    ('ismailia-14',       30.0495768::double precision, 31.3882602::double precision),
    ('ismailia-13',       30.0501768::double precision, 31.3888602::double precision)
)
update public."Branch" b
set lat = c.lat,
    lng = c.lng,
    "mapEmbedSrc" = format(
      'https://maps.google.com/maps?q=%s,%s&t=&z=17&ie=UTF8&iwloc=&output=embed',
      c.lat, c.lng
    ),
    "updatedAt" = now()
from corrected c
where b.id = c.id;

with zone_centres as (
  select
    z.id,
    b.lat,
    b.lng,
    case z."baseFee"
      when 15 then 2.0
      when 20 then 5.0
      when 25 then 8.0
      when 35 then 12.0
    end as radius_km
  from public."DeliveryZone" z
  join public."Branch" b on b.id = z."branchId"
  where z."branchId" in (
    'gardenia', 'maadi', 'masakin-dhabbat', 'masakin-dhabbat-2',
    'ismailia-14', 'ismailia-13'
  )
), rebuilt as (
  select
    zc.id,
    jsonb_build_object(
      'points',
      jsonb_agg(
        jsonb_build_object(
          'lat', zc.lat + (zc.radius_km / 111.0) * sin(2.0 * pi() * s.step / 16.0),
          'lng', zc.lng + (zc.radius_km / (111.0 * cos(radians(zc.lat)))) * cos(2.0 * pi() * s.step / 16.0)
        ) order by s.step
      )
    ) as polygon
  from zone_centres zc
  cross join generate_series(0, 15) as s(step)
  where zc.radius_km is not null
  group by zc.id, zc.lat, zc.lng, zc.radius_km
)
update public."DeliveryZone" z
set polygon = r.polygon,
    "updatedAt" = now()
from rebuilt r
where z.id = r.id;

-- Repair the known bad MapTiler Gardenia result already saved by customers.
-- Match the provider's exact old point plus the place name, rather than
-- broadly moving every manually pinned address in the district.
update public.addresses
set lat = 30.06528,
    lng = 31.39631,
    updated_at = now()
where abs(lat - 30.026579) < 0.000001
  and abs(lng - 31.408851) < 0.000001
  and (district ilike '%جاردينيا سيتي%' or street ilike '%جاردينيا سيتي%');
