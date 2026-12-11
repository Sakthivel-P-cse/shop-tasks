import type { PublicTicket, TicketCategory } from "@shop/shared";
import { File } from "expo-file-system";
import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Image, ScrollView, Switch, Text, View } from "react-native";
import { api } from "../lib/auth";
import { waitForCapture } from "../lib/capture";
import { Button, ErrorText, Field, messageOf, styles } from "../lib/ui";

const CATEGORIES: TicketCategory[] = ["EQUIPMENT", "IT_BILLING", "STOCK", "HR", "CUSTOMER_COMPLAINT"];
const label = (v: string) => v.replaceAll("_", " ").toLowerCase();

async function uploadTicketPhoto(uri: string): Promise<string> {
  const bytes = await new File(uri).arrayBuffer();
  const { key, url } = await api.request<{ key: string; url: string }>("/files/upload-url", {
    method: "POST",
    body: JSON.stringify({ kind: "ticket", contentType: "image/jpeg", bytes: bytes.byteLength }),
  });
  const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: bytes });
  if (!res.ok) throw new Error("The photo did not upload");
  return key;
}

export default function Tickets() {
  const [tickets, setTickets] = useState<PublicTicket[]>([]);
  const [category, setCategory] = useState<TicketCategory>("EQUIPMENT");
  const [description, setDescription] = useState("");
  const [damage, setDamage] = useState(false);
  const [item, setItem] = useState("");
  const [quantity, setQuantity] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setTickets(await api.request<PublicTicket[]>("/tickets"));
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function takePhoto() {
    router.push({ pathname: "/capture", params: { mode: "photo" } });
    const result = await waitForCapture();
    if (result?.kind === "photo") setPhoto(result.uri);
  }

  async function raise() {
    setError("");
    setBusy(true);
    try {
      await api.request("/tickets", {
        method: "POST",
        body: JSON.stringify({
          category,
          description,
          photoKey: photo ? await uploadTicketPhoto(photo) : undefined,
          damage: damage ? { item, quantity: Number(quantity) } : undefined,
        }),
      });
      setDescription("");
      setPhoto(null);
      setDamage(false);
      setItem("");
      setQuantity("");
      await load();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Tickets" }} />
      <ErrorText message={error} />
      <Text style={styles.title}>Raise a ticket</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Text style={styles.text}>Report damaged goods</Text>
        <Switch accessibilityLabel="Report damaged goods" value={damage} onValueChange={setDamage} />
      </View>
      {damage ? (
        <>
          <Field label="Item" value={item} onChangeText={setItem} />
          <Field label="How many" value={quantity} onChangeText={setQuantity} keyboardType="number-pad" />
        </>
      ) : (
        CATEGORIES.map((c) => <Button key={c} variant={c === category ? "primary" : "secondary"} title={`${c === category ? "✓ " : ""}${label(c)}`} onPress={() => setCategory(c)} />)
      )}
      <Field label="What is the problem?" value={description} onChangeText={setDescription} multiline maxLength={2000} />
      {photo ? <Image alt="Your photo" source={{ uri: photo }} style={{ width: "100%", height: 200 }} resizeMode="contain" /> : null}
      <Button variant="secondary" icon="camera" title={photo ? "Retake photo" : "Add photo"} onPress={takePhoto} />
      <Button title="Send ticket" onPress={raise} disabled={busy || !description.trim()} />
      <Text style={styles.title}>Your tickets</Text>
      {tickets.map((t) => (
        <View key={t.id} style={styles.field}>
          <Button variant="secondary" title={t.description.slice(0, 60)} onPress={() => router.push({ pathname: "/ticket/[id]", params: { id: t.id } })} />
          <Text style={styles.text}>{label(t.status)} · with {t.assignee?.name ?? "nobody"}</Text>
        </View>
      ))}
    </ScrollView>
  );
}
