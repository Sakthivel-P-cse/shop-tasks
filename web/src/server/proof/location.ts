export interface LatLng {
  lat: number;
  lng: number;
}

export interface Reading extends LatLng {
  accuracyM: number;
  /** The phone says the position came from a fake-location app. */
  mocked: boolean;
}

export type LocationResult = { ok: true } | { ok: false; reason: "MOCKED" | "INACCURATE" | "OUT_OF_RANGE" };

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance (haversine) in metres. */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** A reading vaguer than the allowed distance proves nothing, so it is refused too. */
export function checkLocation(reading: Reading, target: LatLng & { radiusM: number }): LocationResult {
  if (reading.mocked) return { ok: false, reason: "MOCKED" };
  const numbers = [reading.lat, reading.lng, reading.accuracyM];
  if (!numbers.every(Number.isFinite) || reading.accuracyM < 0) return { ok: false, reason: "INACCURATE" };
  if (reading.accuracyM > target.radiusM) return { ok: false, reason: "INACCURATE" };
  if (distanceM(reading, target) > target.radiusM) return { ok: false, reason: "OUT_OF_RANGE" };
  return { ok: true };
}
