import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { sessionCookie, sessionReader } from "@/lib/auth-server";
import { index, type Question } from "@/lib/practice";
import { assessSpeaking, SpeakingError } from "@/lib/speaking-ai";
import { MAX_SPEAKING_BYTES } from "@/lib/speaking-limits";
import { speakingStorage } from "@/lib/speaking-storage";

const headers = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
};
const uuid = z.string().uuid();
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });

async function withRecording(
  request: NextRequest,
  run: (q: Question, owner: string, signal: AbortSignal) => Promise<Response>,
) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const expected = request.headers.get("x-practice-account");
  const site = request.headers.get("sec-fetch-site");
  if (
    !host ||
    !expected ||
    (site && site !== "same-origin") ||
    (!origin && request.method !== "GET") ||
    (origin &&
      (!URL.canParse(origin) ||
        new URL(origin).host !== host ||
        new URL(origin).protocol !== request.nextUrl.protocol))
  ) {
    return error("Use the practice site to manage recordings.", 403);
  }
  const q = index.get(request.nextUrl.searchParams.get("questionId") ?? "");
  if (q?.skill !== "speaking") return error("Choose a speaking question.", 400);

  // The header catches stale tabs. Only the verified session or local guest cookie chooses the key.
  let owner: string;
  if (expected === "guest" && !request.cookies.has(sessionCookie)) {
    const guest = uuid.safeParse(request.cookies.get("pte-practice")?.value);
    if (
      process.env.SPEAKING_LOCAL_GUESTS !== "true" ||
      !guest.success ||
      !loopback.has(request.nextUrl.hostname) ||
      !loopback.has(new URL(origin || request.nextUrl.href).hostname) ||
      !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)
    ) {
      return error("Sign in to check or replay a recording.", 401);
    }
    owner = "guest:" + guest.data;
  } else {
    try {
      const user = await sessionReader.currentUser();
      if (!user || user.id !== expected) return error("Sign in again to access recordings.", 401);
      owner = "account:" + user.id;
    } catch {
      return error("We couldn’t verify your session. Please try again.", 503);
    }
  }
  if (!speakingStorage.configured()) return error("Private audio storage isn’t configured.", 503);
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]);
  try {
    return await run(q, owner, signal);
  } catch (cause) {
    if (cause instanceof SpeakingError) return error(cause.message, cause.status);
    if (signal.aborted) return error("The request timed out. Please try again.", 504);
    return error("We couldn’t access private audio storage. Please try again.", 502);
  }
}

async function readRecording(request: NextRequest) {
  const mime = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (!mime || !/^audio\/(webm|ogg|mp4|wav|mpeg)$/.test(mime))
    throw new SpeakingError("Unsupported recording format.", 415);
  const tooLarge = () => new SpeakingError("Record a shorter response of up to 4 MB.", 413);
  if (Number(request.headers.get("content-length")) > MAX_SPEAKING_BYTES) throw tooLarge();
  const reader = request.body?.getReader();
  if (!reader) throw new SpeakingError("Record your response first.", 400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_SPEAKING_BYTES) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const audio = Buffer.concat(chunks, size);
  const tag = audio.toString("latin1", 0, 4);
  const matches = {
    "audio/webm": tag === "\x1a\x45\xdf\xa3",
    "audio/ogg": tag === "OggS",
    "audio/mp4": audio.toString("latin1", 4, 8) === "ftyp",
    "audio/wav": tag === "RIFF" && audio.toString("latin1", 8, 12) === "WAVE",
    "audio/mpeg": tag.startsWith("ID3") || (audio[0] === 255 && (audio[1] & 224) === 224),
  };
  if (size < 16 || !matches[mime as keyof typeof matches])
    throw new SpeakingError("Invalid audio. Record your answer again.", 415);
  return { audio, mime };
}

// Bound paid checks per learner and across this instance of the practice app.
let recent: { owner: string; time: number }[] = [];

export function POST(request: NextRequest) {
  return withRecording(request, async (q, owner, signal) => {
    const { audio, mime } = await readRecording(request);
    const time = Date.now();
    recent = recent.filter((check) => time - check.time < 60_000);
    if (recent.length >= 30 || recent.filter((check) => check.owner === owner).length >= 8)
      return error("Too many speaking checks. Try again in a minute.", 429);
    recent.push({ owner, time });
    const report = await assessSpeaking(q, audio, mime, signal);
    signal.throwIfAborted();
    const recordingId = randomUUID();
    await speakingStorage.put(owner, q.id, recordingId, audio, mime, signal);
    return Response.json({ recordingId, report }, { headers });
  });
}

export function GET(request: NextRequest) {
  return withRecording(request, async (q, owner, signal) => {
    const id = uuid.safeParse(request.nextUrl.searchParams.get("recordingId"));
    if (!id.success) return error("Invalid recording ID.", 400);
    const data = await speakingStorage.get(owner, q.id, id.data, signal);
    if (!data) return error("Recording unavailable. Your feedback is still here.", 404);
    return new Response(new Uint8Array(data.audio), {
      headers: { ...headers, "Content-Type": data.mime },
    });
  });
}

export function DELETE(request: NextRequest) {
  return withRecording(request, async (q, owner, signal) => {
    const id = uuid.safeParse(request.nextUrl.searchParams.get("recordingId"));
    if (!id.success) return error("Invalid recording ID.", 400);
    await speakingStorage.remove(owner, q.id, id.data, signal);
    return new Response(null, { status: 204, headers });
  });
}
