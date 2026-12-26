import { checkoutFetch } from "@/lib/backend";
import { sessionUser } from "@/lib/session";

// Lote 258 B: o cofre de quem está logado. A conta vem só da sessão (sessionUser), nunca
// do navegador: a rota não lê corpo nem query, então um collectaUserId mandado pela
// página não chega ao servidor (condição do CEO).
export async function GET(): Promise<Response> {
  const session = await sessionUser();
  if (!session) {
    return Response.json({ error: "login_obrigatorio" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  return checkoutFetch(`/api/storefront/cofre?collectaUserId=${encodeURIComponent(session.user.id)}`);
}
