import { type TransferView } from "@shop/shared";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { api } from "../lib/auth";
import { Button, ErrorText, Field, messageOf, styles } from "../lib/ui";

/** Stock arriving at this shop. Counts are blind: the quantities sent are never shown here. */
export default function Transfers() {
  const [incoming, setIncoming] = useState<TransferView[]>([]);
  const [counts, setCounts] = useState<Record<string, Record<string, string>>>({});
  const [error, setError] = useState("");
  const [done, setDone] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const all = await api.request<TransferView[]>("/transfers");
      // The receiving view has no `sent` on its items.
      setIncoming(all.filter((t) => t.status === "DISPATCHED" && t.items.every((i) => i.sent === undefined)));
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function receive(transfer: TransferView) {
    const entries = transfer.items.map((item) => ({ code: item.code, received: Number(counts[transfer.id]?.[item.code] ?? "") }));
    if (entries.some((e) => !Number.isInteger(e.received) || e.received < 0)) {
      setError("Count every item as a whole number.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.request(`/transfers/${encodeURIComponent(transfer.id)}/receive`, {
        method: "POST",
        body: JSON.stringify({ items: entries }),
      });
      setDone((d) => [...d, transfer.id]);
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Incoming stock" }} />
      <ErrorText message={error} />
      {incoming.length === 0 && <Text style={styles.text}>No stock is arriving.</Text>}
      {incoming.map((transfer) => (
        <View key={transfer.id} style={{ gap: 12 }}>
          <Text style={styles.title}>From {transfer.fromSite}</Text>
          {transfer.items.map((item) => (
            <Field
              key={item.code}
              label={`${item.name} (${item.code})`}
              value={counts[transfer.id]?.[item.code] ?? ""}
              onChangeText={(v) => setCounts((c) => ({ ...c, [transfer.id]: { ...c[transfer.id], [item.code]: v } }))}
              keyboardType="number-pad"
              editable={!busy}
            />
          ))}
          <Button title="Send count" onPress={() => receive(transfer)} disabled={busy || done.includes(transfer.id)} />
        </View>
      ))}
    </ScrollView>
  );
}
