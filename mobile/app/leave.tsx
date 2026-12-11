import { dateSchema, istDate, type Me, type PublicLeave } from "@shop/shared";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text } from "react-native";
import { api } from "../lib/auth";
import { Button, ErrorText, Field, messageOf, styles } from "../lib/ui";

export default function Leave() {
  const [fromDate, setFromDate] = useState(() => istDate(new Date()));
  const [toDate, setToDate] = useState(fromDate);
  const [own, setOwn] = useState<PublicLeave[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [me, requests] = await Promise.all([api.request<Me>("/me"), api.request<PublicLeave[]>("/leave")]);
      setOwn(requests.filter((request) => request.userId === me.id));
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function submit() {
    if (!dateSchema.safeParse(fromDate).success || !dateSchema.safeParse(toDate).success) {
      setError("Enter both dates in YYYY-MM-DD format.");
      return;
    }
    if (toDate < fromDate) {
      setError("The last day must be on or after the first day.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const request = await api.request<PublicLeave>("/leave", { method: "POST", body: JSON.stringify({ fromDate, toDate }) });
      setOwn((current) => [request, ...(current ?? [])]);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Leave" }} />
      <ErrorText message={error} />
      {error && own === null ? <Button title="Reload leave requests" onPress={load} /> : null}
      <Text style={styles.title} accessibilityRole="header">Request leave</Text>
      <Field label="First day (YYYY-MM-DD)" value={fromDate} onChangeText={setFromDate} editable={!busy} />
      <Field label="Last day (YYYY-MM-DD)" value={toDate} onChangeText={setToDate} editable={!busy} />
      <Button title="Request leave" onPress={submit} disabled={busy || own === null} />
      <Text style={styles.title} accessibilityRole="header">Your requests</Text>
      {own?.length === 0 && <Text style={styles.text}>No leave requests.</Text>}
      {own?.map((request) => (
        <Text key={request.id} style={styles.text}>
          {request.fromDate} to {request.toDate} · {request.status.toLowerCase()}
        </Text>
      ))}
    </ScrollView>
  );
}
