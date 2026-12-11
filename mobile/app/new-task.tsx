import { taskCreateSchema, type Me, type PublicTaskType, type PublicUser, type TaskCreate } from "@shop/shared";
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from "expo-audio";
import { File, UploadType } from "expo-file-system";
import { router, Stack } from "expo-router";
import { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { api } from "../lib/auth";
import { Button, colors, ErrorText, Field, messageOf, styles } from "../lib/ui";

type Site = { id: string; name: string; active: boolean };
type Choices = { taskTypes: PublicTaskType[]; sites: Site[]; users: PublicUser[]; role: Me["role"] };
const contentType = "audio/mp4";

function Choice({ title, selected, disabled, onPress }: { title: string; selected: boolean; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.input, selected && { borderColor: colors.action, backgroundColor: colors.mint }]}
    >
      <Text style={styles.text}>{title}</Text>
    </Pressable>
  );
}

export default function NewTask() {
  const [choices, setChoices] = useState<Choices | null>(null);
  const [taskTypeId, setTaskTypeId] = useState("");
  const [siteId, setSiteId] = useState("");
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  // Automatic: the checked-in person with the fewest open tasks takes it. No assignee is named in advance.
  const [automatic, setAutomatic] = useState(false);
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [deadlineTime, setDeadlineTime] = useState("23:00");
  const [repeat, setRepeat] = useState<TaskCreate["repeat"]>("ONCE");
  const [startToday, setStartToday] = useState(false);
  const [voiceNote, setVoiceNote] = useState<{ uri: string; key?: string } | null>(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY, (status) => {
    if (status.mediaServicesDidReset || status.hasError) {
      setError(status.error || "Recording was interrupted.");
    } else if (status.isFinished && status.url) {
      setVoiceNote({ uri: status.url });
    }
    if (status.isFinished || status.hasError || status.mediaServicesDidReset) {
      setRecording(false);
      void setAudioModeAsync({ allowsRecording: false }).catch((e: unknown) => setError(messageOf(e)));
    }
  });

  async function load() {
    setError("");
    setBusy(true);
    try {
      const [me, taskTypes, sites, users] = await Promise.all([
        api.request<Me>("/me"), api.request<PublicTaskType[]>("/task-types"),
        api.request<Site[]>("/sites"), api.request<PublicUser[]>("/users"),
      ]);
      const activeSites = sites.filter((site) => site.active);
      setSiteId(activeSites.find((site) => site.id === me.siteId)?.id ?? (activeSites.length === 1 ? activeSites[0].id : ""));
      setChoices({ taskTypes: taskTypes.filter((type) => type.active), sites: activeSites, users, role: me.role });
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void load(); }, []);

  async function toggleRecording() {
    setError("");
    setBusy(true);
    try {
      if (recording) {
        await recorder.stop();
        // Android reports success or failure through the recorder listener.
        if (Platform.OS === "ios") {
          if (!recorder.uri) throw new Error("Could not save the recording.");
          setVoiceNote({ uri: recorder.uri });
          setRecording(false);
          await setAudioModeAsync({ allowsRecording: false });
        }
      } else {
        const permission = await AudioModule.requestRecordingPermissionsAsync();
        if (!permission.granted) throw new Error("Enable microphone access to record a voice note.");
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        recorder.record({ forDuration: 120 });
        setRecording(true);
      }
    } catch (e) {
      setRecording(false);
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  async function create() {
    if (!taskTypeId || !siteId) {
      setError("Choose a task type and site.");
      return;
    }
    const input = taskCreateSchema.safeParse({
      taskTypeId,
      siteId,
      assigneeId: automatic ? null : assigneeId,
      assignMode: automatic ? "AUTO" : undefined,
      title,
      details,
      deadlineTime,
      repeat,
      startToday,
    });
    if (!input.success) {
      setError(input.error.issues[0].message);
      return;
    }
    setError("");
    setBusy(true);
    try {
      let voiceNoteKey = voiceNote?.key;
      if (voiceNote && !voiceNoteKey) {
        const file = new File(voiceNote.uri);
        const bytes = file.size;
        if (!bytes) throw new Error("The recording is empty. Record the voice note again.");
        if (bytes > 3 * 1024 * 1024) throw new Error("The voice note must be 3 MB or smaller.");
        const { key, url } = await api.request<{ key: string; url: string }>("/files/upload-url", {
          method: "POST", body: JSON.stringify({ kind: "voice", contentType, bytes }),
        });
        const result = await file.upload(url, {
          httpMethod: "PUT",
          uploadType: UploadType.BINARY_CONTENT,
          headers: { "Content-Type": contentType, "Content-Length": String(bytes) },
        });
        if (result.status < 200 || result.status >= 300) throw new Error("Could not upload the voice note. Try again.");
        voiceNoteKey = key;
        setVoiceNote({ ...voiceNote, key });
      }
      await api.request("/tasks", { method: "POST", body: JSON.stringify({ ...input.data, voiceNoteKey }) });
      router.dismissTo("/");
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  const assignees = choices?.users.filter((user) => user.active && user.siteId === siteId && (choices.role === "ADMIN" || user.role === "STAFF"));
  const formLocked = busy || recording;

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "New task" }} />
      <ErrorText message={error} />
      {!choices && (error ? <Button title="Try again" onPress={load} disabled={busy} /> : <Text style={styles.text}>Loading…</Text>)}
      {choices && (
        <>
          <View style={styles.field} accessibilityRole="radiogroup">
            <Text style={styles.label}>Task type</Text>
            {choices.taskTypes.length === 0 && <Text style={styles.text}>An administrator must create an active task type.</Text>}
            {choices.taskTypes.map((type) => (
              <Choice key={type.id} title={type.name} selected={taskTypeId === type.id} disabled={formLocked} onPress={() => setTaskTypeId(type.id)} />
            ))}
          </View>
          <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} editable={!formLocked} />
          <Field label="Details (optional)" value={details} onChangeText={setDetails} maxLength={2000} editable={!formLocked} multiline />
          <View style={styles.field} accessibilityRole="radiogroup">
            <Text style={styles.label}>Site</Text>
            {choices.sites.length === 0 && <Text style={styles.text}>No active sites.</Text>}
            {choices.sites.map((site) => (
              <Choice key={site.id} title={site.name} selected={siteId === site.id} disabled={formLocked} onPress={() => {
                if (siteId !== site.id) {
                  setAssigneeId(null);
                  setAutomatic(false);
                }
                setSiteId(site.id);
              }} />
            ))}
          </View>
          {siteId ? (
            <View style={styles.field} accessibilityRole="radiogroup">
              <Text style={styles.label}>Assignee</Text>
              <Choice title="Open to the site" selected={assigneeId === null && !automatic} disabled={formLocked} onPress={() => { setAssigneeId(null); setAutomatic(false); }} />
              <Choice title="Automatic (fewest open tasks)" selected={automatic} disabled={formLocked} onPress={() => { setAssigneeId(null); setAutomatic(true); }} />
              {assignees?.map((user) => (
                <Choice key={user.id} title={user.name} selected={assigneeId === user.id} disabled={formLocked} onPress={() => { setAutomatic(false); setAssigneeId(user.id); }} />
              ))}
            </View>
          ) : null}
          <Field label="Deadline (HH:mm IST)" value={deadlineTime} onChangeText={setDeadlineTime} maxLength={5} editable={!formLocked} />
          <View style={styles.field} accessibilityRole="radiogroup">
            <Text style={styles.label}>Repeat</Text>
            <Choice title="Once" selected={repeat === "ONCE"} disabled={formLocked} onPress={() => setRepeat("ONCE")} />
            <Choice title="Daily" selected={repeat === "DAILY"} disabled={formLocked} onPress={() => setRepeat("DAILY")} />
            <Choice title="Weekly" selected={repeat === "WEEKLY"} disabled={formLocked} onPress={() => setRepeat("WEEKLY")} />
            <Choice title="Monthly" selected={repeat === "MONTHLY"} disabled={formLocked} onPress={() => setRepeat("MONTHLY")} />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Switch accessibilityLabel="Start today" value={startToday} onValueChange={setStartToday} disabled={formLocked} />
            <Text style={styles.text}>Start today</Text>
          </View>
          {Platform.OS === "web" ? <Text style={styles.text}>Voice recording is available on Android and iOS.</Text> : (
            <>
              {voiceNote && !recording && <Text style={styles.text}>Voice note ready.</Text>}
              <Button variant="secondary" icon="mic" title={recording ? "Stop recording" : voiceNote ? "Record again" : "Record voice note (up to 2 minutes)"} onPress={toggleRecording} disabled={busy} />
              {voiceNote && !recording && <Button variant="quiet" title="Remove voice note" onPress={() => setVoiceNote(null)} disabled={busy} />}
            </>
          )}
          <Button title="Create task" onPress={create} disabled={formLocked || !choices.taskTypes.length || !choices.sites.length} />
        </>
      )}
    </ScrollView>
  );
}
