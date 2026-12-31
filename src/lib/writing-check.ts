import { z } from "zod";
import { sessionReader } from "@/lib/auth-server";
import { assessmentSchema, emailInstructions } from "@/lib/email-rubric";
import { emailForm } from "@/lib/email-score";
import { index } from "@/lib/practice";
import { isSummary, summaryForm } from "./summary-score";
import { checkSourceNames, evaluateSummary, summaryRubric } from "./summary-rubric";

const input = z.strictObject({ questionId: z.string().max(50), answer: z.string().trim().min(1).max(5000) });
const emailRubric = { name: "email_assessment", instructions: emailInstructions, schema: assessmentSchema };
const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const error = (message: string, status: number) => reply({ error: message }, status);
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Bound API spending on a single instance of this personal practice app.
let recent: number[] = [];

export async function checkWriting(request: Request, task: "email" | "summary") {
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  const host = request.headers.get("host");
  const site = request.headers.get("sec-fetch-site");
  if (
    !origin ||
    !host ||
    origin !== url.protocol + "//" + host ||
    (site && site !== "same-origin") ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return error("Open the practice site to check an answer.", 403);

  if (Number(request.headers.get("content-length")) > 32000) return error("Answer too long.", 413);
  const data = input.safeParse(await request.json().catch(() => null));
  if (!data.success) return error("Enter a response of up to 5,000 characters.", 400);
  const { questionId, answer } = data.data;
  const q = index.get(questionId);
  if (!q || (task === "email" ? q.section !== "email" : !isSummary(q)))
    return error("Choose a valid " + task + " question.", 400);
  const form = isSummary(q) ? summaryForm(q.kind, answer) : emailForm(answer);
  if (!form.score) return reply({ ...(isSummary(q) && { kind: q.kind }), form, assessment: null });
  const rubric = isSummary(q) ? summaryRubric(q.kind) : emailRubric;
  const source = q.kind === "summary" ? q.passage : q.audio;
  const evidence = isSummary(q) ? { source, answer } : { prompt: q.prompt, points: q.points, answer };

  const local =
    (process.env.NODE_ENV !== "production" || process.env.PTE_EMAIL_LOCAL_GUESTS === "1") &&
    loopback.has(url.hostname) &&
    URL.canParse(origin) &&
    loopback.has(new URL(origin).hostname);
  if (!local) {
    try {
      if (!(await sessionReader.currentUser())) return error("Sign in to use AI writing checks.", 401);
    } catch {
      return error("We couldn’t verify your session. Please try again.", 503);
    }
  }
  const key = process.env.OPENAI_API_KEY?.trim() || process.env.OPEN_AI_API_KEY?.trim();
  if (!key) return error("The server needs an OpenAI API key to check this answer.", 503);
  const now = Date.now();
  recent = recent.filter((time) => now - time < 60_000);
  if (recent.length >= 20) return error("Too many checks. Try again in a minute.", 429);
  recent.push(now);

  try {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(30_000)]),
      cache: "no-store",
      body: JSON.stringify({
        model: "gpt-5.4-mini",
        store: false,
        instructions: rubric.instructions,
        input: JSON.stringify(evidence),
        max_output_tokens: 1500,
        text: {
          format: {
            type: "json_schema",
            name: rubric.name,
            strict: true,
            schema: z.toJSONSchema(rubric.schema),
          },
        },
      }),
    });
    if (response.status === 429) {
      const body = await response.json().catch(() => null);
      return error(
        body?.error?.code === "insufficient_quota"
          ? "OpenAI quota is exhausted. Check API billing before retrying."
          : "OpenAI is busy. Wait a minute and retry.",
        429,
      );
    }
    if (response.status === 401 || response.status === 403)
      return error("OpenAI rejected the server’s API key or model access.", 503);
    if (!response.ok) return error("OpenAI couldn’t check this answer. Please retry.", 502);
    const result = await response.json();
    const message = result.output?.find((part: { type: string }) => part.type === "message");
    const text = message?.content?.find((part: { type: string }) => part.type === "output_text")?.text;
    if (result.status !== "completed" || !text) return error("The check was incomplete. Please retry.", 502);
    const output: unknown = JSON.parse(text);
    if (isSummary(q)) {
      const report = evaluateSummary(q.kind, form, output);
      if (report && source) checkSourceNames(report, source, answer);
      return report ? reply(report) : error("The feedback was incomplete. Please retry.", 502);
    }
    const assessment = assessmentSchema.safeParse(output);
    if (!assessment.success) return error("The feedback was incomplete. Please retry.", 502);
    const report = assessment.data;
    // A model can identify an omission in coverage while awarding full Content.
    const gap = report.coverage.findIndex((point) => point !== "met");
    if (gap >= 0 && report.content.score === 3) {
      const status = report.coverage[gap] === "missing" ? "missing" : "incomplete";
      report.content = {
        score: 2,
        feedback: `Point ${gap + 1} is ${status}. Cover all three points for full credit.`,
      };
      report.nextStep = `Address point ${gap + 1} in your email. “${q.points![gap]}”`;
    }
    return reply({ form, assessment: report });
  } catch {
    return error("We couldn’t finish the AI check. Your answer is still here. Please retry.", 502);
  }
}
