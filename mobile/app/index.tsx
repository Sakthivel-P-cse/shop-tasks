import type { Me, Progress, PublicRun } from "@shop/shared";
import { ApiError, badgeNames, summarizeDay, supportLink } from "@shop/shared";
import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Linking, ScrollView, Text, View } from "react-native";
import { api, signOut } from "../lib/auth";
import { isLockOn, setLock } from "../lib/lock";
import { cancelReminders, setUpNotifications } from "../lib/notifications";
import { portalPages } from "../lib/portal-pages";
import { Button, DayBoard, ErrorText, messageOf, styles, TaskCard, Tile } from "../lib/ui";

const supportEmail = process.env.EXPO_PUBLIC_SUPPORT_EMAIL;

export default function Home() {
  const [me, setMe] = useState<Me | null>(null);
  const [site, setSite] = useState("");
  const [error, setError] = useState("");
  const [runs, setRuns] = useState<PublicRun[]>([]);
  const [lockOn, setLockOn] = useState(false);
  const [noAlerts, setNoAlerts] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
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
      // The day summary is a bonus: if it fails, the menu below still works.
      void api.request<PublicRun[]>("/runs").then(setRuns).catch(() => {});
      if (next.role === "STAFF") void api.request<Progress>("/progress").then(setProgress).catch(() => {});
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

  // The earliest task still waiting on this person (late ones are the earliest).
  const next = summarizeDay(runs).stops.find(
    (run) => run.assigneeId === me?.id && ["OVERDUE", "IN_PROGRESS", "PENDING"].includes(run.status),
  );

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <ErrorText message={error} />
      {error ? <Button title="Try again" onPress={load} /> : null}
      {me ? (
        <>
          <View>
            <Text style={styles.title}>{me.name}</Text>
            <Text style={styles.muted}>
              {me.role.charAt(0) + me.role.slice(1).toLowerCase()} · {site}
            </Text>
          </View>
          {runs.length > 0 && <DayBoard runs={runs} title="Today" />}
          {progress && (
            <View style={styles.card}>
              <Text style={styles.label}>
                {progress.streak > 0 ? `🔥 ${progress.streak} day${progress.streak === 1 ? "" : "s"} in a row on time` : "Finish today on time to start a streak"}
              </Text>
              <Text style={styles.muted}>
                {progress.balance} points
                {progress.badges.length > 0 && ` · ${progress.badges.map((b) => `🏅 ${badgeNames[b.kind]}`).join("  ")}`}
              </Text>
            </View>
          )}
          {next && (
            <TaskCard
              run={next}
              detail="Next up"
              onPress={() => router.push({ pathname: "/task/[id]", params: { id: next.id } })}
            />
          )}
          {me.role !== "ADMIN" && <Button title="Check in / end my day" icon="location" onPress={() => router.push("/checkin")} />}
          <View style={styles.grid}>
            <Tile title="Today's tasks" icon="list" onPress={() => router.push("/tasks")} />
            {me.role !== "STAFF" && (
              <>
                <Tile title="Team today" icon="people" onPress={() => router.push("/team")} />
                <Tile title="New task" icon="add-circle" onPress={() => router.push("/new-task")} />
                <Tile title="Review submissions" icon="eye" onPress={() => router.push("/review")} />
              </>
            )}
            <Tile title="Incoming stock" icon="cube" onPress={() => router.push("/transfers")} />
            <Tile title="Tickets" icon="chatbubbles" onPress={() => router.push("/tickets")} />
            <Tile title="Rankings" icon="trophy" onPress={() => router.push("/rankings")} />
            {me.role === "STAFF" && <Tile title="My progress" icon="trending-up" onPress={() => router.push("/progress")} />}
            {me.role === "STAFF" && <Tile title="Rewards" icon="gift" onPress={() => router.push("/rewards")} />}
            {me.role !== "ADMIN" && <Tile title="Leave" icon="calendar" onPress={() => router.push("/leave")} />}
          </View>
          {me.role !== "STAFF" && (
            <>
              <Text style={styles.title} accessibilityRole="header">Management</Text>
              <View style={styles.grid}>
                {portalPages
                  .filter((page) => me.role === "ADMIN" || !("adminOnly" in page))
                  .map((page) => (
                    <Tile
                      key={page.path}
                      title={page.title}
                      icon={page.icon}
                      onPress={() => router.push({ pathname: "/portal", params: { path: page.path } })}
                    />
                  ))}
              </View>
            </>
          )}
          {noAlerts && <Text style={styles.error}>Notifications are off, so reminders will not ring. Turn them on in your phone settings.</Text>}
          {notifications.length > 0 && <Text style={styles.title} accessibilityRole="header">Recent notifications</Text>}
          {notifications.map((notification) => (
            <View style={styles.card} key={notification.id}>
              <Text style={styles.label}>{notification.title}</Text>
              <Text style={styles.muted}>{notification.body}</Text>
            </View>
          ))}
          <Button
            variant="quiet"
            icon="finger-print"
            title={lockOn ? "Turn off fingerprint lock" : "Lock app with fingerprint"}
            onPress={() => setLock(!lockOn).then(() => setLockOn(!lockOn)).catch((e) => setError(messageOf(e)))}
          />
          {supportEmail && (
            <Button
              variant="quiet"
              icon="mail-outline"
              title="Report a problem"
              onPress={() =>
                Linking.openURL(supportLink(supportEmail, { from: "phone app", screen: "Home", role: me.role }))
                  .catch(() => setError(`No email app on this phone. Write to ${supportEmail}`))
              }
            />
          )}
          <Button variant="quiet" icon="log-out-outline" title="Log out" onPress={logout} />
        </>
      ) : (
        !error && <Text style={styles.text}>Loading…</Text>
      )}
    </ScrollView>
  );
}
