import { localstackSqs } from "@avazal/testing/aws/localstack";
import { requiredEnv } from "@avazal/testing/lane-probe";
import { SendMessageCommand } from "@aws-sdk/client-sqs";
import { enqueueMailJob } from "../enqueue-mail-job";

const [accountId, historyId, deduplicationId] = process.argv.slice(2);
if (!(accountId && historyId && deduplicationId)) {
  throw new Error("usage: send-sync.ts <accountId> <historyId> <dedupId>");
}

const body = JSON.stringify({ _tag: "Sync", accountId, historyId });
if (process.env.QUEUE_BACKEND === "postgres") {
  await enqueueMailJob({ body, groupId: accountId, deduplicationId });
} else {
  const sqs = localstackSqs(requiredEnv("AWS_ENDPOINT_URL_SQS"));
  await sqs.send(
    new SendMessageCommand({
      QueueUrl: requiredEnv("MAIL_QUEUE_URL"),
      MessageGroupId: accountId,
      MessageDeduplicationId: deduplicationId,
      MessageBody: body,
    })
  );
  sqs.destroy();
}
