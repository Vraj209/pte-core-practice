import { createNeonAuth } from "@neon/auth/next/server";
import { cookies } from "next/headers";

const baseUrl = process.env.NEON_AUTH_BASE_URL?.trim();
const secret = process.env.NEON_AUTH_COOKIE_SECRET?.trim();
export const auth =
  baseUrl && secret ? createNeonAuth({ baseUrl, cookies: { secret, sessionDataTtl: 60 } }) : null;

export const sessionCookie = "__Secure-neon-auth.session_token";
export async function currentUser() {
  if (!auth || !(await cookies()).has(sessionCookie)) return null;
  const { data, error } = await auth.getSession();
  if (error && error.status !== 401) throw new Error("Unable to verify your session.");
  const user = data?.user;
  return user ? { id: user.id, email: user.email, name: user.name } : null;
}

export const sessionReader = { currentUser };
