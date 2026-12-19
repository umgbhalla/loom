import {
  CreateBucketCommand,
  HeadBucketCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const [endpoint, bucket] = process.argv.slice(2);
if (!(endpoint && bucket)) {
  throw new Error("usage: s3-bucket.ts ENDPOINT BUCKET");
}
const s3 = new S3Client({
  endpoint,
  forcePathStyle: true,
  region: "us-east-2",
});
const exists = await s3
  .send(new HeadBucketCommand({ Bucket: bucket }))
  .then(() => true)
  .catch(() => false);
if (!exists) {
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
}
