import type { Me, PublicRun } from "@shop/shared";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Image, ScrollView, Switch, Text, View } from "react-native";
import { api } from "../../lib/auth";
import { Button, ErrorText, Field, messageOf, styles } from "../../lib/ui";

type RunFiles = { referencePhotoUrl: string | null; voiceNoteUrl: string | null };

export default function TaskDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const path = `/runs/${encodeURIComponent(id)}`;
  const [run, setRun] = useState<PublicRun | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [playError, setPlayError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [playingRequest, setPlayingRequest] = useState(false);
  const [checked, setChecked] = useState<number[]>([]);
  const [showFailure, setShowFailure] = useState(false);
  const [reason, setReason] = useState("");
  const player = useAudioPlayer();
  const playback = useAudioPlayerStatus(player);

  const loadPhoto = useCallback(async () => {
    setPhotoError("");
    try {
      const { referencePhotoUrl } = await api.request<RunFiles>(`${path}/files`);
      if (!referencePhotoUrl) throw new Error("Reference photo is unavailable.");
      setPhoto(referencePhotoUrl);
    } catch (e) {
      setPhotoError(messageOf(e));
    }
  }, [path]);

  const load = useCallback(async () => {
    setError("");
    setPhoto(null);
    setPhotoError("");
    try {
      const [next, viewer] = await Promise.all([api.request<PublicRun>(path), api.request<Me>("/me")]);
      setRun(next);
      setMe(viewer);
      if (next.task.hasReferencePhoto && (next.assigneeId === viewer.id || viewer.role !== "STAFF")) {
        await loadPhoto();
      }
    } catch (e) {
      setRun(null);
      setError(messageOf(e));
    }
  }, [loadPhoto, path]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function play() {
    if (playback.playing) {
      player.pause();
      return;
    }
    setPlayingRequest(true);
    setPlayError("");
    try {
      const files = await api.request<RunFiles>(`${path}/files`);
      if (!files.voiceNoteUrl) throw new Error("Voice note is unavailable.");
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      player.replace(files.voiceNoteUrl);
      player.play();
    } catch (e) {
      setPlayError(messageOf(e));
    } finally {
      setPlayingRequest(false);
    }
  }

  async function act(action: "claim" | "submit" | "fail") {
    setError("");
    setBusy(true);
    try {
      const updated = await api.request<PublicRun>(`${path}/${action}`, {
        method: "POST",
        body: action === "fail" ? JSON.stringify({ reason: reason.trim() }) : undefined,
      });
      setRun(updated);
      setReason("");
      setShowFailure(false);
      setChecked([]);
      if (action === "claim" && updated.task.hasReferencePhoto) await loadPhoto();
    } catch (e) {
      if (action === "claim") await load();
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const active = run?.status === "PENDING" || run?.status === "OVERDUE" || run?.status === "IN_PROGRESS";
  const mine = me !== null && run?.assigneeId === me.id;
  const canViewFiles = me !== null && (mine || me.role !== "STAFF");
  const checkOnly = run?.steps.every((step) => step.proofs.every((proof) => proof === "CHECK"));

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: run?.task.title ?? "Task" }} />
      <ErrorText message={error} />
      {!run && (error ? <Button title="Try again" onPress={load} /> : <Text style={styles.text}>Loading…</Text>)}
      {run && (
        <>
          <Text style={styles.text}>{run.site.name} · {run.date} · {run.status.replaceAll("_", " ").toLowerCase()}</Text>
          {run.task.details ? <Text style={styles.text}>{run.task.details}</Text> : null}
          {run.reason ? <Text style={styles.text}>Reason: {run.reason}</Text> : null}
          {canViewFiles && (
            <>
              <ErrorText message={photoError} />
              {photo && (
                <Image
                  alt="Task reference photo"
                  source={{ uri: photo }}
                  style={{ width: "100%", height: 240 }}
                  resizeMode="contain"
                  onError={() => setPhotoError("Could not load the reference photo.")}
                />
              )}
              {photoError ? <Button title="Reload photo" onPress={loadPhoto} /> : null}
              <ErrorText message={playError || (playback.error ? "Could not play the voice note. Try again." : "")} />
              {run.task.hasVoiceNote && (
                <Button
                  title={playback.playing ? "Stop voice note" : "Play voice note"}
                  onPress={play}
                  disabled={playingRequest}
                />
              )}
            </>
          )}
          {active && me?.siteId === run.siteId && run.assigneeId === null && (
            <Button title="Claim task" onPress={() => act("claim")} disabled={busy} />
          )}
          {run.steps.map((step, index) => (
            <View key={`${index}-${step.name}`} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Text style={[styles.text, { flex: 1 }]}>{step.name} · {step.proofs.join(", ")}</Text>
              {mine && active && checkOnly && (
                <Switch
                  accessibilityLabel={`Complete ${step.name}`}
                  value={checked.includes(index)}
                  disabled={busy}
                  onValueChange={(done) => setChecked((current) => done ? [...current, index] : current.filter((item) => item !== index))}
                />
              )}
            </View>
          ))}
          {mine && active && (
            <>
              {checkOnly ? (
                <Button title="Submit" onPress={() => act("submit")} disabled={busy || checked.length !== run.steps.length} />
              ) : <Text style={styles.text}>This task requires proof that this version cannot submit.</Text>}
              {showFailure ? (
                <>
                  <Field label="Why can't you do this task?" value={reason} onChangeText={setReason} maxLength={500} editable={!busy} multiline />
                  <Button title="Send reason" onPress={() => act("fail")} disabled={busy || !reason.trim()} />
                  <Button title="Cancel" onPress={() => setShowFailure(false)} disabled={busy} />
                </>
              ) : <Button title="Can't do this" onPress={() => setShowFailure(true)} disabled={busy} />}
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}
