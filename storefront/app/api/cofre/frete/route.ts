import { checkoutFetch } from "@/lib/backend";
import { lerCorpo } from "@/lib/cofre-sessao";
import { sessionUser } from "@/lib/session";

// Lote 258 B: o frete do envio do cofre. A conta vem só da sessão; do corpo, só o CEP.
export async function POST(req: Request): Promise<Response> {
  const session = await sessionUser();
  if (!session) {
    return Response.json({ error: "login_obrigatorio" }, { status: 401 });
  }
  const payload = await lerCorpo(req);
  if (!payload) {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  const cep = typeof payload.cep === "string" ? payload.cep : "";
  return checkoutFetch("/api/storefront/cofre/frete", {
    method: "POST",
    body: JSON.stringify({ collectaUserId: session.user.id, cep }),
  });
}
