import { awsClient } from "@avazal/config";
import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageBatchCommand,
  SendMessageCommand,
  SQSClient,
} from "@aws-sdk/client-sqs";
import { Effect } from "effect";
import type { QueueTransportFor } from "./queue-transport";
import {
  batchEntries,
  receiveMessageInput,
  sendMessageInput,
} from "./sqs-messages";

export const sqsTransportFor =
  (client: SQSClient): QueueTransportFor =>
  (config) => {
    const QueueUrl = config.queueUrl;
    return {
      send: (message, abortSignal) =>
        client.send(
          new SendMessageCommand(sendMessageInput(QueueUrl, message)),
          {
            abortSignal,
          }
        ),
      sendBatch: async (messages, abortSignal) => {
        const output = await client.send(
          new SendMessageBatchCommand({
            QueueUrl,
            Entries: batchEntries(QueueUrl, messages),
          }),
          { abortSignal }
        );
        return (output.Failed ?? []).map((entry) => entry.Code);
      },
      receive: async (abortSignal) => {
        const output = await client.send(
          new ReceiveMessageCommand(receiveMessageInput(config)),
          { abortSignal }
        );
        return output.Messages ?? [];
      },
      remove: (message, abortSignal) =>
        client.send(
          new DeleteMessageCommand({
            QueueUrl,
            ReceiptHandle: message.ReceiptHandle,
          }),
          { abortSignal }
        ),
      changeVisibility: (message, seconds, abortSignal) =>
        client.send(
          new ChangeMessageVisibilityCommand({
            QueueUrl,
            ReceiptHandle: message.ReceiptHandle,
            VisibilityTimeout: seconds,
          }),
          { abortSignal }
        ),
    };
  };

export const acquireSqsTransport = Effect.gen(function* () {
  const options = yield* awsClient("SQS");
  const client = yield* Effect.acquireRelease(
    Effect.sync(() => new SQSClient(options)),
    (created) => Effect.sync(() => created.destroy())
  );
  return sqsTransportFor(client);
});
