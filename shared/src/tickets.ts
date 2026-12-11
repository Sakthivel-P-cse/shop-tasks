import { z } from "zod";

export const ticketCategorySchema = z.enum(["EQUIPMENT", "IT_BILLING", "STOCK", "HR", "CUSTOMER_COMPLAINT", "TASK_DISPUTE"]);
export type TicketCategory = z.infer<typeof ticketCategorySchema>;
export const ticketPrioritySchema = z.enum(["HIGH", "MEDIUM", "LOW"]);
export type TicketPriority = z.infer<typeof ticketPrioritySchema>;
export type TicketStatus = "OPEN" | "ASSIGNED" | "IN_PROGRESS" | "RESOLVED" | "CLOSED" | "REOPENED";

const description = z.string().trim().min(1, "Describe the problem").max(2000);

export const ticketCreateSchema = z.object({
  /** Only admins choose; everyone else raises for their own site. */
  siteId: z.uuid().optional(),
  category: ticketCategorySchema,
  priority: ticketPrioritySchema.default("MEDIUM"),
  description,
  photoKey: z.string().min(1).max(120).optional(),
  /** A damage report: needs the item, how many, and a photo. */
  damage: z.object({ item: z.string().trim().min(1).max(120), quantity: z.number().int().positive().max(1_000_000) }).optional(),
});
export type TicketCreate = z.input<typeof ticketCreateSchema>;

export const problemSchema = z.object({
  category: ticketCategorySchema.default("EQUIPMENT"),
  priority: ticketPrioritySchema.default("MEDIUM"),
  description,
});
export const disputeSchema = z.object({ description });
export const ticketStatusSchema = z.object({ status: z.enum(["IN_PROGRESS", "RESOLVED", "CLOSED", "REOPENED"]) });
export const commentSchema = z.object({ body: z.string().trim().min(1, "Write something").max(2000) });
export const ticketRouteSchema = z.object({
  category: ticketCategorySchema,
  siteId: z.uuid().nullable(),
  assigneeId: z.uuid().nullable(),
});

export interface PublicTicket {
  id: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  description: string;
  item: string | null;
  quantity: number | null;
  runId: string | null;
  level: number;
  dueAt: string;
  createdAt: string;
  hasPhoto: boolean;
  site: { id: string; name: string };
  raisedBy: { id: string; name: string };
  assignee: { id: string; name: string } | null;
}
