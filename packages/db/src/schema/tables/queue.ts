import {
  bigint,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { sealed } from "../crypto/columns";

export const queueMessage = pgTable(
  "queue_messages",
  {
    id: uuid().primaryKey(),
    sequence: bigint({ mode: "bigint" }).notNull().generatedAlwaysAsIdentity(),
    queue: text().notNull(),
    body: sealed("body").notNull(),
    groupId: text("group_id").notNull(),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    receipt: uuid(),
    receiveCount: integer("receive_count").notNull().default(0),
  },
  (table) => [
    index("queue_messages_available_idx").on(
      table.queue,
      table.availableAt,
      table.sequence
    ),
    index("queue_messages_group_idx").on(
      table.queue,
      table.groupId,
      table.sequence
    ),
  ]
);

export const queueDeduplication = pgTable(
  "queue_deduplication",
  {
    queue: text().notNull(),
    deduplicationId: text("deduplication_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.queue, table.deduplicationId] }),
    index("queue_deduplication_expiry_idx").on(table.queue, table.expiresAt),
  ]
);
