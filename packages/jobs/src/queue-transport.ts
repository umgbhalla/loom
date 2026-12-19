import type { Message } from "@aws-sdk/client-sqs";
import type { JobQueueConfigShape } from "./job-queue-config";
import type { OutgoingMessage } from "./sqs-messages";

export interface QueueTransport {
  readonly batchConcurrency?: number;
  readonly changeVisibility: (
    message: Message,
    seconds: number,
    signal: AbortSignal
  ) => Promise<unknown>;
  readonly receive: (signal: AbortSignal) => Promise<readonly Message[]>;
  readonly remove: (message: Message, signal: AbortSignal) => Promise<unknown>;
  readonly send: (
    message: OutgoingMessage,
    signal: AbortSignal
  ) => Promise<unknown>;
  readonly sendBatch: (
    messages: readonly OutgoingMessage[],
    signal: AbortSignal
  ) => Promise<readonly (string | undefined)[]>;
}

export type QueueTransportFor = (config: JobQueueConfigShape) => QueueTransport;
