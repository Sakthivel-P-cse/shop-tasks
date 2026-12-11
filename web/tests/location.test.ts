import { expect, it } from "vitest";
import { checkLocation, distanceM } from "@/server/proof/location";

const shop = { lat: 13.0827, lng: 80.2707, radiusM: 100 };
const reading = (latOffset: number, o: Partial<{ accuracyM: number; mocked: boolean }> = {}) => ({
  lat: shop.lat + latOffset,
  lng: shop.lng,
  accuracyM: 10,
  mocked: false,
  ...o,
});

it("accepts a reading inside the radius", () => {
  expect(checkLocation(reading(0.0005), shop)).toEqual({ ok: true });
});
it("refuses a reading outside the radius", () => {
  expect(checkLocation(reading(0.0015), shop)).toEqual({ ok: false, reason: "OUT_OF_RANGE" });
});
it("refuses a vague reading even when the point is inside", () => {
  expect(checkLocation(reading(0, { accuracyM: 150 }), shop)).toEqual({ ok: false, reason: "INACCURATE" });
});
it("refuses a faked location", () => {
  expect(checkLocation(reading(0, { mocked: true }), shop)).toEqual({ ok: false, reason: "MOCKED" });
});
it("refuses missing or nonsense numbers", () => {
  expect(checkLocation(reading(0, { accuracyM: Number.NaN }), shop).ok).toBe(false);
  expect(checkLocation({ ...reading(0), lat: Number.NaN }, shop).ok).toBe(false);
  expect(checkLocation(reading(0, { accuracyM: -1 }), shop).ok).toBe(false);
});
it("measures distance in metres", () => {
  expect(Math.round(distanceM(shop, { lat: shop.lat + 0.001, lng: shop.lng }))).toBeCloseTo(111, -1);
});
