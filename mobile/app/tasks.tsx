import type { Me, PublicRun } from "@shop/shared";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { api } from "../lib/auth";
import { syncReminders } from "../lib/notifications";
import { queue } from "../lib/offline";
import { Button, ErrorText, messageOf, styles } from "../lib/ui";

const deadline = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});

export default function Tasks() {
  const [runs, setRuns] = useState<PublicRun[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      // Anything saved while offline goes first.
      const { dropped } = await queue.flush();
      if (dropped.length) setError(`Could not send a saved task: ${dropped[0].message}`);
      const next = await api.request<PublicRun[]>("/runs");
      setRuns(next);
      // Keep the phone's own alarms matching the list; a failure here must not hide the tasks.
      await api.request<Me>("/me").then((me) => syncReminders(next, me.id)).catch(() => {});
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <ScrollView
      contentContainerStyle={styles.screen}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
    >
      <Stack.Screen options={{ title: "Today's tasks" }} />
      <ErrorText message={error} />
      {error ? <Button title="Try again" onPress={load} disabled={loading} /> : null}
      {runs?.length === 0 && <Text style={styles.text}>No tasks today.</Text>}
      {runs?.map((run) => (
        <View key={run.id} style={styles.field}>
          <Button title={run.task.title} onPress={() => router.push({ pathname: "/task/[id]", params: { id: run.id } })} />
          <Text style={styles.text}>
            {run.assigneeId ? run.status.replaceAll("_", " ").toLowerCase() : "Open"} · Due {deadline.format(new Date(run.dueAt))} IST
          </Text>
        </View>
      ))}
    </ScrollView>
  );
}
