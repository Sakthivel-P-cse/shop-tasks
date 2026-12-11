import { badgeNames, type Progress } from "@shop/shared";
import { Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { api } from "../lib/auth";
import { colors, ErrorText, messageOf, styles } from "../lib/ui";

const BAR_HEIGHT = 120;

export default function ProgressScreen() {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setProgress(await api.request<Progress>("/progress"));
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Stack.Screen options={{ title: "My progress" }} />
      <ErrorText message={error} />
      {progress && (
        <>
          <Text style={styles.text}>Days in a row on time: {progress.streak}</Text>
          <Text style={styles.text}>Your points: {progress.balance}</Text>
          <Text style={styles.title}>Badges</Text>
          {progress.badges.length === 0 && <Text style={styles.text}>No badges yet.</Text>}
          {progress.badges.map((b) => (
            <Text key={b.kind} style={styles.text}>{badgeNames[b.kind]}</Text>
          ))}
          <Text style={styles.title}>Last 8 weeks (score %)</Text>
          <View style={{ flexDirection: "row", alignItems: "flex-end", height: BAR_HEIGHT + 24, gap: 6 }}>
            {progress.trend.map((week) => (
              <View key={week.weekStart} style={{ flex: 1, alignItems: "center" }}>
                <Text style={styles.label}>{week.score === null ? "-" : Math.round(week.score)}</Text>
                <View
                  accessibilityLabel={`Week of ${week.weekStart}: ${week.score ?? "no"} percent`}
                  style={{ width: "100%", height: ((week.score ?? 0) / 100) * BAR_HEIGHT, backgroundColor: colors.action, borderRadius: 4 }}
                />
                <Text style={styles.label}>{week.weekStart.slice(5)}</Text>
              </View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}
