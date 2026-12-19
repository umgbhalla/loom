import { orgScope } from "@avazal/crypto/scopes/scope";
import { Cipher } from "@avazal/crypto/sealing/cipher";
import { sealedTable } from "@avazal/crypto/sealing/sealed-table";
import { queueMessage } from "@avazal/db/schema";
import { Effect, Schema } from "effect";

const scope = orgScope("local-queue");
export const QueueMessages = sealedTable(queueMessage, {
  scope: ["localQueue", () => scope],
  rowId: ["id"],
  cells: { body: Schema.String },
});
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const queueBody = Effect.map(Cipher, (cipher) => ({
  seal: (id: string, body: string) =>
    cipher.seal(scope, QueueMessages.aad("body", { id }), encoder.encode(body)),
  open: (id: string, bytes: Uint8Array) =>
    Effect.map(cipher.open(QueueMessages.aad("body", { id }), bytes), (body) =>
      decoder.decode(body)
    ),
}));
