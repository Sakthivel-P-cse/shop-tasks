import { CONSENT_TEXT, type Me } from "@shop/shared";
import { router, Stack } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text } from "react-native";
import { api } from "../lib/auth";
import { Button, ErrorText, Field, messageOf, styles } from "../lib/ui";

const post = <T,>(path: string, body?: unknown) =>
  api.request<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined });

export default function Onboarding() {
  const [me, setMe] = useState<Me | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [secret, setSecret] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const m = await api.request<Me>("/me");
      if (!m.mustChangePassword && !m.totpRequired && !m.consentRequired) router.replace("/");
      else setMe(m);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ headerBackVisible: false }} />
      {!me ? (
        <Text style={styles.text}>Loading…</Text>
      ) : me.mustChangePassword ? (
        <>
          <Text style={styles.title}>Choose a new password</Text>
          <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry />
          <Field label="New password (at least 8 characters)" value={next} onChangeText={setNext} secureTextEntry />
          <Button
            title="Save password"
            onPress={() => run(() => post("/auth/change-password", { currentPassword: current, newPassword: next }))}
          />
        </>
      ) : me.totpRequired ? (
        <>
          <Text style={styles.title}>Set up two-step login</Text>
          {!secret ? (
            <Button
              title="Show key"
              onPress={() => run(async () => setSecret((await post<{ secret: string }>("/auth/totp/setup")).secret))}
            />
          ) : (
            <>
              <Text style={styles.text}>Type this key into an authenticator app:</Text>
              <Text selectable style={styles.text}>
                {secret}
              </Text>
              <Field label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" />
              <Button title="Turn on" onPress={() => run(() => post("/auth/totp/confirm", { code }))} />
            </>
          )}
        </>
      ) : (
        <>
          <Text style={styles.title}>Location notice</Text>
          <Text style={styles.text}>{CONSENT_TEXT}</Text>
          <Button title="I agree" onPress={() => run(() => post("/me/consent"))} />
        </>
      )}
      <ErrorText message={error} />
      {error && !me ? <Button title="Try again" onPress={() => run(async () => {})} /> : null}
    </ScrollView>
  );
}
