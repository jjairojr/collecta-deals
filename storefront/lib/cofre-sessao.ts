// Lote 258 B, condição do CEO: toda rota do site que fala com a cotação ou com o cofre
// apaga o collectaUserId que vem do navegador e usa só a conta da sessão (sessionUser()),
// como app/api/pedido/route.ts. Funções puras, testadas em tests/cofre-sessao.test.mjs.

export type Corpo = Record<string, unknown>;

/** O corpo JSON do pedido como objeto, ou null quando não é um objeto. */
export async function lerCorpo(req: Request): Promise<Corpo | null> {
  try {
    const valor: unknown = await req.json();
    return valor && typeof valor === "object" && !Array.isArray(valor) ? (valor as Corpo) : null;
  } catch {
    return null;
  }
}

/** Cópia do corpo sem o collectaUserId do navegador, com o da sessão quando há conta. */
export function comContaDaSessao(corpo: Corpo, userId: string | null | undefined): Corpo {
  const resto = { ...corpo };
  delete resto.collectaUserId;
  return userId ? { ...resto, collectaUserId: userId } : resto;
}

/** Lote 258 B (achado do QA): quanto a cotação espera a conta da sessão antes de seguir sem ela. */
export const LIMITE_CONTA_MS = 1500;

/** O valor da promessa, ou null se ela falhar ou passar de `ms`. Assim a API de contas
 *  travada não trava a cotação de quem está logado: ela sai sem conta, como a de visitante. */
export async function noLimite<T>(promessa: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const estouro = new Promise<null>((fim) => {
    timer = setTimeout(() => fim(null), ms);
  });
  try {
    return await Promise.race([promessa.catch(() => null), estouro]);
  } finally {
    clearTimeout(timer);
  }
}
