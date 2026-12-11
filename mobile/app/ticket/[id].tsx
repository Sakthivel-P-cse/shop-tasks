import type { Me, PublicTicket, TicketStatus } from "@shop/shared";
import { Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Image, ScrollView, Text } from "react-native";
import { api } from "../../lib/auth";
import { Button, ErrorText, Field, messageOf, styles } from "../../lib/ui";

type Detail = PublicTicket & {
  photoUrl: string | null;
  comments: { id: string; body: string; author: { name: string } }[];
};

export default function Ticket() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [ticket, setTicket] = useState<Detail | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [body, setBody] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [t, viewer] = await Promise.all([api.request<Detail>(`/tickets/${id}`), api.request<Me>("/me")]);
      setTicket(t);
      setMe(viewer);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  async function post(path: string, data: object) {
    setError("");
    try {
      await api.request(`/tickets/${id}/${path}`, { method: "POST", body: JSON.stringify(data) });
      setBody("");
      await load();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const isHandler = me?.role === "ADMIN" || ticket?.assignee?.id === me?.id;
  const isRaiser = me?.role === "ADMIN" || ticket?.raisedBy.id === me?.id;
  const move = (status: TicketStatus, title: string) => <Button title={title} onPress={() => post("status", { status })} />;

  return (
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Ticket" }} />
      <ErrorText message={error} />
      {ticket && (
        <>
          <Text style={styles.title}>{ticket.description}</Text>
          <Text style={styles.text}>{ticket.status.replaceAll("_", " ").toLowerCase()} · with {ticket.assignee?.name ?? "nobody"}</Text>
          {ticket.photoUrl ? <Image alt="Ticket photo" source={{ uri: ticket.photoUrl }} style={{ width: "100%", height: 220 }} resizeMode="contain" /> : null}
          {isHandler && ["OPEN", "ASSIGNED", "REOPENED"].includes(ticket.status) && move("IN_PROGRESS", "Start working")}
          {isHandler && ticket.status === "IN_PROGRESS" && move("RESOLVED", "Mark resolved")}
          {isRaiser && ticket.status === "RESOLVED" && move("CLOSED", "Close")}
          {isRaiser && ticket.status === "RESOLVED" && move("REOPENED", "Reopen")}
          {ticket.comments.map((c) => (
            <Text key={c.id} style={styles.text}><Text style={styles.label}>{c.author.name}: </Text>{c.body}</Text>
          ))}
          <Field label="Add a comment" value={body} onChangeText={setBody} multiline maxLength={2000} />
          <Button title="Send" onPress={() => post("comments", { body })} disabled={!body.trim()} />
        </>
      )}
    </ScrollView>
  );
}
