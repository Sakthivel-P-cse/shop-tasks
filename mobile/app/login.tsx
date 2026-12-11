import { ApiError } from "@shop/shared";
import { router, Stack } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import { signIn } from "../lib/auth";
import { Button, ErrorText, Field, messageOf, styles } from "../lib/ui";

export default function Login() {
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await signIn(phone, password, code || undefined);
      router.replace("/");
    } catch (e) {
      if (e instanceof ApiError && e.code === "TOTP_REQUIRED") setNeedsCode(true);
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ headerBackVisible: false }} />
      <View style={styles.board}>
        <Text style={styles.boardCount}>Shop Tasks</Text>
        <Text style={styles.boardText}>Every task, done on time, with proof.</Text>
      </View>
      <Text style={styles.title}>Log in</Text>
      <Field label="Phone number" value={phone} onChangeText={setPhone} keyboardType="phone-pad" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry />
      {needsCode ? (
        <Field label="Code from your authenticator app" value={code} onChangeText={setCode} keyboardType="number-pad" />
      ) : null}
      <ErrorText message={error} />
      <Button title="Log in" onPress={submit} disabled={busy || !phone || !password} />
    </ScrollView>
  );
}
