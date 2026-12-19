import { Config, Effect, Layer, Option, Redacted } from "effect";
import { MemoryDataKeyStoreLive } from "./keys/data-keys/memory-data-key-store";
import type { KeyProvider } from "./keys/key-provider";
import { type Keyring, KeyringLive } from "./keys/keyring";
import { KmsKeyProviderLive } from "./keys/kms-key-provider";
import {
  MemoryKeyProviderLive,
  memoryKeyProvider,
} from "./keys/memory-key-provider";
import { CipherLive } from "./sealing/cipher";
import { SealedTablesLive } from "./sealing/sealed-tables";

const withAccessors = <E, R>(
  keyring: Layer.Layer<Keyring | KeyProvider, E, R>
) =>
  Layer.merge(CipherLive, SealedTablesLive).pipe(Layer.provideMerge(keyring));

export const cryptoWithProvider = <E, R>(
  provider: Layer.Layer<KeyProvider, E, R>
) => withAccessors(KeyringLive.pipe(Layer.provideMerge(provider)));

const LocalOrKmsKeyProvider = Layer.unwrapEffect(
  Effect.map(
    Config.option(Config.redacted("LOCAL_DATA_MASTER_KEY")),
    Option.match({
      onNone: () => KmsKeyProviderLive,
      onSome: (hex) =>
        memoryKeyProvider(Buffer.from(Redacted.value(hex), "hex")),
    })
  )
);

export const CryptoLive = cryptoWithProvider(LocalOrKmsKeyProvider);

export const CryptoMemoryKmsLive = cryptoWithProvider(MemoryKeyProviderLive);

export const CryptoMemoryLive = withAccessors(
  KeyringLive.pipe(
    Layer.provideMerge(MemoryKeyProviderLive),
    Layer.provide(MemoryDataKeyStoreLive)
  )
);
