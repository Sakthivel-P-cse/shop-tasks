import type { PublicRun } from "@shop/shared";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, RefreshControl, ScrollView, Text, View } from "react-native";
import { api } from "../lib/auth";
import { Button, ErrorText, messageOf, styles } from "../lib/ui";

const OPEN = ["PENDING", "IN_PROGRESS", "OVERDUE"];

/** Managers see what is not done yet, and can nudge or call. */
export default function Team() {
  const [runs, setRuns] = useState<PublicRun[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRuns(await api.request<PublicRun[]>("/runs?view=board"));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function nudge(run: PublicRun) {
    setError("");
    setNotice("");
    try {
      await api.request(`/runs/${run.id}/nudge`, { method: "POST" });
      setNotice(`Reminded ${run.assignee?.name ?? "them"}.`);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const open = runs?.filter((r) => OPEN.includes(r.status)) ?? [];

  return (
    <ScrollView contentContainerStyle={styles.screen} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}>
      <Stack.Screen options={{ title: "Team today" }} />
      <ErrorText message={error} />
      {notice ? <Text style={styles.text}>{notice}</Text> : null}
      {runs && <Text style={styles.text}>{open.length} not done out of {runs.length}.</Text>}
      {open.map((run) => (
        <View key={run.id} style={styles.field}>
          <Text style={styles.label}>{run.task.title}</Text>
          <Text style={styles.text}>{run.assignee?.name ?? "Nobody yet"} · {run.status.replaceAll("_", " ").toLowerCase()}</Text>
          {run.assignee && (
            <>
              <Button title="Nudge" onPress={() => nudge(run)} />
              <Button title={`Call ${run.assignee.name}`} onPress={() => Linking.openURL(`tel:${run.assignee!.phone}`).catch((e) => setError(messageOf(e)))} />
            </>
          )}
        </View>
      ))}
    </ScrollView>
  );
}
