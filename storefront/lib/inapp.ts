// Navegador embutido do Instagram e do Facebook. De 14/11 a 09/12, os 5 pedidos
// no cartão feitos dentro desses apps venceram sem nenhuma tentativa de
// pagamento no Mercado Pago; os pagos pelo celular vieram do Safari ou do Chrome.
// Por isso, dentro do app, o cartão não cria pedido: leva o carrinho para o
// navegador do celular. Aqui ficam a detecção, o carrinho que vai junto no link
// e o link que pede ao celular para abrir fora do app.

export type InApp = "instagram" | "facebook";

export function inAppBrowser(ua: string): InApp | null {
  if (/Instagram/i.test(ua)) {
    return "instagram";
  }
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/.test(ua)) {
    return "facebook";
  }
  return null;
}

export const IN_APP_NAME: Record<InApp, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
};

export interface CartRef {
  sku: string;
  qty: number;
}

/** Dentro do app, o cartão vai para o navegador do celular em vez de criar o pedido. */
export function cardGoesOutside(app: InApp | null, method: "pix" | "card"): boolean {
  return app !== null && method === "card";
}

/**
 * No iPhone, o atalho do Safari não funciona em todo app (05/12: 9 toques no
 * Instagram 457 do iOS 26 e a página não saiu): lá o caminho certo é o menu ⋯.
 */
export function isIOS(ua: string): boolean {
  return /iPhone|iPad|iPod/i.test(ua);
}

/** Linhas e unidades aceitas num link: o mesmo teto da passagem do app. */
export const MAX_LINK_LINES = 20;
const MAX_QTY = 99;

function toBase64URL(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (const b of bytes) {
    bin += String.fromCharCode(b);
  }
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64URL(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** O carrinho no link: só SKU e quantidade; preço e estoque o servidor relê. */
export function encodeCart(lines: CartRef[]): string {
  return toBase64URL(JSON.stringify(lines.slice(0, MAX_LINK_LINES).map((l) => [l.sku, l.qty])));
}

/** Lê o carrinho do link; o que não for SKU e quantidade válidos fica de fora. */
export function decodeCart(s: string): CartRef[] {
  let raw: unknown;
  try {
    raw = JSON.parse(fromBase64URL(s));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: CartRef[] = [];
  for (const item of raw.slice(0, MAX_LINK_LINES)) {
    if (!Array.isArray(item) || typeof item[0] !== "string" || item[0] === "" || item[0].length > 200) {
      continue;
    }
    const qty = Number(item[1]);
    if (!Number.isInteger(qty) || qty < 1) {
      continue;
    }
    out.push({ sku: item[0], qty: Math.min(qty, MAX_QTY) });
  }
  return out;
}

/** Link que leva o carrinho para outro navegador. */
export function cartLink(origin: string, lines: CartRef[], app?: InApp | null): string {
  return `${origin}/carrinho/levar?l=${encodeCart(lines)}${exitSuffix(app)}`;
}

// O app de onde a pessoa saiu (lote 159): mede a chegada lá fora, sem nada pessoal.
function exitSuffix(app?: InApp | null): string {
  return app ? `&de=${app}` : "";
}

/**
 * Endereço do checkout com o carrinho. Fica na barra do app enquanto o cartão
 * está escolhido: o "⋯ › Abrir no navegador" do Instagram e do Facebook abre esse
 * endereço, e o checkout manda para /carrinho/levar com o carrinho junto.
 */
export function checkoutCartPath(lines: CartRef[], app?: InApp | null): string {
  return lines.length > 0 ? `/checkout?l=${encodeCart(lines)}${exitSuffix(app)}` : "/checkout";
}

/**
 * Link que pede ao celular o navegador de fora: no Android, um intent sem
 * pacote (abre o navegador padrão); no iPhone, o esquema do Safari. Fora disso,
 * o próprio link.
 */
export function externalURL(url: string, ua: string): string {
  const u = new URL(url);
  if (/Android/i.test(ua)) {
    // O "#r=<código>" do lote 159 vai antes do "#Intent;": o Android separa pelo último "#Intent;".
    return `intent://${u.host}${u.pathname}${u.search}${u.hash}#Intent;scheme=https;S.browser_fallback_url=${encodeURIComponent(url)};end`;
  }
  if (/iPhone|iPad|iPod/i.test(ua)) {
    return `x-safari-${url}`;
  }
  return url;
}

// G498: quem vem do anúncio descobria só no passo 3 que o cartão não funciona aqui
// dentro, depois de digitar tudo. O aviso vem no passo 1, antes do CEP.
// G546 (lote 170): no app, o Pix vem primeiro (no cartão, 3 de 24 pedidos foram
// pagos; no Pix, 18 de 26). O aviso do cartão vira uma linha menor, abaixo, com o link.
// Texto do Designer (lote-170.md, 13/12).
export const EARLY_PIX_LEAD = "Pix:";

export function earlyPixText(app: InApp): string {
  return `aprovação na hora, sem sair do ${IN_APP_NAME[app]}.`;
}

export const EARLY_CARD_ASK = "Vai pagar no cartão?";
export const EARLY_CARD_LINK = "Abra no navegador";
// Non-breaking space between "O" and "carrinho": at 390 the "O" was left alone at the end of
// the line (Designer, lote 170 finish, done in lote 167).
export const EARLY_CARD_AFTER = ". O\u00a0carrinho vai junto.";

/** Aviso do passo 3: o carrinho, a entrega e os dados vão junto (lote 159). */
export function stepCardText(app: InApp): string {
  return `Aqui dentro do ${IN_APP_NAME[app]}, o cartão não funciona. Abra a loja no navegador do celular: o carrinho, a entrega e os seus dados vão junto, e lá você só digita o cartão. Ou pague no Pix aqui mesmo, com aprovação na hora.`;
}

/** Nota no passo Pagamento quando os dados chegam do app pelo rascunho (lote 159). */
export const DRAFT_LOADED_NOTE = "Seus dados e a entrega vieram junto. Confira o frete e pague no cartão.";

/** O link chegou sem carrinho (passou dos 5 minutos ou o cookie não veio). */
export const LINK_EXPIRED =
  "O carrinho não veio pelo link. Volte ao navegador anterior e toque em abrir no navegador de novo.";

/** Nota no topo do passo 1 quando o carrinho chega pelo link, já no checkout. */
export function linkLoadedNote(count: number, missing: number): string {
  const gone =
    missing === 0 ? "" : ` ${missing} ${missing === 1 ? "item esgotou e ficou" : "itens esgotaram e ficaram"} de fora.`;
  if (count === 0) {
    return `Nenhum item do link está disponível.${gone}`;
  }
  return `Carrinho carregado: ${count} ${count === 1 ? "item" : "itens"}.${gone} Falta a entrega e os seus dados.`;
}
