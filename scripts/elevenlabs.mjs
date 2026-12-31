// Offline by default. Generate into a private cache, then install reviewed clips separately.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { config } from "dotenv";

const root = join(import.meta.dirname, "..");
const cache = join(root, ".work", "elevenlabs");
const originals = join(cache, "originals");
const { values } = parseArgs({
  options: {
    bank: { type: "string", default: "listening" },
    generate: { type: "string" }, // Maximum credits to use this run.
    install: { type: "boolean" },
    limit: { type: "string" },
  },
});
if (!["listening", "speaking", "aloud"].includes(values.bank)) {
  throw new Error("Expected --bank listening, speaking or aloud.");
}
const samples = values.bank === "aloud";
const source = samples ? "speaking" : values.bank;
const bank = JSON.parse(readFileSync(join(root, "src", "data", source + ".json"), "utf8"));
const manifest = join(root, "src", "data", "aloud-audio.json");
const installed = samples && existsSync(manifest) ? JSON.parse(readFileSync(manifest, "utf8")) : {};
const audioPath = (id) => join(root, "public", "audio", id + ".mp3");
const budget = Number(values.generate ?? 0);
const limit = Number(values.limit ?? bank.length);
if (values.generate !== undefined && (!Number.isSafeInteger(budget) || budget < 1 || values.install)) {
  throw new Error("Use --generate <credit budget> separately from --install.");
}
if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid clip limit.");

const model = "eleven_flash_v2_5";
const format = "mp3_44100_128";
const voices = ["WQP7cQUF5aAS6Axh5yaa", "ktkP7Nsj67dw2zcplQYt"]; // Elara and Lawrence
// Identical prompts share a generation, but the player expects a file for each question ID.
const prompts = new Map();
for (const question of bank) {
  const { id, kind, passage, answers } = question;
  if (samples && kind !== "aloud") continue;
  // A Read Aloud sample is revealed after practice. It must never become a timed prompt.
  if (samples && (!passage || answers.length !== 1 || answers[0] !== passage)) {
    throw new Error("Sample must match the passage for " + id);
  }
  const audio = samples ? passage : question.audio;
  if (!audio) continue;
  if (!/^[a-z0-9_-]+$/.test(id) || !audio.trim()) throw new Error("Invalid clip " + id);
  if (!prompts.has(audio)) prompts.set(audio, []);
  prompts.get(audio).push(id);
}
const clips = Array.from(prompts, ([audio, ids], i) => {
  const id = ids[0];
  const voice = voices[i % voices.length];
  const body = JSON.stringify({
    text: audio,
    model_id: model,
    language_code: "en",
    voice_settings: { stability: 0.65, similarity_boost: 0.75, speed: 0.97 },
  });
  const hash = createHash("sha256").update(voice + format + body).digest("hex").slice(0, 16);
  const cached = join(cache, `${id}-${hash}.mp3`);
  // A checkout can resume a partial Read Aloud batch without spending credits twice.
  const file = installed[id] === hash && !existsSync(cached) ? audioPath(id) : cached;
  return { id, ids, voice, body, file, hash, length: audio.length, credits: Math.ceil(audio.length / 2) };
});

function checkMP3(data, id) {
  const header = data.toString("ascii", 0, 3) === "ID3" || (data[0] === 255 && (data[1] & 224) === 224);
  if (data.length < 1024 || !header) throw new Error("Invalid MP3 for " + id);
}

const ready = [];
const pending = [];
for (const clip of clips) {
  if (existsSync(clip.file)) {
    checkMP3(readFileSync(clip.file), clip.id);
    ready.push(clip);
  } else pending.push(clip);
}
const cost = pending.reduce((sum, clip) => sum + clip.credits, 0);
console.log(`${ready.length}/${clips.length} cached. ${pending.length} remaining, estimated ${cost} credits.`);

function install(id, file) {
  const target = audioPath(id);
  const backup = join(originals, id + ".mp3");
  if (file === target || (existsSync(target) && readFileSync(file).equals(readFileSync(target)))) return;
  if (existsSync(target) && !existsSync(backup)) copyFileSync(target, backup);
  copyFileSync(file, target + ".tmp");
  renameSync(target + ".tmp", target);
}

if (values.install && ready.length) {
  mkdirSync(originals, { recursive: true });
  const targets = ready.flatMap(({ ids, file, hash }) => ids.map((id) => ({ id, file, hash })));
  for (const { id, file } of targets) install(id, file);
  if (samples) {
    const entries = Object.fromEntries(targets.map(({ id, hash }) => [id, hash]));
    writeFileSync(manifest, JSON.stringify(entries, null, 2) + "\n");
  }
  console.log(`Installed ${targets.length} ${values.bank} clips. Original recordings are in ${originals}.`);
}

if (budget && pending.length) {
  config({ path: [join(root, ".env.local"), join(root, ".env")], quiet: true });
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("Set ELEVENLABS_API_KEY in .env.local or .env.");
  async function request(path, body) {
    const response = await fetch("https://api.elevenlabs.io/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: { "xi-api-key": key, "Content-Type": "application/json" },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(90000),
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(`ElevenLabs ${response.status}: ${error?.detail?.status ?? response.statusText}`);
    }
    return response;
  }
  async function balance() {
    const { character_limit, character_count } = await (await request("user/subscription")).json();
    if (![character_limit, character_count].every(Number.isFinite)) throw new Error("Unknown credit balance.");
    return Math.max(0, character_limit - character_count);
  }
  // Cover repeated passages first, then fit as many single questions as possible.
  pending.sort((a, b) => (samples && b.ids.length - a.ids.length) || a.length - b.length);
  mkdirSync(cache, { recursive: true });
  let remaining = Math.min(budget, await balance());
  async function generate({ id, voice, file, body, credits }) {
    const response = await request(`text-to-speech/${voice}?output_format=${format}`, body);
    const data = Buffer.from(await response.arrayBuffer());
    checkMP3(data, id);
    writeFileSync(file + ".tmp", data);
    renameSync(file + ".tmp", file);
    const charged = Number(response.headers.get("character-cost")) || credits;
    if (charged < 0 || charged > credits) {
      throw new Error("Unexpected credit rate. Check ElevenLabs before continuing.");
    }
    return charged;
  }
  let count = 0;
  let spent = 0;
  while (count < Math.min(pending.length, limit)) {
    // Reserve the published rate before sending requests, then account for actual discounts.
    const batch = [];
    let reserved = 0;
    for (const clip of pending.slice(count, Math.min(count + 3, limit))) {
      if (reserved + clip.credits > remaining) break;
      reserved += clip.credits;
      batch.push(clip);
    }
    if (!batch.length) break;
    const charges = await Promise.all(batch.map(generate));
    const charged = charges.reduce((sum, value) => sum + value, 0);
    remaining -= charged;
    spent += charged;
    count += batch.length;
    if (count % 15 === 0) remaining = Math.min(remaining, await balance());
    console.log(`${count} generated · ${spent} credits used · ${remaining} budget left`);
  }
  console.log(`Generated ${count} clips. ${pending.length - count} remaining.`);
}
