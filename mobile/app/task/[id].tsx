import { type Evidence, type Me, type PublicRun } from "@shop/shared";
import * as Crypto from "expo-crypto";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Image, ScrollView, Switch, Text, View } from "react-native";
import { api } from "../../lib/auth";
import { waitForCapture } from "../../lib/capture";
import { readLocation } from "../../lib/location";
import { keepPhoto, queue, uploadPhoto } from "../../lib/offline";
import { canQueue } from "../../lib/queue";
import { Button, colors, ErrorText, Field, messageOf, StatusBadge, styles, TimePlate } from "../../lib/ui";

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
  // One id per task screen: sending again after a bad connection is recognised by the server.
  const submissionId = useRef(Crypto.randomUUID());
  const [photos, setPhotos] = useState<Record<number, string>>({});
  const [numbers, setNumbers] = useState<Record<number, string>>({});
  const [codes, setCodes] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState("");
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
      // Sent back to be redone: the old send id belongs to the previous try.
      if (next.status === "PENDING" && next.reason) submissionId.current = Crypto.randomUUID();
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

  async function capture(mode: "photo" | "code" | "barcode", step: number) {
    router.push({ pathname: "/capture", params: { mode } });
    const result = await waitForCapture();
    if (result?.kind === "photo") setPhotos((p) => ({ ...p, [step]: result.uri }));
    if (result?.kind === "code") setCodes((c) => ({ ...c, [step]: result.value }));
  }

  /** What the person has gathered so far, or a message saying what is still missing. */
  function gather(current: PublicRun): { evidence: Evidence[]; photos: Record<number, string> } | string {
    const evidence: Evidence[] = [];
    const wanted: Record<number, string> = {};
    for (const [step, { proofs, name }] of current.steps.entries()) {
      for (const kind of proofs) {
        if (kind === "PHOTO") {
          if (!photos[step]) return `Take the photo for "${name}".`;
          wanted[evidence.length] = photos[step];
          evidence.push({ step, kind });
        } else if (kind === "NUMBER") {
          const value = Number(numbers[step]);
          if (!numbers[step]?.trim() || !Number.isFinite(value)) return `Enter the number for "${name}".`;
          evidence.push({ step, kind, number: value });
        } else if (kind === "QR") {
          if (!codes[step]) return `Scan the shop code for "${name}".`;
          evidence.push({ step, kind, scanned: codes[step] });
        } else if (kind === "LOCATION") evidence.push({ step, kind });
        else if (kind === "OTP") return "This task needs a customer code, which is not available yet.";
      }
    }
    return { evidence, photos: wanted };
  }

  async function submitWithProof() {
    if (!run) return;
    const gathered = gather(run);
    if (typeof gathered === "string") {
      setError(gathered);
      return;
    }
    setError("");
    setNotice("");
    setBusy(true);
    const { evidence } = gathered;
    try {
      const needsLocation = evidence.some((e) => e.kind === "LOCATION");
      const reading = needsLocation ? await readLocation() : null;
      const sent: Evidence[] = [];
      for (const [i, e] of evidence.entries()) {
        if (e.kind === "PHOTO") sent.push({ ...e, photoKey: await uploadPhoto(run.id, gathered.photos[i]) });
        else if (e.kind === "LOCATION" && reading) sent.push({ ...e, location: reading });
        else sent.push(e);
      }
      const nonce = needsLocation
        ? (await api.request<{ nonce: string }>(`${path}/nonce`, { method: "POST" })).nonce
        : undefined;
      setRun(
        await api.request<PublicRun>(`${path}/submit`, {
          method: "POST",
          body: JSON.stringify({ submissionId: submissionId.current, evidence: sent, nonce }),
        }),
      );
      setChecked([]);
    } catch (e) {
      // No connection: keep it on the phone and send it later, if the task allows that.
      if (e instanceof TypeError && canQueue(run.steps)) {
        const kept: Record<number, string> = {};
        for (const [i, uri] of Object.entries(gathered.photos)) kept[Number(i)] = keepPhoto(uri);
        await queue.enqueue({ submissionId: submissionId.current, runId: run.id, evidence, photos: kept });
        setNotice("No connection. Saved on your phone and it will be sent when you are back online.");
      } else if (e instanceof TypeError) {
        setError("No connection. This task must be sent from the shop with a connection.");
      } else {
        setError(messageOf(e));
      }
    } finally {
      setBusy(false);
    }
  }

  /** "Can't do this" and disputing a rejection both open a ticket. */
  async function raise(kind: "problem" | "dispute") {
    setError("");
    setNotice("");
    setBusy(true);
    try {
      await api.request(`${path}/${kind}`, { method: "POST", body: JSON.stringify({ description: reason.trim() }) });
      setReason("");
      setShowFailure(false);
      setNotice(kind === "problem" ? "Reported. A ticket was raised." : "Dispute sent.");
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function act(action: "claim" | "accept" | "fail") {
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
  // Tasks with a customer's code are done step by step on the delivery screen.
  const delivery = run?.steps.some((step) => step.proofs.includes("OTP")) ?? false;

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: run?.task.title ?? "Task" }} />
      <ErrorText message={error} />
      {!run && (error ? <Button title="Try again" onPress={load} /> : <Text style={styles.text}>Loading…</Text>)}
      {run && (
        <>
          <View style={styles.card}>
            <View style={styles.row}>
              <TimePlate run={run} />
              <View style={styles.grow}>
                <Text style={styles.cardTitle}>{run.task.title}</Text>
                <Text style={styles.muted}>{run.site.name} · {run.date}</Text>
                <StatusBadge status={run.status} />
              </View>
            </View>
            {run.task.details ? <Text style={styles.text}>{run.task.details}</Text> : null}
          </View>
          {run.reason ? <Text style={styles.text}>Reason: {run.reason}</Text> : null}
          {notice ? <Text style={styles.text}>{notice}</Text> : null}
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
              {photoError ? <Button variant="secondary" title="Reload photo" onPress={loadPhoto} /> : null}
              <ErrorText message={playError || (playback.error ? "Could not play the voice note. Try again." : "")} />
              {run.task.hasVoiceNote && (
                <Button
                  variant="secondary"
                  icon={playback.playing ? "stop" : "volume-high"}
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
          {run.task.automatic && <Text style={styles.text}>Created automatically</Text>}
          {mine && run.needsAccept && (
            <Button title="Accept task" onPress={() => act("accept")} disabled={busy} />
          )}
          {run.steps.map((step, index) => (
            <View key={`${index}-${step.name}`} style={[styles.card, styles.row]}>
              <View style={styles.grow}>
                <Text style={styles.label}>{index + 1}. {step.name}</Text>
                <Text style={styles.muted}>Proof: {step.proofs.join(", ").toLowerCase()}</Text>
              </View>
              {mine && active && checkOnly && (
                <Switch
                  trackColor={{ true: colors.action }}
                  accessibilityLabel={`Complete ${step.name}`}
                  value={checked.includes(index)}
                  disabled={busy}
                  onValueChange={(done) => setChecked((current) => done ? [...current, index] : current.filter((item) => item !== index))}
                />
              )}
            </View>
          ))}
          {mine && active && delivery && (
            <Button title="Open delivery" onPress={() => router.push({ pathname: "/delivery/[id]", params: { id: run.id } })} />
          )}
          {mine && active && !delivery && (
            <>
              {!checkOnly &&
                run.steps.map((step, index) => (
                  <View key={`proof-${index}`} style={styles.field}>
                    {step.proofs.includes("PHOTO") && (
                      <>
                        {photos[index] ? <Image alt="Your photo" source={{ uri: photos[index] }} style={{ width: "100%", height: 200 }} resizeMode="contain" /> : null}
                        <Button variant="secondary" icon="camera" title={photos[index] ? "Retake photo" : `Take photo: ${step.name}`} onPress={() => capture("photo", index)} disabled={busy} />
                      </>
                    )}
                    {step.proofs.includes("QR") && (
                      <Button
                        variant="secondary"
                        icon="qr-code"
                        title={codes[index] ? "Code scanned. Scan again" : `${step.scan === "ANY" ? "Scan barcode" : "Scan shop code"}: ${step.name}`}
                        onPress={() => capture(step.scan === "ANY" ? "barcode" : "code", index)}
                        disabled={busy}
                      />
                    )}
                    {step.proofs.includes("NUMBER") && (
                      <Field label={`Number: ${step.name}`} value={numbers[index] ?? ""} onChangeText={(v) => setNumbers((n) => ({ ...n, [index]: v }))} keyboardType="decimal-pad" editable={!busy} />
                    )}
                    {step.proofs.includes("LOCATION") && <Text style={styles.text}>Your location is checked when you submit. Be at the right place.</Text>}
                  </View>
                ))}
              <Button
                title="Submit"
                icon="checkmark"
                onPress={submitWithProof}
                disabled={busy || (checkOnly && checked.length !== run.steps.length)}
              />
              {showFailure ? (
                <>
                  <Field label="Why can't you do this task?" value={reason} onChangeText={setReason} maxLength={500} editable={!busy} multiline />
                  <Button title="Send reason" onPress={() => raise("problem")} disabled={busy || !reason.trim()} />
                  {run.reason ? <Button variant="secondary" title="Dispute the rejection with this text" onPress={() => raise("dispute")} disabled={busy || !reason.trim()} /> : null}
                  <Button variant="quiet" title="Cancel" onPress={() => setShowFailure(false)} disabled={busy} />
                </>
              ) : <Button variant="quiet" title="Can't do this" onPress={() => setShowFailure(true)} disabled={busy} />}
            </>
          )}
        </>
      )}
    </ScrollView>
  );
}
