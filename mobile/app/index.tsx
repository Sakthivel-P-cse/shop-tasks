import type { Me } from "@shop/shared";
import { ApiError } from "@shop/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text } from "react-native";
import { api, signOut } from "../lib/auth";
import { Button, ErrorText, messageOf, styles } from "../lib/ui";

export default function Home() {
  const [me, setMe] = useState<Me | null>(null);
  const [site, setSite] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await api.request<Me>("/me");
      if (next.mustChangePassword || next.totpRequired || next.consentRequired) {
        router.replace("/onboarding");
        return;
      }
      setMe(next);
      setSite(next.siteId ? (await api.request<{ name: string }>(`/sites/${next.siteId}`)).name : "All sites");
    } catch (e) {
      if (e instanceof ApiError && e.code === "UNAUTHENTICATED") router.replace("/login");
      else setError(messageOf(e));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  async function logout() {
    await signOut();
    router.replace("/login");
  }

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <ErrorText message={error} />
      {error ? <Button title="Try again" onPress={load} /> : null}
      {me ? (
        <>
          <Text style={styles.title}>{me.name}</Text>
          <Text style={styles.text}>
            {me.role.toLowerCase()} · {site}
          </Text>
          <Text style={styles.text}>Your tasks will appear here in the next update.</Text>
          <Button title="Log out" onPress={logout} />
        </>
      ) : (
        !error && <Text style={styles.text}>Loading…</Text>
      )}
    </ScrollView>
  );
}
