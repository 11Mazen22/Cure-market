/**
 * Corrections for well-known Cairo places that MapTiler currently resolves
 * to a materially wrong point. Keep this deliberately tiny and evidence-
 * based: these coordinates are the centre of Gardenia City (OSM way
 * 1150741335), not the pharmacy branch itself.
 */
const GARDENIA_CITY = { lat: 30.06528, lng: 31.39631 } as const;

function normalize(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[ـً-ْ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function correctKnownCairoPlace(
  label: string,
  coords: { lat: number; lng: number },
): { lat: number; lng: number } {
  const value = normalize(label);
  if (value.includes("جاردينيا سيتي") || value.includes("gardenia city")) {
    return GARDENIA_CITY;
  }
  return coords;
}
