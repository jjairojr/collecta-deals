import "server-only";

// G565: cada publicação que mexe no servidor o deixa uns 3 a 5 s fora (o Railway
// para o antigo antes de subir o novo, por causa do volume). Nesse meio a borda
// responde 502/503 ou a conexão cai. Só as leituras desta lista repetem sozinhas;
// o cliente segue em "carregando" e recebe uma resposta só.
//
// LISTA FECHADA. O que não está aqui vai uma vez só: criar pedido, cartão, Pix,
// gravar o rascunho, cupom, complemento e a conta. Nome, método e caminho têm de
// bater os três; se um não bate, a chamada também vai uma vez só.
export const REPETE = {
  /** Cotação do frete (/api/frete). */
  frete: { method: "POST", path: /^\/api\/shipping\/quote$/ },
  /** Estoque do carrinho (/api/carrinho/estoque), lido do catálogo público. */
  "estoque-do-carrinho": { method: "GET", path: /^\/api\/storefront$/ },
  /** Leitura de um pedido (/api/pedido/{id}), com ou sem payment_id. */
  "leitura-do-pedido": { method: "GET", path: /^\/api\/orders\/[a-f0-9]{16}(\?payment_id=\d+)?$/ },
  /** Leitura do rascunho do checkout pelo código (/api/checkout-draft/redeem). */
  "leitura-do-rascunho": { method: "POST", path: /^\/api\/checkout-draft\/redeem$/ },
} as const;

export type Repete = keyof typeof REPETE;

/** Só estas respostas repetem, além de erro de rede. 4xx, 500 e 504 nunca. */
export const REPETE_STATUS: readonly number[] = [502, 503];
/** No máximo 3 tentativas: a 2ª uns 2 s depois e a 3ª mais 3 s depois. */
export const ESPERAS_MS: readonly number[] = [2000, 3000];
/** Teto da conta toda: não começa outra tentativa se ela passaria de 6,5 s. */
export const LIMITE_MS = 6500;
/**
 * Teto da leitura do pedido com payment_id: o servidor consulta o Mercado Pago antes de
 * responder, e cortar a conexão cancela essa consulta. Fica abaixo dos 10 s da tela.
 */
export const LIMITE_PAGAMENTO_MS = 9000;

/** O teto da conta: 9 s só na leitura do pedido com payment_id; o resto, 6,5 s. */
export function limiteDe(nome: string | undefined, path: string): number {
  return nome === "leitura-do-pedido" && /\?payment_id=\d+$/.test(path) ? LIMITE_PAGAMENTO_MS : LIMITE_MS;
}

const dormir = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** Diz se a chamada pode repetir: nome da lista, com o método e o caminho dele. */
export function podeRepetir(nome: string | undefined, method: string | undefined, path: string): boolean {
  if (!nome || !Object.hasOwn(REPETE, nome)) {
    return false;
  }
  const regra = REPETE[nome as Repete];
  return (method ?? "GET").toUpperCase() === regra.method && regra.path.test(path);
}

/**
 * Faz a chamada e, se ela pode repetir (veja REPETE), tenta de novo em 502, 503 ou
 * erro de rede, até 3 vezes e dentro de LIMITE_MS. Devolve a última resposta; se a
 * última foi erro de rede, joga o erro como antes. Cada tentativa recebe o tempo que
 * sobra até LIMITE_MS (`prazoMs`), para quem quiser pôr um prazo nela.
 */
export async function comRepeticao(
  nome: string | undefined,
  method: string | undefined,
  path: string,
  chamar: (prazoMs: number) => Promise<Response>,
  esperas: readonly number[] = ESPERAS_MS,
  limite = LIMITE_MS,
  esperar: (ms: number) => Promise<void> = dormir,
  agora: () => number = Date.now,
): Promise<Response> {
  const pode = podeRepetir(nome, method, path);
  const inicio = agora();
  for (let tentativa = 0; ; tentativa++) {
    let res: Response | undefined;
    let erro: unknown;
    try {
      res = await chamar(Math.max(1, limite - (agora() - inicio)));
    } catch (err) {
      erro = err;
    }
    const falhou = res === undefined || REPETE_STATUS.includes(res.status);
    const espera = esperas[tentativa];
    const repete = pode && falhou && espera !== undefined && agora() - inicio + espera <= limite;
    if (!repete) {
      if (res === undefined) {
        throw erro;
      }
      return res;
    }
    // Sem await: o corpo de uma resposta copiada (tee) só termina de cancelar quando a
    // outra cópia também cancela, e a espera ficava presa (G565, leitura do pedido).
    void res?.body?.cancel().catch(() => {});
    await esperar(espera);
  }
}

// Server-side bridge to the Go API's checkout endpoints. The shared token never
// reaches the browser: only these route handlers add it. `repete` só vale para os
// nomes da lista REPETE; sem ele, a chamada vai uma vez só.
export async function checkoutFetch(
  path: string,
  init: RequestInit = {},
  repete?: Repete,
): Promise<Response> {
  const base = process.env.STOREFRONT_API;
  const token = process.env.STOREFRONT_TOKEN;
  if (!base || !token) {
    return Response.json({ error: "checkout desligado" }, { status: 503 });
  }
  const headers = new Headers(init.headers);
  headers.set("X-Storefront-Token", token);
  headers.set("Content-Type", "application/json");
  // G565: a leitura que repete por GET (o pedido) leva um prazo em cada tentativa. Sem
  // signal, o fetch do Next junta GETs iguais da mesma requisição: a 2ª tentativa
  // recebia a cópia do 502 da 1ª, e a conta travava. Com o prazo, nada é juntado e a
  // conta toda fica dentro do teto (limiteDe). As chamadas que vão uma vez só não mudam.
  const prazo = podeRepetir(repete, init.method, path) && (init.method ?? "GET").toUpperCase() === "GET";
  try {
    const res = await comRepeticao(
      repete,
      init.method,
      path,
      (prazoMs) =>
        fetch(`${base}${path}`, {
          ...init,
          headers,
          cache: "no-store",
          ...(prazo ? { signal: AbortSignal.timeout(prazoMs) } : {}),
        }),
      ESPERAS_MS,
      limiteDe(repete, path),
    );
    const body = await res.text();
    return new Response(body, {
      status: res.status,
      headers: {
        "Content-Type": res.headers.get("Content-Type") ?? "application/json",
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return Response.json({ error: "backend indisponível" }, { status: 502 });
  }
}
