import type { Evidence } from "@shop/shared";
import * as Location from "expo-location";

type Reading = NonNullable<Evidence["location"]>;

/** Reads the position once, as precisely as the phone can. Throws a message the person can act on. */
export async function readLocation(): Promise<Reading> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error("Allow location for Shop Tasks in your phone settings, then try again.");
  if (!(await Location.hasServicesEnabledAsync())) throw new Error("Turn on your phone's location, then try again.");
  const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
  return {
    lat: fix.coords.latitude,
    lng: fix.coords.longitude,
    accuracyM: fix.coords.accuracy ?? 100_000,
    mocked: fix.mocked ?? false,
  };
}
