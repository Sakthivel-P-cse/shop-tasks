export interface PushMessage {
  to: string;
  title: string;
  body: string;
  urgent: boolean;
  data?: Record<string, string>;
}

export interface PushSender {
  /** One result per message, in the same order. Throws if the service cannot be reached. */
  send(messages: PushMessage[]): Promise<{ ok: boolean; error?: string; ticketId?: string }[]>;
  /** Error code per ticket id (null when delivered). Ids without a receipt yet are left out. */
  receipts(ticketIds: string[]): Promise<Record<string, string | null>>;
}
