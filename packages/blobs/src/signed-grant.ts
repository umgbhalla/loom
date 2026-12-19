import { createHmac } from "node:crypto";
import { constantTimeEqual } from "@avazal/crypto/constant-time";
import { Clock, Effect, Option, Schema } from "effect";

const TTL_MILLIS = 5 * 60 * 1000;
const Token = Schema.Tuple(Schema.Int, Schema.Array(Schema.String));
const decode = Schema.decodeUnknownOption(Schema.parseJson(Token));
const ENCODED = /^[A-Za-z0-9_-]+$/;

export const makeSignedGrant = (secret: string) => {
  const key = createHmac("sha256", secret)
    .update("avazal:local-blob-grant:v1")
    .digest();
  const sign = (payload: string) =>
    createHmac("sha256", key).update(payload).digest("base64url");

  return {
    issue: (claims: readonly string[]) =>
      Effect.map(Clock.currentTimeMillis, (now) => {
        const payload = Buffer.from(
          JSON.stringify([now + TTL_MILLIS, claims])
        ).toString("base64url");
        return `${payload}.${sign(payload)}`;
      }),
    verify: (grant: string, claims: readonly string[]) =>
      Effect.map(Clock.currentTimeMillis, (now) => {
        const [payload, signature, extra] = grant.split(".", 3);
        if (
          extra !== undefined ||
          payload === undefined ||
          !ENCODED.test(payload) ||
          signature === undefined ||
          !constantTimeEqual(signature, sign(payload))
        ) {
          return false;
        }
        return Option.exists(
          decode(Buffer.from(payload, "base64url").toString()),
          ([expires, expected]) =>
            expires > now &&
            expected.length === claims.length &&
            expected.every((claim, index) => claim === claims[index])
        );
      }),
  };
};
