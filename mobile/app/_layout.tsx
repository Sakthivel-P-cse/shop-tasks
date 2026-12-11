import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { onSignedOut } from "../lib/auth";
import { isLockOn, unlock } from "../lib/lock";
import { Button, styles } from "../lib/ui";

export default function Layout() {
  useEffect(() => onSignedOut(() => router.replace("/login")), []);

  // Optional fingerprint lock: asked when the app opens and when it comes back from the background.
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const ask = async () => {
      if (!(await isLockOn())) return;
      setLocked(true);
      if (await unlock()) setLocked(false);
    };
    void ask();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") void isLockOn().then((on) => on && setLocked(true));
    });
    return () => sub.remove();
  }, []);

  if (locked) {
    return (
      <View style={[styles.screen, { flex: 1, justifyContent: "center" }]}>
        <Button title="Unlock" onPress={() => unlock().then((ok) => ok && setLocked(false))} />
      </View>
    );
  }
  return <Stack screenOptions={{ title: "Shop Tasks" }} />;
}
