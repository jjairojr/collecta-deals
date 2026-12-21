// G906: o link de complemento leva ao checkout já em "Juntar com pedido", sem o
// número do pedido no endereço. O GA4 e o Pixel mandam o endereço inteiro em cada
// evento (page_location, dl), então nada que leve ao pedido fica na barra:
//
// - /complemento/<código>: o servidor guarda o código num cookie desta página e
//   manda para /complemento, sem código. A página que mede nunca vê o código.
// - /checkout: o número vai no sessionStorage, numa chave só, com a hora. Vale 30 min
//   (o mesmo do cookie e do checkout guardado da aba) e sai quando o pedido é criado,
//   quando o carrinho fica vazio ou quando a pessoa escolhe outra entrega. O ?join=
//   antigo volta para /checkout sem ele.

/** A chave única do número do pedido que vai junto, nesta aba. */
export const JOIN_KEY = "collecta.juntar";
/** O cookie que leva o código do link de /complemento/<código> para /complemento. */
export const COMPLEMENT_COOKIE = "collecta_complemento";
/** Meia hora: dá para recarregar a página do complemento sem abrir o link de novo. */
export const COMPLEMENT_COOKIE_MAX_AGE = 1800;
/** A mesma meia hora para o número no sessionStorage. */
export const JOIN_TTL_MS = COMPLEMENT_COOKIE_MAX_AGE * 1000;
/**
 * O checkout guardado da aba (lote 293, #409: RESUME_KEY em lib/checkout-resume.ts).
 * O link de complemento é o mais novo: ao chegar, o guardado sai e só o "juntar" decide
 * a entrega. Sem isso, a volta da aba trocava o modo depois do "juntar".
 */
export const TAB_CHECKOUT_KEY = "collecta.checkout.v1";

const ORDER_RE = /^\d{1,12}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{1,200}$/;

/** O mesmo formato que a rota /api/complemento/[token] aceita. */
export function isComplementToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

type JoinStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function session(): JoinStorage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/**
 * Chegou pelo link: guarda o número e a hora, e tira o checkout guardado da aba.
 * Número fora do formato não é guardado.
 */
export function saveJoinOrder(order: number | string, now = Date.now(), store: JoinStorage | null = session()): void {
  const value = String(order);
  if (!store || !ORDER_RE.test(value)) {
    return;
  }
  try {
    store.removeItem(TAB_CHECKOUT_KEY);
    store.setItem(JOIN_KEY, JSON.stringify({ order: value, savedAt: now }));
  } catch {
    // sem armazenamento: o checkout abre no frete e a pessoa escolhe "juntar"
  }
}

/** O número, se a chave vale: formato certo, hora no passado e menos de 30 min. */
export function parseJoinOrder(raw: string | null, now: number): string | null {
  if (!raw) {
    return null;
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (data === null || typeof data !== "object" || Array.isArray(data)) {
    return null;
  }
  const { order, savedAt } = data as Record<string, unknown>;
  if (typeof order !== "string" || !ORDER_RE.test(order)) {
    return null;
  }
  if (typeof savedAt !== "number" || !Number.isFinite(savedAt) || savedAt > now || now - savedAt > JOIN_TTL_MS) {
    return null;
  }
  return order;
}

/**
 * O número guardado, ou null. Recarregar dentro da meia hora continua em "juntar";
 * vencida ou quebrada, a chave é apagada aqui mesmo.
 */
export function readJoinOrder(now = Date.now(), store: JoinStorage | null = session()): string | null {
  let raw: string | null = null;
  try {
    raw = store?.getItem(JOIN_KEY) ?? null;
  } catch {
    return null;
  }
  if (raw === null) {
    return null;
  }
  const order = parseJoinOrder(raw, now);
  if (!order) {
    clearJoinOrder(store);
  }
  return order;
}

/** Pedido criado, carrinho vazio ou outra entrega: o número não fica para depois. */
export function clearJoinOrder(store: JoinStorage | null = session()): void {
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
