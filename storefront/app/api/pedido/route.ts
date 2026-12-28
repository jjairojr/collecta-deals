import { checkoutFetch } from "@/lib/backend";
import { cookieValue, gaIds } from "@/lib/ga-cookie";
import { OPT_OUT_COOKIE } from "@/lib/measure";
import { sessionUser } from "@/lib/session";
import { siteURL } from "@/lib/site";
import { visitOrigin, type VisitOrigin } from "@/lib/visit-origin";

/** De onde veio a visita (cookie collecta_origem). Um erro aqui nunca impede o pedido. */
function origin(req: Request): VisitOrigin | undefined {
  try {
    return visitOrigin(req.headers.get("cookie") ?? "") ?? undefined;
  } catch {
    return undefined;
  }
}

/** The Meta Pixel cookie (_fbp or _fbc) from the request, or "". */
function metaCookie(req: Request, name: string): string {
  return cookieValue(req.headers.get("cookie") ?? "", name);
}

export async function POST(req: Request): Promise<Response> {
  let payload: Record<string, unknown>;
  try {
    payload = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  const { couponIds: rawCoupons, promoCode: rawPromo, promoSkus: rawPromoSkus, ...rest } = payload;
  delete rest.collectaUserId;
  delete rest.origin;
  const couponIds = Array.isArray(rawCoupons) ? rawCoupons.filter((c): c is string => typeof c === "string") : [];
  const promoCode = typeof rawPromo === "string" ? rawPromo.trim() : "";
  // Lote 177: os SKUs que a tela mostrou com desconto. O servidor confere e recusa com promo_changed.
  const promoSkus = Array.isArray(rawPromoSkus) ? rawPromoSkus.filter((s): s is string => typeof s === "string") : [];
  const session = await sessionUser();
  // G1440: o código promocional vale sem conta (o servidor confere 1 uso por CPF). O cupom
  // de indicação continua só com conta.
  if (couponIds.length > 0 && !session) {
    return Response.json({ error: "login_required" }, { status: 401 });
  }
  return checkoutFetch("/api/orders", {
    method: "POST",
    body: JSON.stringify({
      ...rest,
      backURLBase: siteURL,
      collectaUserId: session?.user.id ?? "",
      couponIds,
      promoCode,
      ...(promoCode ? { promoSkus } : {}),
      // For the purchase to reach Meta from the server (Conversions API) and match
      // the browser Pixel: the browser and the Pixel cookies, nothing else.
      ads: {
        userAgent: req.headers.get("user-agent") ?? "",
        fbp: metaCookie(req, "_fbp"),
        fbc: metaCookie(req, "_fbc"),
        // The same for GA4: the purchase the server sends lands on this visitor
        // and this visit (and its ad), not as a new direct visit.
        // Navegador da equipe (?nao-medir=1) não manda: a compra de teste fica fora do GA.
        ...(cookieValue(req.headers.get("cookie") ?? "", OPT_OUT_COOKIE) === "1"
          ? {}
          : gaIds(req.headers.get("cookie") ?? "", process.env.NEXT_PUBLIC_GA_ID)),
      },
      // De onde veio a visita, para o painel e a compra no GA4. Sem dado pessoal.
      origin: origin(req),
    }),
  });
}
