import { NextResponse } from "next/server";
import { currentUser } from "@/lib/auth-server";

// Protect the original media and any optimized copies, including range requests.
export const config = {
  matcher: ["/audio/:path*", "/figures/:path*", "/_next/image"],
};

export async function proxy() {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    if (!(await currentUser())) return new NextResponse(null, { status: 401, headers });
  } catch {
    return new NextResponse(null, { status: 503, headers });
  }
  return NextResponse.next({ headers });
}
