import { createHash } from "node:crypto";
import { addAbortSignal, Readable } from "node:stream";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { MAX_SPEAKING_BYTES } from "./speaking-limits";

function settings() {
  const bucket = process.env.SPEAKING_BUCKET?.trim();
  const endpoint = process.env.SPEAKING_S3_ENDPOINT?.trim();
  const region = process.env.SPEAKING_S3_REGION?.trim();
  const accessKeyId = process.env.SPEAKING_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.SPEAKING_S3_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !endpoint || !region || !accessKeyId || !secretAccessKey) return null;
  const url = URL.parse(endpoint);
  if (!url || url.username || url.password || url.search || url.hash) return null;
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (!local && url.protocol !== "https:") return null;
  return { bucket, endpoint, region, credentials: { accessKeyId, secretAccessKey } };
}

let client: S3Client | undefined;

// All three operations derive the path from the verified owner, never a client-supplied object key.
function target(owner: string, questionId: string, id: string) {
  if (
    !owner.trim() ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(questionId) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
  ) {
    throw new Error("Invalid speaking recording identifier.");
  }
  const config = settings();
  if (!config) throw new Error("Speaking storage is not configured.");
  const { bucket, ...options } = config;
  client ??= new S3Client({
    ...options,
    forcePathStyle: true,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  const namespace = createHash("sha256").update(owner).digest("hex");
  return { client, object: { Bucket: bucket, Key: `speaking/v1/${namespace}/${questionId}/${id}` } };
}

function audioType(mime = "") {
  const type = mime.split(";")[0].trim().toLowerCase();
  if (!/^audio\/(webm|mp4|ogg|mpeg|wav)$/.test(type)) throw new Error("Invalid recording format.");
  return type;
}

export const speakingStorage = {
  configured() {
    return settings() !== null;
  },

  async put(owner: string, questionId: string, id: string, audio: Buffer, mime: string, signal: AbortSignal) {
    if (!audio.length || audio.length > MAX_SPEAKING_BYTES) throw new Error("Invalid recording size.");
    const { client, object } = target(owner, questionId, id);
    await client.send(
      new PutObjectCommand({
        ...object,
        Body: audio,
        ContentType: audioType(mime),
        CacheControl: "private, no-store",
      }),
      { abortSignal: signal },
    );
  },

  async get(owner: string, questionId: string, id: string, signal: AbortSignal) {
    const { client, object } = target(owner, questionId, id);
    let response;
    try {
      response = await client.send(new GetObjectCommand(object), { abortSignal: signal });
    } catch (error) {
      if (
        error instanceof NoSuchKey ||
        (error instanceof S3ServiceException && error.$metadata.httpStatusCode === 404)
      )
        return null;
      throw error;
    }
    const { Body, ContentLength, ContentType } = response;
    if (!(Body instanceof Readable)) throw new Error("Recording stream unavailable.");
    try {
      const mime = audioType(ContentType);
      // Bound the actual stream even when the provider omits or misreports the size.
      const capacity = ContentLength ?? MAX_SPEAKING_BYTES;
      if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > MAX_SPEAKING_BYTES)
        throw new Error("Invalid recording size.");
      const audio = new Uint8Array(capacity);
      let bytes = 0;
      for await (const chunk of addAbortSignal(signal, Body)) {
        if (bytes + chunk.length > capacity) throw new Error("Recording exceeds its size limit.");
        audio.set(chunk, bytes);
        bytes += chunk.length;
      }
      if (!bytes || (ContentLength !== undefined && bytes !== ContentLength))
        throw new Error("Incomplete recording.");
      return { audio: audio.subarray(0, bytes), mime };
    } finally {
      Body.destroy();
    }
  },

  async remove(owner: string, questionId: string, id: string, signal: AbortSignal) {
    const { client, object } = target(owner, questionId, id);
    await client.send(new DeleteObjectCommand(object), { abortSignal: signal });
  },
};
