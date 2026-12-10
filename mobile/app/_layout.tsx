import { router, Stack } from "expo-router";
import { useEffect } from "react";
import { onSignedOut } from "../lib/auth";

export default function Layout() {
  useEffect(() => onSignedOut(() => router.replace("/login")), []);
  return <Stack screenOptions={{ title: "Shop Tasks" }} />;
}
