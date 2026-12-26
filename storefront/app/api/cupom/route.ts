import { checkoutFetch } from "@/lib/backend";
import { sessionUser } from "@/lib/session";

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
  let payload: { code?: unknown; lines?: unknown };
  try {
    payload = (await req.json()) as { code?: unknown; lines?: unknown };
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
  if (!session) {
    return Response.json({ error: "login_required" }, { status: 401 });
  }
  return checkoutFetch("/api/promos/check", {
    method: "POST",
    body: JSON.stringify({ code, collectaUserId: session.user.id, lines: checkLines(payload.lines) }),
  });
}
