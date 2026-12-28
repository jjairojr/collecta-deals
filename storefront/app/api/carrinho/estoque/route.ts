import { NO_STORE } from "@/lib/account-api";
import { cartStock } from "@/lib/catalog";

const MAX_LINES = 200;

interface StockInput {
  lines?: { sku?: unknown; qty?: unknown }[];
}

// Quanto há agora de cada item do carrinho, e o preço de hoje (G1230), para a tela
// avisar antes do pagamento.
export async function POST(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => null)) as StockInput | null;
  const raw = Array.isArray(body?.lines) ? body.lines.slice(0, MAX_LINES) : [];
  const lines = raw.flatMap((l) =>
    typeof l?.sku === "string" && Number.isInteger(l.qty) && (l.qty as number) > 0
      ? [{ sku: l.sku, qty: l.qty as number }]
      : [],
  );
  if (lines.length === 0) {
    return Response.json({ error: "sem itens" }, { status: 400, headers: NO_STORE });
  }
  try {
    const now = await cartStock(lines);
    if (now) {
      return Response.json(now, { headers: NO_STORE });
    }
  } catch {
    // servidor fora do ar: a tela fica como está e o pedido ainda confere o estoque
  }
  return Response.json({ error: "estoque indisponível" }, { status: 503, headers: NO_STORE });
}
