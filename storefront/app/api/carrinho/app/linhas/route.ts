import { NO_STORE } from "@/lib/account-api";
import { resolveCartLines } from "@/lib/catalog";
import { takeHandoffCookie } from "@/lib/handoff";

export async function GET(): Promise<Response> {
  return Response.json(await resolveCartLines(await takeHandoffCookie()), { headers: NO_STORE });
}
