import { Expo } from "expo-server-sdk";
import type { PushSender } from "./push";

const expo = new Expo();

export const expoPush: PushSender = {
  async send(messages) {
    const payload = messages.map((m) => ({
      to: m.to,
      title: m.title,
      body: m.body,
      data: m.data,
      sound: "default" as const,
      priority: m.urgent ? ("high" as const) : ("default" as const),
      channelId: m.urgent ? "urgent" : "default",
    }));
    const results = [];
    for (const chunk of expo.chunkPushNotifications(payload)) {
      for (const ticket of await expo.sendPushNotificationsAsync(chunk)) {
        results.push(
          ticket.status === "ok" ? { ok: true, ticketId: ticket.id } : { ok: false, error: ticket.details?.error },
        );
      }
    }
    return results;
  },

  async receipts(ticketIds) {
    const found: Record<string, string | null> = {};
    for (const chunk of expo.chunkPushNotificationReceiptIds(ticketIds)) {
      for (const [id, receipt] of Object.entries(await expo.getPushNotificationReceiptsAsync(chunk))) {
        found[id] = receipt.status === "ok" ? null : (receipt.details?.error ?? "UNKNOWN");
      }
    }
    return found;
  },
};
