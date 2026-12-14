import { checkoutFetch } from "@/lib/backend";
import { isDraftCode } from "@/lib/checkout-draft";

// Lote 159: troca o código pelo rascunho, uma vez só. O código vem no corpo, nunca
// na URL. Vencido, usado ou inválido dão o mesmo 404.
export async function POST(req: Request): Promise<Response> {
  let code: unknown;
  try {
    code = ((await req.json()) as { code?: unknown })?.code;
  } catch {
    code = undefined;
  }
  if (!isDraftCode(code)) {
    return Response.json({ error: "nao_encontrado" }, { status: 404 });
  }
  const forwarded = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  return checkoutFetch("/api/checkout-draft/redeem", {
    method: "POST",
    headers: { "X-Buyer-IP": forwarded.split(",")[0].trim() },
    body: JSON.stringify({ code }),
  }, "leitura-do-rascunho");
}
