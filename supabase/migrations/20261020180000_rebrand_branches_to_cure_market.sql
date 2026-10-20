-- Rebrand live branch display names to the Cure Market storefront identity.
--
-- Why this migration exists:
--   The shopper checkout renders the fulfillment branch name from
--   public."Branch" (apps/shopper-web/src/app/pages/Checkout.tsx ->
--   useDeliveryQuote -> resolve_delivery_zone -> Branch.nameAr/nameEn).
--   The stored branch display names still carried the legacy operator
--   brand, so the customer-facing checkout rendered a brand that is not
--   Cure Market. The storefront source data (apps/shopper-web/src/app/data.ts
--   -> locations) already uses the Cure Market identity for the same six
--   branch ids, so this migration only aligns the database rows with the
--   storefront instead of introducing a new naming scheme.
--
-- Scope: display names only. No branch id, address, coordinates, phone,
--   delivery-zone mapping, order, or staff assignment is touched, so the
--   change is reversible and cannot move an order to another branch.
--
-- Arabic brand name matches the white-label default in
-- packages/design-tokens/src/whiteLabel.ts (nameAr = "كيور ماركت").

update public."Branch" b
set "nameAr" = case b.id
      when 'gardenia' then 'كيور ماركت - جاردينيا سيتي'
      when 'maadi' then 'كيور ماركت - المعادي'
      when 'masakin-dhabbat' then 'كيور ماركت - مساكن الضباط'
      when 'masakin-dhabbat-2' then 'كيور ماركت - مساكن الضباط ٢'
      when 'ismailia-13' then 'كيور ماركت - شارع الاسماعيليه ١٣'
      when 'ismailia-14' then 'كيور ماركت - شارع الاسماعيليه ١٤'
      else b."nameAr"
    end,
    "nameEn" = case b.id
      when 'gardenia' then 'Cure Market - Gardenia City'
      when 'maadi' then 'Cure Market - Maadi'
      when 'masakin-dhabbat' then 'Cure Market - Masakin Al-Dabbat'
      when 'masakin-dhabbat-2' then 'Cure Market - Masakin Al-Dabbat 2'
      when 'ismailia-13' then 'Cure Market - Ismailia St. No. 13'
      when 'ismailia-14' then 'Cure Market - Ismailia St. No. 14'
      else b."nameEn"
    end,
    "updatedAt" = now()
where b.id in (
  'gardenia',
  'maadi',
  'masakin-dhabbat',
  'masakin-dhabbat-2',
  'ismailia-13',
  'ismailia-14'
);
