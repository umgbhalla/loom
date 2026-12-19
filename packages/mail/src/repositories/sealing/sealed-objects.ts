import { orgScope } from "@avazal/crypto/scopes/scope";
import { Cipher } from "@avazal/crypto/sealing/cipher";
import type { SealedBlobs } from "@avazal/crypto/sealing/sealed-registry";
import type { AttachmentKey } from "@avazal/schema/mail/content/attachment";
import { Effect } from "effect";
import type {
  ObjectBackend,
  ObjectStorage,
} from "../../services/attachments/attachment-store";

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const objectAad = (key: AttachmentKey) => `mail_attachments:object:${key}`;

const grantAad = (key: AttachmentKey) => `mail_attachments:upload:${key}`;

const scopeOf = (key: AttachmentKey) => orgScope(key.split("/")[1] ?? "");

export const AttachmentObjects: SealedBlobs = {
  name: "mail_attachments",
  scope: orgScope,
};

export const sealedStorage = (backend: ObjectBackend) =>
  Effect.map(
    Cipher,
    (cipher): ObjectStorage => ({
      objects: {
        ...backend,
        put: (key, object) =>
          cipher.seal(scopeOf(key), objectAad(key), object.bytes).pipe(
            Effect.orDie,
            Effect.flatMap((sealed) =>
              backend.put(key, { ...object, bytes: sealed })
            )
          ),
        get: (key) =>
          backend
            .get(key)
            .pipe(
              Effect.flatMap((sealed) =>
                Effect.orDie(cipher.open(objectAad(key), sealed))
              )
            ),
      },
      grants: {
        issue: (key, userId) =>
          cipher.seal(scopeOf(key), grantAad(key), encoder.encode(userId)).pipe(
            Effect.map((sealed) => Buffer.from(sealed).toString("base64url")),
            Effect.orDie
          ),
        verify: (key, userId, grant) =>
          cipher
            .open(
              grantAad(key),
              new Uint8Array(Buffer.from(grant, "base64url"))
            )
            .pipe(
              Effect.map((storedUser) => decoder.decode(storedUser) === userId),
              Effect.catchTags({
                OpenError: () => Effect.succeed(false),
                KeyDestroyed: () => Effect.succeed(false),
              }),
              Effect.orDie
            ),
      },
    })
  );
