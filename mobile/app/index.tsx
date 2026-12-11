import type { Me } from "@shop/shared";
import { ApiError } from "@shop/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ScrollView, Text } from "react-native";
import { api, signOut } from "../lib/auth";
import { isLockOn, setLock } from "../lib/lock";
import { cancelReminders, setUpNotifications } from "../lib/notifications";
import { Button, ErrorText, messageOf, styles } from "../lib/ui";

export default function Home() {
  const [me, setMe] = useState<Me | null>(null);
  const [site, setSite] = useState("");
  const [error, setError] = useState("");
  const [lockOn, setLockOn] = useState(false);
  const [noAlerts, setNoAlerts] = useState(false);
  const [notifications, setNotifications] = useState<{ id: string; title: string; body: string }[]>([]);

  const load = useCallback(async () => {
    setError("");
    try {
      const next = await api.request<Me>("/me");
      if (next.mustChangePassword || next.totpRequired || next.consentRequired) {
        router.replace("/onboarding");
        return;
      }
      setMe(next);
      void isLockOn().then(setLockOn);
      void setUpNotifications().then((ok) => setNoAlerts(!ok)).catch(() => {});
      setSite(next.siteId ? (await api.request<{ name: string }>(`/sites/${next.siteId}`)).name : "All sites");
      setNotifications((await api.request<typeof notifications>("/notifications")).slice(0, 5));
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
    await cancelReminders().catch(() => {});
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
          {me.role !== "ADMIN" && <Button title="Check in / end my day" onPress={() => router.push("/checkin")} />}
          <Button title="Today's tasks" onPress={() => router.push("/tasks")} />
          <Button title="Incoming stock" onPress={() => router.push("/transfers")} />
          <Button title="Rankings" onPress={() => router.push("/rankings")} />
          {me.role === "STAFF" && <Button title="My progress" onPress={() => router.push("/progress")} />}
          {me.role === "STAFF" && <Button title="Rewards" onPress={() => router.push("/rewards")} />}
          <Button title="Tickets" onPress={() => router.push("/tickets")} />
          {me.role !== "ADMIN" && <Button title="Leave" onPress={() => router.push("/leave")} />}
          {me.role !== "STAFF" && (
            <>
              <Button title="Team today" onPress={() => router.push("/team")} />
              <Button title="New task" onPress={() => router.push("/new-task")} />
              <Button title="Review submissions" onPress={() => router.push("/review")} />
            </>
          )}
          {notifications.length > 0 && <Text style={styles.title} accessibilityRole="header">Recent notifications</Text>}
          {notifications.map((notification) => (
            <Text style={styles.text} key={notification.id}>
              <Text style={styles.label}>{notification.title}</Text>{"\n"}{notification.body}
            </Text>
          ))}
          {noAlerts && <Text style={styles.text}>Notifications are off, so reminders will not ring. Turn them on in your phone settings.</Text>}
          <Button
            title={lockOn ? "Turn off fingerprint lock" : "Lock app with fingerprint"}
            onPress={() => setLock(!lockOn).then(() => setLockOn(!lockOn)).catch((e) => setError(messageOf(e)))}
          />
          <Button title="Log out" onPress={logout} />
        </>
      ) : (
        !error && <Text style={styles.text}>Loading…</Text>
      )}
    </ScrollView>
  );
}
