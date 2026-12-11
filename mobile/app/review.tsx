import type { PublicRun } from "@shop/shared";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { api } from "../lib/auth";
import { Button, ErrorText, Field, messageOf, styles } from "../lib/ui";

export default function Review() {
  const [runs, setRuns] = useState<PublicRun[] | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      setRuns(await api.request<PublicRun[]>("/runs?view=review"));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function decide(id: string, approve: boolean) {
    setError("");
    setBusy(true);
    try {
      if (approve) {
        const result = await api.request<{ approved: string[]; skipped: { id: string; reason: string }[] }>("/runs/approve", {
          method: "POST", body: JSON.stringify({ runIds: [id] }),
        });
        if (!result.approved.includes(id)) throw new Error(result.skipped[0]?.reason ?? "Could not approve the submission.");
      } else {
        await api.request(`/runs/${id}/reject`, { method: "POST", body: JSON.stringify({ reason: reason.trim() }) });
      }
      setRuns((current) => current?.filter((run) => run.id !== id) ?? []);
      setRejecting(null);
      setReason("");
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView
      contentContainerStyle={styles.screen}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} enabled={!busy} />}
    >
      <Stack.Screen options={{ title: "Review submissions" }} />
      <Text style={styles.text}>A task marked failed scores 0 unless you excuse it. Excused tasks are left out of scores.</Text>
      <ErrorText message={error} />
      {error ? <Button variant="secondary" title="Reload submissions" onPress={load} disabled={loading || busy} /> : null}
      {runs?.length === 0 && <Text style={styles.text}>No submissions to review.</Text>}
      {runs?.map((run) => (
        <View key={run.id} style={styles.field}>
          <Button variant="secondary" title={run.task.title} onPress={() => router.push({ pathname: "/task/[id]", params: { id: run.id } })} disabled={busy} />
          <Text style={styles.text}>{run.assignee?.name} · {run.site.name} · {run.date}</Text>
          <ErrorText message={run.flagReason ? `⚠ Check this: ${run.flagReason}` : ""} />
          {rejecting === run.id ? (
            <>
              <Field label="Rejection reason" value={reason} onChangeText={setReason} maxLength={500} editable={!busy} multiline />
              <Button title="Confirm rejection" onPress={() => decide(run.id, false)} disabled={busy || loading || !reason.trim()} />
              <Button variant="quiet" title="Cancel" onPress={() => setRejecting(null)} disabled={busy} />
            </>
          ) : (
            <>
              <Button title="Approve" onPress={() => decide(run.id, true)} disabled={busy || loading} />
              <Button variant="secondary" title="Reject" onPress={() => { setRejecting(run.id); setReason(""); }} disabled={busy || loading} />
            </>
          )}
        </View>
      ))}
    </ScrollView>
  );
}
