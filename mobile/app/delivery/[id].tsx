import { type Evidence, type Me, type PublicRun } from "@shop/shared";
import * as Crypto from "expo-crypto";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ScrollView, Text } from "react-native";
import { api } from "../../lib/auth";
import { readLocation } from "../../lib/location";
import { Button, ErrorText, Field, messageOf, styles } from "../../lib/ui";

const POSITION_EVERY_MS = 30_000;

type Item = Omit<Evidence, "step">;

/** A delivery is sent one step at a time, online only: the customer's code is never saved for later. */
export default function DeliveryScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const path = `/runs/${encodeURIComponent(id)}`;
  const [run, setRun] = useState<PublicRun | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [cash, setCash] = useState("");
  const [sharing, setSharing] = useState(false);
  const [reason, setReason] = useState("");
  const [showFailure, setShowFailure] = useState(false);
  // One id per step: sending the same step again after a bad connection is recognised by the server.
  const sendIds = useRef<Record<number, string>>({});

  const load = useCallback(async () => {
    setError("");
    try {
      const [next, viewer] = await Promise.all([api.request<PublicRun>(path), api.request<Me>("/me")]);
      // Sent back to the start: the old send ids belong to the previous try.
      if (next.status === "PENDING" && next.reason) sendIds.current = {};
      setRun(next);
      setMe(viewer);
    } catch (e) {
      setRun(null);
      setError(messageOf(e));
    }
  }, [path]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  // Position is sent only while this screen is open and the delivery is in progress. No background tracking.
  useFocusEffect(
    useCallback(() => {
      if (!run || me?.id !== run.assigneeId || run.status !== "IN_PROGRESS") {
        setSharing(false);
        return;
      }
      let stopped = false;
      const send = async () => {
        try {
          const { lat, lng, accuracyM } = await readLocation();
          await api.request(`${path}/position`, { method: "POST", body: JSON.stringify({ lat, lng, accuracyM }) });
          if (!stopped) setSharing(true);
        } catch (e) {
          if (!stopped) {
            setSharing(false);
            setError(messageOf(e));
          }
        }
      };
      void send();
      const timer = setInterval(() => void send(), POSITION_EVERY_MS);
      return () => {
        stopped = true;
        clearInterval(timer);
        setSharing(false);
      };
    }, [run, me, path]),
  );

  async function submitStep() {
    if (!run) return;
    const index = run.stepsDone;
    const step = run.steps[index];
    if (!step) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const evidence: Item[] = [];
      let nonce: string | undefined;
      if (step.proofs.includes("LOCATION")) {
        evidence.push({ kind: "LOCATION", location: await readLocation() });
        nonce = (await api.request<{ nonce: string }>(`${path}/nonce`, { method: "POST" })).nonce;
      }
      if (step.proofs.includes("NUMBER")) {
        const value = Number(cash);
        if (!cash.trim() || !Number.isFinite(value)) throw new Error("Enter the cash collected.");
        evidence.push({ kind: "NUMBER", number: value });
      }
      if (step.proofs.includes("OTP")) {
        if (!/^\d{6}$/.test(code)) throw new Error("Enter the 6-digit code the customer gives you.");
        evidence.push({ kind: "OTP", code });
      }
      sendIds.current[index] ??= Crypto.randomUUID();
      const next = await api.request<PublicRun>(`${path}/steps/${index}`, {
        method: "POST",
        body: JSON.stringify({ submissionId: sendIds.current[index], evidence, nonce }),
      });
      setRun(next);
      setCode("");
      setCash("");
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError("");
    try {
      setRun(await api.request<PublicRun>(`${path}/otp/resend`, { method: "POST" }));
      setNotice("A new code was sent to the customer.");
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function fail() {
    setBusy(true);
    setError("");
    try {
      setRun(await api.request<PublicRun>(`${path}/fail`, { method: "POST", body: JSON.stringify({ reason: reason.trim() }) }));
      setShowFailure(false);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const open = run?.status === "PENDING" || run?.status === "IN_PROGRESS" || run?.status === "OVERDUE";
  const current = run && run.stepsDone < run.steps.length ? run.steps[run.stepsDone] : undefined;
  const mine = run !== null && me?.id === run.assigneeId;

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: run?.task.title ?? "Delivery" }} />
      <ErrorText message={error} />
      {!run && (error ? <Button title="Try again" onPress={load} /> : <Text style={styles.text}>Loading…</Text>)}
      {run && (
        <>
          <Text style={styles.text}>{run.site.name} · {run.date} · {run.status.replaceAll("_", " ").toLowerCase()}</Text>
          {run.task.address ? <Text style={styles.text}>Deliver to: {run.task.address}</Text> : null}
          {run.task.customerPhone ? <Text style={styles.text}>Customer: {run.task.customerPhone}</Text> : null}
          {run.task.cashDue !== null ? <Text style={styles.text}>Cash due: {run.task.cashDue}</Text> : null}
          {run.flagReason ? <Text style={styles.text}>Flagged for review: {run.flagReason}</Text> : null}
          {sharing && <Text style={styles.text}>Your location is being shared</Text>}
          <Text style={styles.text}>{notice}</Text>
          {mine && open && current && (
            <>
              <Text style={styles.text}>Next: {current.name}</Text>
              {current.proofs.some((p) => p === "PHOTO" || p === "QR") && (
                <Text style={styles.text}>This step needs the task screen.</Text>
              )}
              {current.proofs.includes("LOCATION") && <Text style={styles.text}>Your location is checked when you submit.</Text>}
              {current.proofs.includes("NUMBER") && (
                <Field label="Cash collected" value={cash} onChangeText={setCash} keyboardType="decimal-pad" editable={!busy} />
              )}
              {current.proofs.includes("OTP") && (
                <>
                  <Field label="Customer's 6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} editable={!busy} />
                  <Button title="Send a new code" onPress={resend} disabled={busy} />
                </>
              )}
              <Button title="Submit step" onPress={submitStep} disabled={busy} />
              {showFailure ? (
                <>
                  <Field label="Why can't you complete this?" value={reason} onChangeText={setReason} maxLength={500} multiline editable={!busy} />
                  <Button title="Send reason" onPress={fail} disabled={busy || !reason.trim()} />
                  <Button title="Cancel" onPress={() => setShowFailure(false)} disabled={busy} />
                </>
              ) : (
                <Button title="Can't complete" onPress={() => setShowFailure(true)} disabled={busy} />
              )}
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}
