export interface SmsSender {
  send(phone: string, text: string): Promise<void>;
}

const KEEP = 50;

/**
 * Stands in until an SMS provider is chosen. Nothing is sent to the customer.
 * It keeps the last few messages in memory (lost on restart). In production the six digits are
 * blanked, so a customer code cannot be read back from here either. OTP cannot go live until a real sender replaces this.
 */
export class DevSmsSender implements SmsSender {
  readonly records: { phone: string; text: string; at: Date }[] = [];

  async send(phone: string, text: string): Promise<void> {
    const kept = process.env.NODE_ENV === "production" ? text.replace(/\d{6}/, "******") : text;
    this.records.push({ phone, text: kept, at: new Date() });
    if (this.records.length > KEEP) this.records.shift();
  }
}

export const smsSender: SmsSender = new DevSmsSender();
