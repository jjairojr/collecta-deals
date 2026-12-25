// G1091: quando o servidor reinicia, ele responde 502 por uns 18 s. Uma consulta
// que cai nessa janela tenta de novo 1 vez, depois de uma pausa curta. Erro de rede
// conta como 5xx. Um 4xx é resposta de verdade e não repete.
//
// A segunda tentativa usa as mesmas opções (ou as de `retryInit`), com o mesmo
// `next.revalidate`: um `cache: "no-store"` aqui tiraria a página do ISR.
// O Next só guarda no cache uma resposta 200, então a falha nunca fica guardada.
//
// Dentro da página, o Next junta duas consultas iguais da mesma montagem e devolve à
// segunda a resposta da primeira (o mesmo 502). Ele só deixa passar a consulta que
// leva um `signal`, e o `signal` não entra na chave do cache. Por isso a 2ª tentativa
// leva um `signal` novo, que nunca aborta.

export const RETRY_DELAY_MS = 500;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Um 5xx, ou nenhuma resposta (erro de rede). */
export function upstreamFailed(res: Response | null): boolean {
  return res === null || res.status >= 500;
}

async function attempt(url: string, init: RequestInit): Promise<Response | null> {
  try {
    return await fetch(url, init);
  } catch {
    return null;
  }
}

/**
 * Faz a consulta e, num 5xx ou erro de rede, tenta de novo 1 vez.
 * Devolve a última resposta, ou null se as duas tentativas não tiveram resposta.
 */
export async function fetchUpstream(
  url: string,
  init: RequestInit,
  retryInit: RequestInit = init,
): Promise<Response | null> {
  const first = await attempt(url, init);
  if (!upstreamFailed(first)) {
    return first;
  }
  await sleep(RETRY_DELAY_MS);
  return attempt(url, { ...retryInit, signal: retryInit.signal ?? new AbortController().signal });
}
