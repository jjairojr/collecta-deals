import { checkoutFetch } from "@/lib/backend";
import { comContaDaSessao, lerCorpo, LIMITE_CONTA_MS, noLimite } from "@/lib/cofre-sessao";
import { sessionUser } from "@/lib/session";

export async function POST(req: Request): Promise<Response> {
  const payload = await lerCorpo(req);
  if (!payload) {
    return Response.json({ error: "pedido inválido" }, { status: 400 });
  }
  // Lote 258 B: a cotação só oferece "Guardar no meu cofre" para a conta da sessão. O
  // collectaUserId que o navegador mandar é apagado; sem login, vai sem conta. Se a conta
  // não responder em 1,5 s, a cotação também segue sem conta (só some a opção do cofre).
  const session = await noLimite(sessionUser(), LIMITE_CONTA_MS);
  const body = JSON.stringify(comContaDaSessao(payload, session?.user.id));
  return checkoutFetch("/api/shipping/quote", { method: "POST", body }, "frete");
}
