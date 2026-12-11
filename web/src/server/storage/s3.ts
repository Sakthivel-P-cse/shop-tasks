import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "@/lib/env";
import type { Storage } from "./storage";

const options = {
  region: env.S3_REGION,
  credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
  forcePathStyle: true,
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
} as const;
const Bucket = env.S3_BUCKET;
const client = new S3Client({ ...options, endpoint: env.S3_ENDPOINT });
const publicClient = env.S3_PUBLIC_ENDPOINT
  ? new S3Client({ ...options, endpoint: env.S3_PUBLIC_ENDPOINT })
  : client;
const expiresIn = 300;
const signableHeaders = new Set(["content-type", "content-length"]);

export const storage: Storage = {
  uploadUrl(Key, ContentType, ContentLength) {
    return getSignedUrl(publicClient, new PutObjectCommand({ Bucket, Key, ContentType, ContentLength }), {
      expiresIn,
      signableHeaders,
    });
  },

  downloadUrl(Key) {
    return getSignedUrl(publicClient, new GetObjectCommand({ Bucket, Key, ResponseCacheControl: "private, no-store" }), {
      expiresIn,
    });
  },

  async read(Key, maxBytes) {
    const res = await client.send(new GetObjectCommand({ Bucket, Key }));
    if (!res.Body || (res.ContentLength ?? 0) > maxBytes) throw new Error("File is missing or too large");
    return Buffer.from(await res.Body.transformToByteArray());
  },

  async delete(Key) {
    await client.send(new DeleteObjectCommand({ Bucket, Key }));
  },
};
