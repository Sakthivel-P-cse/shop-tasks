import { AnekLatin_400Regular, AnekLatin_600SemiBold, AnekLatin_800ExtraBold, useFonts } from "@expo-google-fonts/anek-latin";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { AppState, View } from "react-native";
import { onSignedOut } from "../lib/auth";
import { isLockOn, unlock } from "../lib/lock";
import { Button, colors, fonts, styles, wash } from "../lib/ui";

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

  // A font that fails to load must not lock people out: carry on with the system font.
  const [fontsLoaded, fontError] = useFonts({ AnekLatin_400Regular, AnekLatin_600SemiBold, AnekLatin_800ExtraBold });
  if (!fontsLoaded && !fontError) return null;

  if (locked) {
    return (
      <View style={[styles.screen, { flex: 1, justifyContent: "center" }]}>
        <Button title="Unlock" onPress={() => unlock().then((ok) => ok && setLocked(false))} />
      </View>
    );
  }
  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          title: "Shop Tasks",
          headerStyle: { backgroundColor: colors.board },
          headerTintColor: colors.white,
          headerTitleStyle: { fontFamily: fonts.bold },
          contentStyle: { backgroundColor: colors.ground, backgroundImage: wash },
        }}
      />
    </>
  );
}
