import { NextResponse } from "next/server";
import { COMPLEMENT_COOKIE, COMPLEMENT_COOKIE_MAX_AGE, isComplementToken } from "@/lib/join-handoff";

// G906: o link do WhatsApp (/complemento/<código>) não abre página. O código fica
// num cookie só desta página e a pessoa vai para /complemento, sem ele: o GA4 e o
// Pixel nunca recebem o código, que leva ao número do pedido. O resto do endereço
// (?nao-medir=1) segue junto. O cookie vai no próprio 307.
export async function GET(
  req: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  const res = NextResponse.redirect(new URL(`/complemento${new URL(req.url).search}`, req.url));
  if (isComplementToken(token)) {
    res.cookies.set(COMPLEMENT_COOKIE, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/complemento",
      maxAge: COMPLEMENT_COOKIE_MAX_AGE,
    });
  }
  return res;
}
