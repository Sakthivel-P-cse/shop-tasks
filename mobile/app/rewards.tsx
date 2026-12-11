import type { PublicRedemption, PublicReward } from "@shop/shared";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text } from "react-native";
import { api } from "../lib/auth";
import { Button, ErrorText, messageOf, styles } from "../lib/ui";

interface RewardsView {
  balance: number;
  rewards: PublicReward[];
}

export default function RewardsScreen() {
  const [view, setView] = useState<RewardsView | null>(null);
  const [requests, setRequests] = useState<PublicRedemption[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const [rewards, mine] = await Promise.all([api.request<RewardsView>("/rewards"), api.request<PublicRedemption[]>("/redemptions")]);
      setView(rewards);
      setRequests(mine);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function ask(reward: PublicReward) {
    setError("");
    setBusy(true);
    try {
      await api.request("/redemptions", { method: "POST", body: JSON.stringify({ rewardId: reward.id }) });
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Stack.Screen options={{ title: "Rewards" }} />
      <ErrorText message={error} />
      {view && <Text style={styles.title}>Your points: {view.balance}</Text>}
      {view?.rewards.length === 0 && <Text style={styles.text}>No rewards yet.</Text>}
      {view?.rewards.map((r) => (
        <Button key={r.id} title={`${r.name} · ${r.cost} points`} disabled={busy || view.balance < r.cost} onPress={() => ask(r)} />
      ))}
      <Text style={styles.title}>Your requests</Text>
      {requests.length === 0 && <Text style={styles.text}>No requests yet.</Text>}
      {requests.map((r) => (
        <Text key={r.id} style={styles.text}>
          {r.reward.name} · {r.cost} points · {r.status.toLowerCase()}
        </Text>
      ))}
    </ScrollView>
  );
}
