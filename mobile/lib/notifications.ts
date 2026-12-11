import type { PublicRun } from "@shop/shared";
import { isRunningInExpoGo } from "expo";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { api } from "./auth";
import { planReminders } from "./reminder-plan";

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

/** Asks permission, makes the Android channels and gives the server this phone's push address. */
export async function setUpNotifications(): Promise<boolean> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", { name: "Reminders", importance: Notifications.AndroidImportance.DEFAULT });
    await Notifications.setNotificationChannelAsync("urgent", {
      name: "Urgent reminders",
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 400, 200, 400],
    });
  }
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) return false;
  // Expo Go cannot receive push messages; the reminders scheduled on the phone still work there.
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!isRunningInExpoGo() && projectId) {
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.request("/me/push-token", { method: "POST", body: JSON.stringify({ token: data }) });
  }
  return true;
}

/** Replaces everything scheduled on the phone with what today's tasks need now. */
export async function syncReminders(runs: PublicRun[], myId: string): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  for (const r of planReminders(runs, myId, new Date())) {
    await Notifications.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body, sound: "default", data: { runId: r.runId } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: r.urgent ? "urgent" : "default" },
    });
  }
}

export const cancelReminders = (): Promise<void> => Notifications.cancelAllScheduledNotificationsAsync();
