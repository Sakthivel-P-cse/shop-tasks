import { summarizeDay, type Me, type PublicRun } from "@shop/shared";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, Text } from "react-native";
import { api } from "../lib/auth";
import { syncReminders } from "../lib/notifications";
import { queue } from "../lib/offline";
import { Button, DayBoard, ErrorText, messageOf, styles, TaskCard } from "../lib/ui";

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
      {runs && runs.length > 0 && <DayBoard runs={runs} title="Today" />}
      {summarizeDay(runs ?? []).stops.map((run, index) => (
        <TaskCard
          key={run.id}
          run={run}
          index={index}
          detail={run.site.name}
          statusLabel={run.assigneeId ? undefined : "Open to claim"}
          onPress={() => router.push({ pathname: "/task/[id]", params: { id: run.id } })}
        />
      ))}
    </ScrollView>
  );
}
