import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

export const isLockOn = async (): Promise<boolean> => (await SecureStore.getItemAsync("fingerprintLock")) === "on";

export async function setLock(on: boolean): Promise<void> {
  if (on && !(await LocalAuthentication.isEnrolledAsync())) {
    throw new Error("Add a fingerprint or face to your phone first.");
  }
  await SecureStore.setItemAsync("fingerprintLock", on ? "on" : "off");
}

export async function unlock(): Promise<boolean> {
  const result = await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock Shop Tasks" });
  return result.success;
}
