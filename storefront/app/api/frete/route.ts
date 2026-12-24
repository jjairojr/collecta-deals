import { checkoutFetch } from "@/lib/backend";
import { comContaDaSessao, lerCorpo, LIMITE_CONTA_MS, noLimite } from "@/lib/cofre-sessao";
import { sessionUser } from "@/lib/session";

// G940: a cotação de teste do QA chega com X-Collecta-Teste. O site só repassa o aviso ao
// servidor, que marca "teste" na linha do frete do log. A cotação, o corpo e a resposta
// não mudam. O valor recebido não segue: vai sempre "1", e sem o cabeçalho nada vai.
const TESTE = "X-Collecta-Teste";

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
  const headers = req.headers.get(TESTE)?.trim() ? { [TESTE]: "1" } : undefined;
  return checkoutFetch("/api/shipping/quote", { method: "POST", body, headers }, "frete");
}
