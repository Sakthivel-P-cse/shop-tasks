import type { Rankings } from "@shop/shared";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { api } from "../lib/auth";
import { Button, colors, ErrorText, messageOf, styles } from "../lib/ui";

export default function RankingsScreen() {
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [rankings, setRankings] = useState<Rankings | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setRankings(await api.request<Rankings>(`/rankings?period=${period}`));
    } catch (e) {
      setError(messageOf(e));
    }
  }, [period]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Stack.Screen options={{ title: "Rankings" }} />
      <ErrorText message={error} />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button variant={period === "week" ? "primary" : "secondary"} title={period === "week" ? "This week ✓" : "This week"} onPress={() => setPeriod("week")} />
        <Button variant={period === "month" ? "primary" : "secondary"} title={period === "month" ? "This month ✓" : "This month"} onPress={() => setPeriod("month")} />
      </View>
      <Text style={styles.title}>People</Text>
      {rankings?.people.length === 0 && <Text style={styles.text}>Nobody has 10 counted tasks yet.</Text>}
      {rankings?.people.slice(0, 10).map((p) => (
        <View key={p.rank} style={[styles.card, styles.row]}>
          <Text style={[styles.cardTitle, p.rank <= 3 && { color: colors.action }]}>{p.rank}.</Text>
          <View style={styles.grow}>
            <Text style={styles.label}>{p.name}</Text>
            <Text style={styles.muted}>{p.site}</Text>
          </View>
          <Text style={styles.cardTitle}>{p.score}%</Text>
        </View>
      ))}
      <Text style={styles.title}>Sites</Text>
      {rankings?.sites.map((s) => (
        <Text key={s.rank} style={styles.text}>
          {s.rank}. {s.name} · {s.score}%
        </Text>
      ))}
    </ScrollView>
  );
}
