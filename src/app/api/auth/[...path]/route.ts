import { auth } from "@/lib/auth-server";

function unavailable() {
  return Response.json({ message: "Sign-in is unavailable." }, { status: 503 });
}

export const { GET, POST, PATCH, PUT, DELETE } = auth?.handler() ?? {
  GET: unavailable,
  POST: unavailable,
  PATCH: unavailable,
  PUT: unavailable,
  DELETE: unavailable,
};
