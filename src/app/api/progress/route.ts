import { createHash, randomUUID } from "node:crypto";
import { neon } from "@neondatabase/serverless";
import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { attempts, bookmarks, drafts } from "@/db/schema";
import { sessionCookie, sessionReader } from "@/lib/auth-server";
import { assess } from "@/lib/attempts";
import { emailResultSchema } from "@/lib/email-rubric";
import { isSummary, summaryResultSchema } from "@/lib/summary-score";
import { index, type Session } from "@/lib/practice";
import { speakingResultSchema } from "@/lib/speaking-report";
import type { Attempt } from "@/lib/storage";

const questionId = z.string().regex(/^[a-zA-Z0-9_.-]{1,128}$/);
const session: z.ZodType<Session> = z
  .object({
    id: z.string().uuid(),
    skill: z.enum(["listening", "reading", "speaking", "writing", "mixed"]),
    title: z.string().trim().min(1).max(200),
    seconds: z.number().int().nonnegative().max(2_147_483_647),
    ids: z.array(questionId).min(1).max(index.size),
    position: z.number().int().nonnegative(),
    checked: z.array(questionId).max(index.size),
    editing: questionId.optional(),
    emailDeadlines: z.record(questionId, z.int().positive()).optional(),
    emailResults: z.record(questionId, emailResultSchema).optional(),
    summaryDeadlines: z.record(questionId, z.int().positive()).optional(),
    summaryTimerVersion: z.literal(2).optional(),
    summaryResults: z.record(questionId, summaryResultSchema).optional(),
    speakingResults: z.record(questionId, speakingResultSchema).optional(),
    responses: z.record(questionId, z.array(z.string().max(20_000)).max(500)),
  })
  .refine((d) => {
    const ids = new Set(d.ids);
    const email = (id: string) => ids.has(id) && index.get(id)?.section === "email";
    return (
      d.position < d.ids.length &&
      ids.size === d.ids.length &&
      d.ids.every((id) => index.has(id)) &&
      d.checked.every((id) => ids.has(id)) &&
      Object.keys(d.emailDeadlines ?? {}).every(email) &&
      Object.keys(d.emailResults ?? {}).every((id) => email(id) && d.checked.includes(id)) &&
      Object.keys(d.summaryDeadlines ?? {}).every((id) => ids.has(id) && isSummary(index.get(id))) &&
      Object.entries(d.summaryResults ?? {}).every(
        ([id, result]) => d.checked.includes(id) && index.get(id)?.kind === result.kind,
      ) &&
      Object.keys(d.speakingResults ?? {}).every(
        (id) => index.get(id)?.skill === "speaking" && d.checked.includes(id),
      ) &&
      (!d.editing || d.editing === d.ids[d.position]) &&
      Object.keys(d.responses).every((id) => ids.has(id))
    );
  });
const attempt: z.ZodType<Attempt> = z.object({
  id: z.string().uuid(),
  skill: z.enum(["listening", "reading", "speaking", "writing", "mixed"]),
  title: z.string().trim().min(1).max(200),
  completedAt: z.string().datetime({ offset: true }),
  seconds: z.number().int().nonnegative().max(2_147_483_647),
  items: z
    .array(
      z.object({
        questionId,
        response: z.array(z.string().max(20_000)).max(500),
        correct: z.boolean().nullable(),
        emailResult: emailResultSchema.optional(),
        summaryResult: summaryResultSchema.optional(),
        speakingResult: speakingResultSchema.optional(),
      }),
    )
    .min(1)
    // Allow offline attempts that also include the 100 retired Reading exercises.
    .max(index.size + 100),
});
const changes = z
  .object({
    attempts: z.array(attempt).max(25).default([]),
    save: z.array(questionId).max(3000).default([]),
    remove: z.array(questionId).max(3000).default([]),
    draft: z
      .object({
        value: session.nullable(),
        updatedAt: z.string().datetime(),
      })
      .optional(),
  })
  .refine(({ save, remove }) => !save.some((id) => remove.includes(id)));

const cookie = "pte-practice";
const headers = { "Cache-Control": "private, no-store" };

