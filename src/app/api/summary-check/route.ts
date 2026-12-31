import { checkWriting } from "@/lib/writing-check";

export function POST(request: Request) {
  return checkWriting(request, "summary");
}
