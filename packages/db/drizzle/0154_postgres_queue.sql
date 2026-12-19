CREATE TABLE "queue_deduplication" (
	"queue" text NOT NULL,
	"deduplication_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "queue_deduplication_queue_deduplication_id_pk" PRIMARY KEY("queue","deduplication_id")
);
--> statement-breakpoint
CREATE TABLE "queue_messages" (
	"id" uuid PRIMARY KEY NOT NULL,
	"sequence" bigint GENERATED ALWAYS AS IDENTITY (sequence name "queue_messages_sequence_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"queue" text NOT NULL,
	"body" "bytea" NOT NULL,
	"group_id" text NOT NULL,
	"available_at" timestamp with time zone NOT NULL,
	"receipt" uuid,
	"receive_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE INDEX "queue_deduplication_expiry_idx" ON "queue_deduplication" USING btree ("queue","expires_at");--> statement-breakpoint
CREATE INDEX "queue_messages_available_idx" ON "queue_messages" USING btree ("queue","available_at","sequence");--> statement-breakpoint
CREATE INDEX "queue_messages_group_idx" ON "queue_messages" USING btree ("queue","group_id","sequence");