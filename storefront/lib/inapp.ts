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
// pagos; no Pix, 18 de 26).
// G655 (lote 202): tudo em 1 linha. Com 4, a barra do total cobria o preço da 1ª entrega
// a 360x652. Texto do Designer (lote-202.md, 15/12), igual no Instagram e no Facebook.
export const EARLY_PIX = "Pix aqui.";
export const EARLY_CARD_ASK = "Cartão?";
export const EARLY_CARD_LINK = "Abra no navegador";

/**
 * Aviso do passo 3: pelo botão vão o carrinho, a entrega e os dados (lote 159). Só por ele:
 * pelo ⋯ e pelo link copiado vai só o carrinho (G665, lote 205).
 */
export function stepCardText(app: InApp): string {
  return `Aqui dentro do ${IN_APP_NAME[app]}, o cartão não funciona. O botão abaixo abre a loja no navegador do celular com o carrinho, a entrega e os seus dados: lá você só digita o cartão. Ou pague no Pix aqui, com aprovação na hora.`;
}

// O que vai pelo ⋯ e pelo link copiado no passo 3: o endereço só leva SKU e quantidade.
export const MENU_CARRIES = "Vai só o carrinho, sem a entrega e os dados.";
export const COPY_LINK = "Ou copie o link (só o carrinho)";
export const LINK_COPIED = "Link copiado, só com o carrinho. Cole no Safari ou no Chrome.";

/** Folga, em px, entre a caixa do ⋯ e a barra do total. */
const PATH_GAP = 12;

/**
 * iPhone (lote 205): desce a tela até o botão do cartão e a caixa do ⋯ ficarem inteiros acima
 * da barra do total. Sem isso, o aviso nasce atrás da barra. Com os dois já à vista, não mexe.
 * A altura da barra vem medida na hora, porque ela muda. Só rola: o foco fica onde está.
 */
export function showCardPath(
  button: Pick<HTMLElement, "getBoundingClientRect">,
  box: Pick<HTMLElement, "getBoundingClientRect" | "scrollIntoView" | "style">,
  bar: number,
  viewport: number,
  reducedMotion: boolean,
): boolean {
  if (button.getBoundingClientRect().top >= 0 && box.getBoundingClientRect().bottom <= viewport - bar) {
    return false;
  }
  box.style.scrollMarginBottom = `${bar + PATH_GAP}px`;
  box.scrollIntoView({ block: "end", behavior: reducedMotion ? "instant" : "smooth" });
  return true;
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
