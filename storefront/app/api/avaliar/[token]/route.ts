import { NO_STORE } from "@/lib/account-api";
import { isReviewToken, REVIEW_MAX_BYTES } from "@/lib/avaliacoes";
import { checkoutFetch } from "@/lib/backend";

// Lote 257: o formulário de avaliar fala só com estas rotas. O token do site vai
// daqui ao servidor, nunca ao navegador. O IP de quem avalia vai para o limite de
// tentativas do servidor; nada daqui vai para log. Abrir e enviar vão uma vez só.

const NOT_FOUND = { error: "token_invalido" };

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  if (!isReviewToken(token)) {
    return Response.json(NOT_FOUND, { status: 404, headers: NO_STORE });
  }
  return checkoutFetch(`/api/storefront/avaliar/${token}`, {
    headers: { "X-Buyer-IP": buyerIP(req) },
  });
}

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  if (!isReviewToken(token)) {
    return Response.json(NOT_FOUND, { status: 404, headers: NO_STORE });
  }
  const raw = await req.text();
  if (new TextEncoder().encode(raw).length > REVIEW_MAX_BYTES) {
    return Response.json({ error: "corpo_grande" }, { status: 413, headers: NO_STORE });
  }
  let body: { nota?: unknown; comentario?: unknown; itens?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return Response.json({ error: "corpo_invalido" }, { status: 400, headers: NO_STORE });
  }
  if (!body || typeof body !== "object") {
    return Response.json({ error: "corpo_invalido" }, { status: 400, headers: NO_STORE });
  }
  // Só os campos combinados passam: o resto do corpo fica aqui.
  const itens = Array.isArray(body.itens)
    ? body.itens.flatMap((it: { linha?: unknown; nota?: unknown }) =>
        it && Number.isInteger(it.linha) && Number.isInteger(it.nota) ? [{ linha: it.linha, nota: it.nota }] : [],
      )
    : [];
  return checkoutFetch(`/api/storefront/avaliar/${token}`, {
    method: "POST",
    headers: { "X-Buyer-IP": buyerIP(req) },
    body: JSON.stringify({
      nota: body.nota,
      comentario: typeof body.comentario === "string" ? body.comentario : "",
      itens,
    }),
  });
}

function buyerIP(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  return forwarded.split(",")[0].trim();
}
