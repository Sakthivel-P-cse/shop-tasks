import { ApiError } from "@shop/shared";
import { Stack } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { api } from "../lib/auth";
import { readLocation } from "../lib/location";
import { Button, ErrorText, messageOf, StatusBadge, styles } from "../lib/ui";

export default function CheckIn() {
  const [message, setMessage] = useState("");
  const [blockers, setBlockers] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setBlockers([]);
    setMessage("");
    try {
      await action();
    } catch (e) {
      if (e instanceof ApiError && e.code === "CONFLICT" && e.details && typeof e.details === "object" && "runs" in e.details) {
        setBlockers((e.details as { runs: { title: string }[] }).runs.map((r) => r.title));
      }
      setError(e instanceof TypeError ? "No connection. Checking in needs a connection." : messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const checkIn = () =>
    run(async () => {
      const location = await readLocation();
      const { nonce } = await api.request<{ nonce: string }>("/shifts/nonce", { method: "POST" });
      await api.request("/shifts/check-in", { method: "POST", body: JSON.stringify({ nonce, location }) });
      setMessage("You are checked in.");
    });

  const endDay = () =>
    run(async () => {
      await api.request("/shifts/end-day", { method: "POST" });
      setMessage("Day ended. Thank you!");
    });

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Stack.Screen options={{ title: "Check in" }} />
      <View style={styles.card}>
        <Text style={styles.text}>Check in when you reach the shop. Your location is checked once, only now.</Text>
        <Button title="Check in" icon="location" onPress={checkIn} disabled={busy} />
        <Button title="End my day" icon="moon" variant="secondary" onPress={endDay} disabled={busy} />
      </View>
      {message ? <StatusBadge status="APPROVED" label={message} /> : null}
      <ErrorText message={error} />
      {blockers.map((title) => (
        <Text key={title} style={styles.text}>• {title}</Text>
      ))}
      {blockers.length > 0 && <Text style={styles.text}>Finish these, or open each one and choose "Can't do this".</Text>}
    </ScrollView>
  );
}
