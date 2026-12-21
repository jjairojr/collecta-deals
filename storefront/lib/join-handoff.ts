// G906: o link de complemento leva ao checkout já em "Juntar com pedido", sem o
// número do pedido no endereço. O GA4 e o Pixel mandam o endereço inteiro em cada
// evento (page_location, dl), então nada que leve ao pedido fica na barra:
//
// - /complemento/<código>: o servidor guarda o código num cookie desta página e
//   manda para /complemento, sem código. A página que mede nunca vê o código.
// - /checkout: o número vai no sessionStorage, numa chave só, apagada quando o
//   pedido é criado. O ?join= antigo volta para /checkout sem ele.

/** A chave única do número do pedido que vai junto, nesta aba. */
export const JOIN_KEY = "collecta.juntar";
/** O cookie que leva o código do link de /complemento/<código> para /complemento. */
export const COMPLEMENT_COOKIE = "collecta_complemento";
/** Meia hora: dá para recarregar a página do complemento sem abrir o link de novo. */
export const COMPLEMENT_COOKIE_MAX_AGE = 1800;

const ORDER_RE = /^\d{1,12}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{1,200}$/;

/** O mesmo formato que a rota /api/complemento/[token] aceita. */
export function isComplementToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

function session(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Guarda o número do pedido que vai junto. Número fora do formato não é guardado. */
export function saveJoinOrder(order: number | string, store: Storage | null = session()): void {
  const value = String(order);
  if (!store || !ORDER_RE.test(value)) {
    return;
  }
  try {
    store.setItem(JOIN_KEY, value);
  } catch {
    // sem armazenamento: o checkout abre no frete e a pessoa escolhe "juntar"
  }
}

/** O número guardado, ou null. Não apaga: recarregar o checkout continua em "juntar". */
export function readJoinOrder(store: Storage | null = session()): string | null {
  try {
    const value = store?.getItem(JOIN_KEY) ?? null;
    return value !== null && ORDER_RE.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** O pedido foi criado: o número não fica para a próxima compra. */
export function clearJoinOrder(store: Storage | null = session()): void {
  try {
    store?.removeItem(JOIN_KEY);
  } catch {
    // sem armazenamento, nada a apagar
  }
}

/**
 * O /checkout com ?join= (aba antiga, histórico) vai para o mesmo endereço sem ele,
 * antes de o GA e o Pixel carregarem. Sem ?join=, null.
 */
export function checkoutWithoutJoin(sp: Record<string, string | string[] | undefined>): string | null {
  if (!("join" in sp)) {
    return null;
  }
  const rest = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (key === "join" || value === undefined) {
      continue;
    }
    for (const v of Array.isArray(value) ? value : [value]) {
      rest.append(key, v);
    }
  }
  const query = rest.toString();
  return query ? `/checkout?${query}` : "/checkout";
}