// The account header only detects a stale tab. The verified Neon session is
// the sole source of account identity. Guest IDs use the original cookie hash.
async function withOwner(
  request: NextRequest,
  run: (db: NeonHttpDatabase, browserId: string, signedIn: boolean) => Promise<object>,
) {
  const url = process.env.DATABASE_URL?.trim();
  try {
    const expected = request.headers.get("x-practice-account");
    if (!url)
      return expected === null
        ? NextResponse.json({ mode: "local" }, { headers })
        : NextResponse.json({ mode: "offline" }, { status: 503, headers });
    const user =
      expected !== null || request.cookies.has(sessionCookie) ? await sessionReader.currentUser() : null;
    if (expected !== null || user) {
      if (!user || user.id !== expected)
        return NextResponse.json({ error: "Sign in again." }, { status: 401, headers });
      const data = await run(drizzle(neon(url)), "account:" + user.id, true);
      return NextResponse.json({ ...data, mode: "cloud" }, { headers });
    }
    const current = z.string().uuid().safeParse(request.cookies.get(cookie)?.value);
    const token = current.success ? current.data : randomUUID();
    const browserId = createHash("sha256").update(token).digest("hex");
    const data = await run(drizzle(neon(url)), browserId, false);
    const response = NextResponse.json({ ...data, mode: "cloud" }, { headers });
    response.cookies.set(cookie, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: request.nextUrl.protocol === "https:",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return response;
  } catch {
    return NextResponse.json({ mode: "offline" }, { headers, status: 503 });
  }
}

export async function GET(request: NextRequest) {
  return withOwner(request, async (db, browserId, signedIn) => {
    const [history, saved, active] = await db.batch([
      db
        .select({
          id: attempts.id,
          skill: attempts.skill,
          title: attempts.title,
          completedAt: attempts.completedAt,
          seconds: attempts.seconds,
          items: attempts.items,
        })
        .from(attempts)
        .where(eq(attempts.browserId, browserId))
        .orderBy(desc(attempts.completedAt)),
      db.select({ id: bookmarks.questionId }).from(bookmarks).where(eq(bookmarks.browserId, browserId)),
      db
        .select({ value: drafts.value, updatedAt: drafts.updatedAt })
        .from(drafts)
        .where(eq(drafts.ownerId, browserId)),
    ]);
    return {
      attempts: history,
      bookmarks: saved.map(({ id }) => id),
      ...(signedIn && { draft: active[0] ?? null }),
    };
  });
}

export async function POST(request: NextRequest) {
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  ) {
    return new NextResponse(null, { status: 403 });
  }
  const limit = 2_000_000;
  if (Number(request.headers.get("content-length")) > limit) {
    return new NextResponse(null, { status: 413 });
  }
  const body = await request.text();
  if (body.length > limit) return new NextResponse(null, { status: 413 });
  let parsed;
  try {
    parsed = changes.safeParse(JSON.parse(body));
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!parsed.success) return new NextResponse(null, { status: 400 });
  const { attempts: history, save, remove, draft } = parsed.data;
  if (draft && !request.headers.has("x-practice-account")) return new NextResponse(null, { status: 401 });

  return withOwner(request, async (db, browserId) => {
    // All operations can safely be retried after a network interruption.
    if (history.length) {
      await db
        .insert(attempts)
        .values(
          history.map((item) => ({
            ...item,
            items: item.items.map(({ questionId, response, emailResult, speakingResult, summaryResult }) =>
              assess(questionId, response, emailResult, speakingResult, summaryResult),
            ),
            browserId,
            completedAt: new Date(item.completedAt),
          })),
        )
        .onConflictDoNothing();
    }
    if (save.length) {
      await db
        .insert(bookmarks)
        .values(
          save.map((questionId) => ({
            browserId,
            questionId,
          })),
        )
        .onConflictDoNothing();
    }
    if (remove.length) {
      await db
        .delete(bookmarks)
        .where(and(eq(bookmarks.browserId, browserId), inArray(bookmarks.questionId, remove)));
    }
    if (draft) {
      const updatedAt = new Date(Math.min(Date.now(), Date.parse(draft.updatedAt)));
      const record = { value: draft.value, updatedAt };
      await db
        .insert(drafts)
        .values({ ownerId: browserId, ...record })
        .onConflictDoUpdate({
          target: drafts.ownerId,
          set: record,
          setWhere: lt(drafts.updatedAt, updatedAt),
        });
    }
    return {};
  });
}
