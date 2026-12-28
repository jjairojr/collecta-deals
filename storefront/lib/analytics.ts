"use client";

import type { Accessory, CartLine, ProductKind, Sealed, Single } from "@/lib/types";
import type { ButtonWait } from "@/lib/card-button";
import { firstBeginCheckout } from "@/lib/checkout-once";
import { feedID } from "@/lib/feed-id";
import { gaSend } from "@/lib/ga";
import { GAME_NAMES } from "@/lib/games";
import { measuring } from "@/lib/measure";
import { pixelTrack, type PixelParams } from "@/lib/meta-pixel";
import type { PurchaseSend } from "@/lib/purchase-once";

const CURRENCY = "BRL";

export interface GAItem {
  item_id: string;
  item_name: string;
  item_category?: string;
  item_category2: ProductKind;
  item_category3?: string;
  item_variant?: string;
  item_brand?: string;
  price: number;
  quantity: number;
  item_list_name?: string;
}

type GAValue = string | number | boolean | GAItem[];
type GAParams = Record<string, GAValue | undefined>;

const PIXEL_EVENTS: Record<string, string> = {
  view_item: "ViewContent",
  add_to_cart: "AddToCart",
  add_to_wishlist: "AddToWishlist",
  search: "Search",
  begin_checkout: "InitiateCheckout",
  add_payment_info: "AddPaymentInfo",
  generate_lead: "Lead",
  purchase: "Purchase",
  whatsapp_contact: "Contact",
  sign_up: "CompleteRegistration",
};

// G1441: o Pixel manda o id do catálogo do Meta (o mesmo do meta.csv, feedID do slug), não o
// slug cru, que passa de 50 letras em 1 a cada 5 produtos. O GA segue com o slug. `ids`
// troca o id de uma linha (a compra de pedido antigo, sem slug, fica com o nome).
function pixelParams(params: GAParams, ids?: string[]): PixelParams {
  const items = Array.isArray(params.items) ? params.items : [];
  const out: PixelParams = {};
  if (typeof params.value === "number") {
    out.value = params.value;
    out.currency = CURRENCY;
  }
  if (typeof params.search_term === "string") {
    out.search_string = params.search_term;
  }
  // Where an add to cart came from (an offer, a list), so offers can be measured.
  if (typeof params.item_list_name === "string") {
    out.content_category = params.item_list_name;
  }
  if (items.length > 0) {
    out.content_type = "product";
    const id = (i: GAItem, n: number) => ids?.[n] ?? feedID(i.item_id);
    out.content_ids = items.map(id);
    out.contents = items.map((i, n) => ({ id: id(i, n), quantity: i.quantity }));
    out.num_items = items.reduce((sum, i) => sum + i.quantity, 0);
    if (items.length === 1) {
      out.content_name = items[0].item_name;
    }
  }
  return out;
}

function send(name: string, params: GAParams, eventID?: string): void {
  const pixelEvent = PIXEL_EVENTS[name];
  if (pixelEvent) {
    pixelTrack(pixelEvent, pixelParams(params), eventID);
  }
  gaSend(name, params);
}

function reais(cents: number): number {
  return Math.round(cents) / 100;
}

function itemsValue(items: GAItem[]): number {
  const cents = items.reduce(
    (sum, i) => sum + Math.round(i.price * 100) * i.quantity,
    0,
  );
  return reais(cents);
}

export function singleItem(item: Single, quantity = 1): GAItem {
  return {
    item_id: item.slug,
    item_name: item.name,
    item_category: item.game,
    item_category2: "single",
    item_category3: item.set,
    item_variant: [item.variant, item.condition, item.language]
      .filter(Boolean)
      .join(" · "),
    price: reais(item.price),
    quantity,
  };
}

export function sealedItem(item: Sealed | Accessory, quantity = 1): GAItem {
  return {
    item_id: item.slug,
    item_name: item.name,
    item_category: item.game,
    item_category2: item.kind,
    item_category3: item.set,
    item_variant: item.language,
    price: reais(item.price),
    quantity,
  };
}

