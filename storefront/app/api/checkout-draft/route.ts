import { checkoutFetch } from "@/lib/backend";
import { cleanDraft, DRAFT_MAX_BYTES } from "@/lib/checkout-draft";

// Lote 159: grava o rascunho do checkout (o que a pessoa preencheu dentro do
// Instagram ou do Facebook) e devolve o código de uso único. Só os campos
// combinados passam; o IP de quem compra vai para o limite por IP do servidor.
// Nada daqui vai para log.
export async function POST(req: Request): Promise<Response> {
  const raw = await req.text();
  if (raw.length > DRAFT_MAX_BYTES) {
    return Response.json({ error: "rascunho_grande" }, { status: 413 });
  }
  let body: { draft?: unknown };
  try {
    body = JSON.parse(raw) as { draft?: unknown };
  } catch {
    return Response.json({ error: "rascunho_invalido" }, { status: 400 });
  }
  const draft = cleanDraft(body?.draft);
  if (!draft) {
    return Response.json({ error: "rascunho_invalido" }, { status: 400 });
  }
  return checkoutFetch("/api/checkout-draft", {
    method: "POST",
    headers: { "X-Buyer-IP": buyerIP(req) },
    body: JSON.stringify({ draft }),
  });
}

function buyerIP(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  return forwarded.split(",")[0].trim();
}
