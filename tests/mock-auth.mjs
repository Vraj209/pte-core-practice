import { createServer } from "node:http";
import { json } from "node:stream/consumers";

// The test app uses its normal Neon Auth handler and cookie verification.
const now = new Date();
const user = {
  id: "browser-test",
  name: "Test Learner",
  email: "learner@example.test",
  createdAt: now,
  updatedAt: now,
};
const session = {
  id: "test-session",
  token: "test-token",
  userId: user.id,
  createdAt: now,
  updatedAt: now,
  expiresAt: new Date(Date.now() + 3_600_000),
};
const cookie = "__Secure-neon-auth.session_token=";

createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  const path = req.url.split("?")[0];
  if (path === "/get-session") {
    const active = req.headers.cookie?.split("; ").includes(cookie + session.token);
    return res.end(JSON.stringify(active ? { user, session } : null));
  }
  if (path === "/sign-out") {
    res.setHeader("Set-Cookie", cookie + "; Path=/; Secure; HttpOnly; Max-Age=0");
    return res.end(JSON.stringify({ success: true }));
  }
  if (path === "/sign-in/email" || path === "/sign-up/email") {
    const body = await json(req).catch(() => null);
    if (body?.email !== user.email || body.password !== "practice-only") {
      res.statusCode = 401;
      return res.end(JSON.stringify({ code: "INVALID_EMAIL_OR_PASSWORD" }));
    }
    res.setHeader("Set-Cookie", cookie + session.token + "; Path=/; Secure; HttpOnly");
    return res.end(JSON.stringify({ user, token: session.token }));
  }
  res.writeHead(404).end();
}).listen(3199, "127.0.0.1");
