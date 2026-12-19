import { enqueuePostgresMailJob } from "./mail-queue";

const required = (name: string) => {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is not set; run through the e2e stack`);
  }
  return value;
};

export const tickTriggers = async () => {
  const body = JSON.stringify({ _tag: "TriggerTick" });
  const groupId = "trigger-tick";
  const deduplicationId = `e2e-tick-${Date.now()}`;
  if (enqueuePostgresMailJob(body, groupId, deduplicationId)) {
    return;
  }
  const response = await fetch(required("AWS_ENDPOINT_URL_SQS"), {
    method: "POST",
    headers: {
      "content-type": "application/x-amz-json-1.0",
      "x-amz-target": "AmazonSQS.SendMessage",
      authorization:
        "AWS4-HMAC-SHA256 Credential=test/20260101/us-east-2/sqs/aws4_request, SignedHeaders=host, Signature=0",
    },
    body: JSON.stringify({
      QueueUrl: required("MAIL_QUEUE_URL"),
      MessageGroupId: groupId,
      MessageDeduplicationId: deduplicationId,
      MessageBody: body,
    }),
  });
  if (!response.ok) {
    throw new Error(
      `SQS SendMessage ${response.status}: ${await response.text()}`
    );
  }
};
