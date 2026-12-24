// G894: a cada deploy o servidor fica fora 15 a 22 s, e o proxy responde 502/503/504.
// O catálogo (lib/catalog.ts), o mercado (lib/market.ts) e a vitrine (lib/vitrine.ts)
// repetem com as mesmas tentativas e esperas: 4 novas tentativas, 37 s ao todo.
export const RETRY_STATUSES = new Set([502, 503, 504]);
export const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000];

/**
 * Busca e repete só em 502/503/504, com as esperas de RETRY_DELAYS_MS. Devolve a primeira
 * resposta que não é para repetir, ou a última depois das esperas. Erro de rede sobe sem
 * repetir, como no catálogo.
 */
export async function fetchRetrying(url: string, init?: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, init);
    const delay = RETRY_DELAYS_MS[attempt];
    if (res.ok || !RETRY_STATUSES.has(res.status) || delay === undefined) {
      return res;
    }
    await new Promise((r) => setTimeout(r, delay));
  }
}