export function cartLineItem(l: CartLine): GAItem {
  return {
    item_id: l.slug,
    item_name: l.name,
    item_category2: l.kind,
    item_variant: l.meta,
    item_brand: l.seller,
    price: reais(l.price),
    quantity: l.qty,
  };
}

export function catalogItem(item: Single | Sealed | Accessory): GAItem {
  return item.kind === "single" ? singleItem(item) : sealedItem(item);
}

export function trackViewItem(item: GAItem): void {
  send("view_item", {
    currency: CURRENCY,
    value: itemsValue([item]),
    items: [item],
  });
}

/** O ADICIONAR da carta ficou inteiro na tela. Vai em `content_type`, que o GA4 já lê sem dimensão nova. */
export function trackCardButtonView(wait: ButtonWait): void {
  send("card_button_view", { content_type: wait });
}

export function trackViewItemList(
  items: GAItem[],
  listId: string,
  listName: string,
): void {
  send("view_item_list", {
    item_list_id: listId,
    item_list_name: listName,
    items,
  });
}

export function trackSelectItem(item: GAItem, listName?: string): void {
  send("select_item", { item_list_name: listName, items: [item] });
}

/**
 * `listName` names where the add came from ("oferta_toast_acessorio",
 * "carrinho_kit_30anos"…): GA4 item_list_name, Meta Pixel content_category.
 */
export function trackAddToCart(item: GAItem, listName?: string): void {
  send("add_to_cart", {
    currency: CURRENCY,
    value: itemsValue([item]),
    item_list_name: listName,
    items: [listName ? { ...item, item_list_name: listName } : item],
  });
}

export function trackRemoveFromCart(line: CartLine): void {
  const item = cartLineItem(line);
  send("remove_from_cart", {
    currency: CURRENCY,
    value: itemsValue([item]),
    items: [item],
  });
}

export function trackViewCart(lines: CartLine[]): void {
  const items = lines.map(cartLineItem);
  send("view_cart", {
    currency: CURRENCY,
    value: itemsValue(items),
    items,
  });
}

export function trackBeginCheckout(
  lines: CartLine[],
  totalCents: number,
  coupon?: string,
): void {
  if (!measuring() || !firstBeginCheckout()) {
    return;
  }
  send("begin_checkout", {
    currency: CURRENCY,
    value: reais(totalCents),
    coupon,
    items: lines.map(cartLineItem),
  });
}

