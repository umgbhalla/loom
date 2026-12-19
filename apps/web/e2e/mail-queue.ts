import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const enqueue = fileURLToPath(
  new URL("../../server/scripts/enqueue-mail-job.ts", import.meta.url)
);

export const enqueuePostgresMailJob = (
  body: string,
  groupId: string,
  deduplicationId: string
) => {
  if (process.env.QUEUE_BACKEND !== "postgres") {
    return false;
  }
  execFileSync("bun", [enqueue, body, groupId, deduplicationId], {
    stdio: "ignore",
  });
  return true;
};

export const sweep = () => {
  const body = '{"_tag":"SweepStale"}';
  const id = `sweep-${Date.now()}`;
  if (enqueuePostgresMailJob(body, "schedule", id)) {
    return;
  }
  execFileSync(
    "aws",
    [
      "--endpoint-url",
      process.env.AWS_ENDPOINT_URL_SQS ?? "",
      "--region",
      "us-east-2",
      "sqs",
      "send-message",
      "--queue-url",
      process.env.MAIL_QUEUE_URL ?? "",
      "--message-body",
      body,
      "--message-group-id",
      "schedule",
      "--message-deduplication-id",
      id,
    ],
    { stdio: "ignore" }
  );
};
