import { checkoutFetch } from "@/lib/backend";
import { sessionUser } from "@/lib/session";
import { allowCouponTry, requestIP } from "@/lib/coupon-try-limit";

const MAX_LINES = 100;

/** Lote 177: as linhas do carrinho, para o servidor dizer quais são novidade. Só SKU e quantidade. */
function checkLines(raw: unknown): { sku: string; qty: number }[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const lines: { sku: string; qty: number }[] = [];
  for (const l of raw.slice(0, MAX_LINES)) {
    const sku = (l as { sku?: unknown } | null)?.sku;
    const qty = (l as { qty?: unknown } | null)?.qty;
    if (typeof sku === "string" && sku && sku.length <= 200 && Number.isInteger(qty) && (qty as number) > 0) {
      lines.push({ sku, qty: qty as number });
    }
  }
  return lines;
}

export async function POST(req: Request): Promise<Response> {
  let payload: { code?: unknown; lines?: unknown; cpf?: unknown };
  try {
    payload = (await req.json()) as { code?: unknown; lines?: unknown; cpf?: unknown };
  } catch {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  const code = typeof payload.code === "string" ? payload.code.trim() : "";
  if (!code || code.length > 40) {
    // G1176: reason é o rótulo de sempre da medição; message, o texto novo da tela.
    return Response.json(
      {
        error: "coupon_invalid",
        reason: "Cupom não encontrado",
        message: "Não achamos esse cupom. Confira o código e digite de novo.",
      },
      { status: 409 },
    );
  }
  const session = await sessionUser();
  if (session) {
    return checkoutFetch("/api/promos/check", {
      method: "POST",
      body: JSON.stringify({ code, collectaUserId: session.user.id, lines: checkLines(payload.lines) }),
    });
  }
  // G1440: sem conta, o código vale com o CPF da etapa 2 (1 uso por CPF, conferido no
  // servidor). Cada IP tem um teto de tentativas, para ninguém testar CPFs em série.
  if (!allowCouponTry(requestIP(req))) {
    return Response.json({ error: "muitas_tentativas" }, { status: 429 });
  }
  const cpf = typeof payload.cpf === "string" ? payload.cpf.replace(/\D/g, "") : "";
  return checkoutFetch("/api/promos/check", {
    method: "POST",
    body: JSON.stringify({ code, ...(cpf.length === 11 ? { cpf } : {}), lines: checkLines(payload.lines) }),
  });
}