// Checkout steps: the shipping chosen (step 2) and the payment chosen (step 3).
export function trackAddShippingInfo(lines: CartLine[], totalCents: number, tier: string): void {
  send("add_shipping_info", {
    currency: CURRENCY,
    value: reais(totalCents),
    // G903: nenhum "#123" de pedido vai ao GA, mesmo que um rótulo novo traga um.
    shipping_tier: tier.replace(/\s*#\s*\d+/g, ""),
    items: lines.map(cartLineItem),
  });
}

/** Fim do passo 1 do checkout (dados válidos): separa quem para nos dados de quem para no frete. */
export function trackAddContactInfo(lines: CartLine[], totalCents: number): void {
  send("add_contact_info", {
    currency: CURRENCY,
    value: reais(totalCents),
    items: lines.map(cartLineItem),
  });
}

/**
 * Frete cotado: `origin` é `checkout` ou `cart`; `quote_status` é `ok`, `empty`
 * (nenhuma transportadora) ou `error`; `value` é o frete mais barato mostrado.
 */
export function trackShippingQuote(
  origin: "checkout" | "cart",
  status: "ok" | "empty" | "error",
  quote: { options: number; cheapestBRL: number; free: boolean },
  itemsCents: number,
): void {
  send("shipping_quote", {
    origin,
    quote_status: status,
    currency: CURRENCY,
    value: quote.cheapestBRL,
    shipping_options: quote.options,
    free_shipping: quote.free,
    items_value: reais(itemsCents),
  });
}

export function trackAddPaymentInfo(lines: CartLine[], totalCents: number, paymentType: string): void {
  send("add_payment_info", {
    currency: CURRENCY,
    value: reais(totalCents),
    payment_type: paymentType,
    items: lines.map(cartLineItem),
  });
}

export function trackApplyCoupon(coupon: string, discountCents: number): void {
  send("apply_coupon", {
    currency: CURRENCY,
    coupon,
    discount: reais(discountCents),
  });
}

export function trackGenerateLead(
  totalCents: number,
  source: "whatsapp_checkout" | "mercadopago" = "whatsapp_checkout",
): void {
  send("generate_lead", {
    currency: CURRENCY,
    value: reais(totalCents),
    lead_source: source,
  });
}

export interface PurchaseLine {
  /** G1434: o slug do produto na hora da compra. Pedido antigo vem sem. */
  slug?: string;
  name: string;
  kind: ProductKind;
  meta?: string;
  qty: number;
  unitBRL: number;
}

export function trackPurchase(
  orderId: string,
  lines: PurchaseLine[],
  totalBRL: number,
  shippingBRL: number,
  { pixel = true, onGA, inappOrigin }: Partial<PurchaseSend> & { inappOrigin?: string | null } = {},
): void {
  const params: GAParams = {
    transaction_id: orderId,
    currency: CURRENCY,
    value: totalBRL,
    shipping: shippingBRL,
    items: lines.map((l) => ({
      // G1434: o slug, como no view_item e no add_to_cart; pedido antigo, sem slug, fica com o nome.
      item_id: l.slug ?? l.name,
      item_name: l.name,
      item_category2: l.kind,
      item_variant: l.meta,
      price: l.unitBRL,
      quantity: l.qty,
    })),
  };
  if (pixel) {
    // Same id as the server's Purchase (Conversions API): "pedido-<order id>".
    const ids = lines.map((l) => (l.slug ? feedID(l.slug) : l.name));
    pixelTrack("Purchase", pixelParams(params, ids), `pedido-${orderId}`);
  }
  // Lote 159: a compra que veio da saída do Instagram ou do Facebook leva o app
  // (instagram, facebook ou outro). Só no GA: o Pixel recebe a compra como sempre.
  const ga: GAParams = inappOrigin ? { ...params, inapp_origin: inappOrigin } : params;
  // event_callback: o gtag chama depois de mandar, não ao pôr na fila.
  gaSend("purchase", onGA ? { ...ga, event_callback: onGA } : ga);
}

export function trackSearch(term: string): void {
  send("search", { search_term: term });
}

export function trackAddToWishlist(item: GAItem): void {
  send("add_to_wishlist", {
    currency: CURRENCY,
    value: itemsValue([item]),
    items: [item],
  });
}

export function trackFilterChange(
  filterType: string,
  filterValue: string,
  active: boolean,
): void {
  send("filter_change", {
    filter_type: filterType,
    filter_value: filterValue,
    filter_active: active,
  });
}

export function trackSortChange(sortId: string): void {
  send("sort_change", { sort_id: sortId });
}

export function trackWhatsAppContact(origin: string): void {
  send("whatsapp_contact", { origin });
}

export function trackLogin(): void {
  send("login", { method: "collecta" });
}

export function trackSignUp(withReferral: boolean): void {
  send("sign_up", { method: "collecta", referral: withReferral });
}

export function trackLogout(): void {
  send("logout", {});
}

export function trackLoginPrompt(origin: string): void {
  send("login_prompt", { origin });
}

export function trackViewAccount(unlocked: number, locked: number, used: number, referrals: number): void {
  send("view_account", {
    coupons_unlocked: unlocked,
    coupons_locked: locked,
    coupons_used: used,
    referrals,
  });
}

export function trackViewOrders(count: number): void {
  send("view_orders", { orders: count });
}

export function trackViewOrder(status: string, totalBRL: number, withCoupon: boolean): void {
  send("view_order", { order_status: status, value: totalBRL, currency: CURRENCY, with_coupon: withCoupon });
}

export function trackShareReferral(method: "whatsapp" | "copy_code" | "copy_link"): void {
  send("share", { method, content_type: "referral" });
}

export function trackRemoveCoupon(coupon: string): void {
  send("remove_coupon", { coupon });
}

export function trackCouponError(reason: string): void {
  send("coupon_error", { reason });
}

export function trackGetDirections(origin: string): void {
  send("get_directions", { origin });
}

export function trackSocialClick(network: string, origin: string): void {
  send("social_click", { network, origin });
}

export function trackViewStore(): void {
  send("view_store", {});
}

/**
 * Bloco "Tá com dúvida se somos confiáveis?": `trust_view` quando o bloco
 * aparece na tela (uma vez por página), `trust_click` no toque num vídeo ou
 * numa prova. `origin` é `carrinho`, `checkout` ou
 * `pagamento` (formulário do cartão); `trust_target` é o Reel
 * (`reel_<código>`) ou a prova tocada (`loja`, `devolucao`, `whatsapp`, `instagram`).
 */
export function trackTrustView(origin: string): void {
  send("trust_view", { origin });
}

export function trackTrustClick(origin: string, target: string): void {
  send("trust_click", { origin, trust_target: target });
}

/**
 * Lote 256: o empurrão para o frete grátis. Passam por send(), então respeitam o
 * ?nao-medir=1 como todo evento (lib/measure.ts).
 * - `free_shipping_bar_view`: a barra apareceu (uma vez por tela); `place` é `cart`, `toast`
 *   ou `checkout`; `missing_brl` é o que falta em reais (0 quando já é grátis).
 * - `free_shipping_add_suggested`: um "+ ADICIONAR" da faixa "Complete com" pôs a carta.
 * - `free_shipping_unlocked`: o total no Pix chegou ao mínimo (uma vez por sessão).
 */
export function trackFreeShippingBarView(place: string, missingBRL: number): void {
  send("free_shipping_bar_view", { place, missing_brl: missingBRL });
}

export function trackFreeShippingAddSuggested(item: GAItem, missingBRL: number): void {
  send("free_shipping_add_suggested", {
    currency: CURRENCY,
    value: itemsValue([item]),
    item_id: item.item_id,
    item_name: item.item_name,
    price: item.price,
    missing_brl: missingBRL,
    items: [item],
  });
}

export function trackFreeShippingUnlocked(place: string, totalCents: number): void {
  send("free_shipping_unlocked", { place, currency: CURRENCY, value: reais(totalCents) });
}

export function trackViewOrderArt(name: string): void {
  send("view_order_art", { item_name: name });
}

/**
 * Aviso do cartão dentro do navegador do Instagram ou do Facebook: `action` é
 * `view` (apareceu), `open_browser` (tocou em abrir no navegador) ou
 * `choose_pix` (tocou em pagar no Pix), `copy_link` (copiou o link do carrinho);
 * `inapp_browser` é `instagram` ou `facebook`.
 */
export function trackInAppCardNotice(
  action: "view" | "open_browser" | "choose_pix" | "copy_link",
  app: string,
): void {
  // "app" é reservado no GA (não vira dimensão): o navegador vai em inapp_browser.
  send("inapp_card_notice", { action, inapp_browser: app });
}

/**
 * Lote 159, medir a saída: o toque em ABRIR NO NAVEGADOR. `step` diz de onde
 * (`passo1`, só o carrinho; `passo3`, com os dados) e `link` o que foi junto
 * (`codigo`, o rascunho gravado; `carrinho`, só o carrinho). Nada pessoal.
 */
export function trackInAppExitClick(
  app: string,
  step: "passo1" | "passo3",
  link: "codigo" | "carrinho",
): void {
  send("inapp_exit_click", { inapp_browser: app, step, link });
}

/**
 * Lote 159: a chegada no navegador de fora. `result` é `rascunho` (os dados
 * vieram e a tela abriu no Pagamento) ou `passo1` (só o carrinho); `link` diz se o
 * link trazia código. O código nunca entra no evento.
 */
export function trackInAppExitArrive(
  app: string,
  result: "rascunho" | "passo1",
  link: "codigo" | "carrinho",
): void {
  send("inapp_exit_arrive", { inapp_browser: app, result, link });
}

/**
 * Lote 293 (G873): o checkout recarregado voltou de onde a pessoa parou. Condição (b) do CEO:
 * leva só o número do passo que abriu (1 a 3). Nada de dado, frete, total ou o que foi guardado.
 */
export function trackCheckoutResume(step: 1 | 2 | 3): void {
  send("checkout_resume", { step });
}

/**
 * G1267: o tipo de página que vai junto das medidas de velocidade. Só o caminho, sem query.
 * Lista fechada, escrita em review/lotes/ENG-g1267-web-vitals-vitrine.md.
 */
export function pageType(path: string): string {
  const p = (path.split(/[?#]/)[0] || "/").replace(/\/+$/, "") || "/";
  const [first = "", second, third] = p.split("/").slice(1);
  if (p === "/") return "home";
  switch (first) {
    case "carta":
      return second ? "carta" : "outra";
    case "selado":
      if (!second || third) return "lista_selados";
      return Object.hasOwn(GAME_NAMES, second) ? "lista_selados" : "selado";
    case "singles":
    case "graduadas":
      return third === "colecao" ? "colecao" : "lista_cartas";
    case "acessorio":
      return second ? "acessorio" : "outra";
    case "acessorios":
      return "lista_acessorios";
    case "buscar":
      return "busca";
    case "carrinho":
      return "carrinho";
    case "checkout":
      return "checkout";
    case "pedido":
      return "pedido";
    case "conta":
      return "conta";
    case "guia":
      return "guia";
    case "pokemon-tcg":
    case "one-piece-card-game":
    case "riftbound":
    case "cartinhas-pokemon":
      return "hub";
    case "loja":
    case "sobre":
    case "frete":
    case "torneios":
    case "termos":
    case "privacidade":
    case "politica-de-devolucao":
      return "institucional";
    default:
      return "outra";
  }
}

/** O que o next/web-vitals entrega e o que se usa dele. */
export interface WebVitalMetric {
  name: string;
  value: number;
  delta: number;
  id: string;
  rating?: string;
}

const WEB_VITALS: Record<string, string> = { LCP: "web_vital_lcp", INP: "web_vital_inp", CLS: "web_vital_cls" };

/**
 * G1267: LCP, INP e CLS da visita, um evento GA4 por medida. Passa por send(), então com
 * ?nao-medir=1 (ou fora do domínio da loja) nada sai. Não vai ao Pixel da Meta.
 * - `value` é o delta (o que mudou desde o último envio da mesma medida), para a soma no GA
 *   não contar duas vezes: LCP e INP em ms, CLS x 1000. `metric_value` é o valor do momento.
 * - `content_type` leva o tipo de página (pageType), como no card_button_view.
 * - FCP, TTFB e FID ficam de fora.
 */
export function trackWebVital(metric: WebVitalMetric, path: string): void {
  const name = WEB_VITALS[metric.name];
  if (!name) {
    return;
  }
  const cls = metric.name === "CLS";
  send(name, {
    value: Math.round(cls ? metric.delta * 1000 : metric.delta),
    metric_value: cls ? Math.round(metric.value * 10000) / 10000 : Math.round(metric.value),
    metric_rating: metric.rating,
    metric_id: metric.id,
    content_type: pageType(path),
  });
}
