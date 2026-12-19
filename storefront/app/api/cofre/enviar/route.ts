import { checkoutFetch } from "@/lib/backend";
import { comContaDaSessao, lerCorpo } from "@/lib/cofre-sessao";
import { sessionUser } from "@/lib/session";
import { siteURL } from "@/lib/site";

// Lote 258 B: ENVIAR MEU COFRE. A conta vem só da sessão (o collectaUserId do corpo é
// apagado) e a volta do pagamento é a do site. Nunca repete: pode criar um pagamento.
export async function POST(req: Request): Promise<Response> {
  const session = await sessionUser();
  if (!session) {
    return Response.json({ error: "login_obrigatorio" }, { status: 401 });
  }
  const payload = await lerCorpo(req);
  if (!payload) {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  const corpo = comContaDaSessao(payload, session.user.id);
  return checkoutFetch("/api/storefront/cofre/enviar", {
    method: "POST",
    body: JSON.stringify({ ...corpo, backURLBase: siteURL }),
  });
}
