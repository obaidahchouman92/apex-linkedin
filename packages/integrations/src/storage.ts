import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

/** Private files. Only our API reads them, after it has checked who is asking. */
export interface FileStorage {
  put(key: string, bytes: Uint8Array, mimeType: string): Promise<void>;
  get(key: string): Promise<Uint8Array>;
  remove(key: string): Promise<void>;
}

export type BucketConfig = { endpoint: string; region: string; bucket: string; accessKeyId: string; secretAccessKey: string };

export function bucketStorage({ endpoint, region, bucket, accessKeyId, secretAccessKey }: BucketConfig): FileStorage {
  const client = new S3Client({
    endpoint,
    region,
    credentials: { accessKeyId, secretAccessKey },
    // Newer checksums are an AWS feature that other providers may refuse.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    requestHandler: { connectionTimeout: 5_000, requestTimeout: 20_000 },
  });
  return {
    put: async (Key, Body, ContentType) => void (await client.send(new PutObjectCommand({ Bucket: bucket, Key, Body, ContentType }))),
    get: async (Key) => {
      const { Body } = await client.send(new GetObjectCommand({ Bucket: bucket, Key }));
      if (!Body) throw new Error("The file is empty");
      return Body.transformToByteArray();
    },
    remove: async (Key) => void (await client.send(new DeleteObjectCommand({ Bucket: bucket, Key }))),
  };
}

/** Laptop only. */
export function folderStorage(folder: string): FileStorage {
  const file = (key: string) => {
    if (!/^[\w-]+(\.\w+)?$/.test(key)) throw new Error("Unexpected file name");
    return path.join(folder, key);
  };
  return {
    put: async (key, bytes) => {
      await mkdir(folder, { recursive: true });
      await writeFile(file(key), bytes);
    },
    get: (key) => readFile(file(key)),
    remove: (key) => rm(file(key), { force: true }),
  };
}
