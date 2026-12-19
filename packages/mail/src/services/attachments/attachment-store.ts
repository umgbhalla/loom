import { makeBrandedId } from "@avazal/schema/ids/make-id";
import { attachmentContentPath } from "@avazal/schema/mail/api/attachments";
import {
  type Attachment,
  AttachmentId,
  type AttachmentKey,
  type AttachmentUpload,
  type AttachmentUploadRequest,
  attachmentKey,
  belongsTo,
} from "@avazal/schema/mail/content/attachment";
import type { Session } from "@avazal/schema/principal";
import { Context, Effect, Option } from "effect";
import {
  type AttachmentMissing,
  type AttachmentsOverLimit,
  ForeignAttachment,
  overLimit,
  UploadRefused,
} from "../../domain/attachment";
import type { ProviderAttachment } from "../../ports/mail-provider";

interface StoredObject {
  readonly contentType: string;
  readonly size: number;
}

export interface ObjectBody extends StoredObject {
  readonly bytes: Uint8Array;
}

export interface ObjectBackend {
  readonly delete: (key: AttachmentKey) => Effect.Effect<void>;
  readonly get: (
    key: AttachmentKey
  ) => Effect.Effect<Uint8Array, AttachmentMissing>;
  readonly head: (
    key: AttachmentKey
  ) => Effect.Effect<Option.Option<StoredObject>>;
  readonly put: (key: AttachmentKey, object: ObjectBody) => Effect.Effect<void>;
}

interface UploadGrants {
  readonly issue: (
    key: AttachmentKey,
    userId: string,
    object: StoredObject
  ) => Effect.Effect<string>;
  readonly verify: (
    key: AttachmentKey,
    userId: string,
    grant: string,
    object: StoredObject
  ) => Effect.Effect<boolean>;
}

export interface ObjectStorage {
  readonly grants: UploadGrants;
  readonly objects: ObjectBackend;
}

interface UploadedFile {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export interface AttachmentStoreShape {
  readonly copy: (
    actor: Session,
    from: Attachment
  ) => Effect.Effect<Attachment, ForeignAttachment | AttachmentMissing>;
  readonly delete: (
    actor: Session,
    key: AttachmentKey
  ) => Effect.Effect<void, ForeignAttachment>;
  readonly downloadGrant?: (
    actor: Session,
    messageId: string,
    index: number,
    grant: string | null
  ) => Effect.Effect<string | boolean>;
  readonly get: (
    key: AttachmentKey
  ) => Effect.Effect<Uint8Array, AttachmentMissing>;
  readonly head: (
    actor: Session,
    key: AttachmentKey
  ) => Effect.Effect<Option.Option<StoredObject>, ForeignAttachment>;
  readonly presignUpload: (
    actor: Session,
    request: AttachmentUploadRequest
  ) => Effect.Effect<AttachmentUpload, AttachmentsOverLimit>;
  readonly put: (
    actor: Session,
    file: ProviderAttachment
  ) => Effect.Effect<Attachment>;
  readonly upload: (
    actor: Session,
    id: AttachmentId,
    grant: string,
    file: UploadedFile
  ) => Effect.Effect<void, AttachmentsOverLimit | UploadRefused>;
}

export class AttachmentStore extends Context.Tag(
  "@avazal/mail/AttachmentStore"
)<AttachmentStore, AttachmentStoreShape>() {}

const newAttachmentId = makeBrandedId(AttachmentId, "att");

const uploadPath = (id: AttachmentId, grant: string) =>
  `${attachmentContentPath(id)}?grant=${grant}`;

const byOrganization = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  actor: Session
) => Effect.annotateLogs(effect, { organizationId: actor.organizationId });

export const makeAttachmentStore = ({
  objects: backend,
  grants,
}: ObjectStorage): AttachmentStoreShape => {
  const newKey = (actor: Session) =>
    Effect.map(newAttachmentId, (id) =>
      attachmentKey(actor.organizationId, id)
    );

  const owned = (actor: Session, key: AttachmentKey) =>
    belongsTo(actor.organizationId, key)
      ? Effect.succeed(key)
      : Effect.fail(new ForeignAttachment({ key }));

  const store = (key: AttachmentKey, bytes: Uint8Array, contentType: string) =>
    backend.put(key, { bytes, contentType, size: bytes.byteLength });

  const get = (key: AttachmentKey) =>
    backend.get(key).pipe(Effect.withSpan("AttachmentStore.get"));

  const presignUpload = Effect.fn("AttachmentStore.presignUpload")(function* (
    actor: Session,
    request: AttachmentUploadRequest
  ) {
    const tooLarge = overLimit([request]);
    if (Option.isSome(tooLarge)) {
      return yield* tooLarge.value;
    }
    const id = yield* newAttachmentId;
    const key = attachmentKey(actor.organizationId, id);
    return {
      attachment: { key, ...request },
      url: uploadPath(id, yield* grants.issue(key, actor.userId, request)),
      headers: { "Content-Type": request.contentType },
    };
  }, byOrganization);

  const upload = Effect.fn("AttachmentStore.upload")(function* (
    actor: Session,
    id: AttachmentId,
    grant: string,
    file: UploadedFile
  ) {
    const key = attachmentKey(actor.organizationId, id);
    const valid = yield* grants.verify(key, actor.userId, grant, {
      size: file.bytes.byteLength,
      contentType: file.contentType,
    });
    if (!valid) {
      return yield* new UploadRefused({ key, reason: "grant" });
    }
    if (Option.isSome(yield* backend.head(key))) {
      return yield* new UploadRefused({ key, reason: "uploaded" });
    }
    const tooLarge = overLimit([{ size: file.bytes.byteLength }]);
    if (Option.isSome(tooLarge)) {
      return yield* tooLarge.value;
    }
    yield* store(key, file.bytes, file.contentType);
  }, byOrganization);

  const head = Effect.fn("AttachmentStore.head")(function* (
    actor: Session,
    key: AttachmentKey
  ) {
    return yield* backend.head(yield* owned(actor, key));
  }, byOrganization);

  const put = Effect.fn("AttachmentStore.put")(function* (
    actor: Session,
    file: ProviderAttachment
  ) {
    const key = yield* newKey(actor);
    yield* store(key, file.bytes, file.contentType);
    return {
      key,
      filename: file.filename,
      contentType: file.contentType,
      size: file.bytes.byteLength,
    };
  }, byOrganization);

  const copy = Effect.fn("AttachmentStore.copy")(function* (
    actor: Session,
    from: Attachment
  ) {
    const bytes = yield* get(yield* owned(actor, from.key));
    const key = yield* newKey(actor);
    yield* store(key, bytes, from.contentType);
    return { ...from, key };
  }, byOrganization);

  const remove = Effect.fn("AttachmentStore.delete")(function* (
    actor: Session,
    key: AttachmentKey
  ) {
    yield* backend.delete(yield* owned(actor, key));
  }, byOrganization);

  return {
    presignUpload,
    upload,
    head,
    get,
    put,
    copy,
    delete: remove,
  };
};
