"use client";

import type { Accessory, CartLine, ProductKind, Sealed, Single } from "@/lib/types";
import { firstBeginCheckout } from "@/lib/checkout-once";
import { gaSend } from "@/lib/ga";
import { measuring } from "@/lib/measure";
import { pixelTrack, type PixelParams } from "@/lib/meta-pixel";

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

function pixelParams(params: GAParams): PixelParams {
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
    out.content_ids = items.map((i) => i.item_id);
    out.contents = items.map((i) => ({ id: i.item_id, quantity: i.quantity }));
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
    shipping_tier: tier,
    items: lines.map(cartLineItem),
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

// What the checkout steps are called in the reports, in order.
const CHECKOUT_STEPS = ["entrega", "dados", "pagamento", "revisao"] as const;

/** A checkout step came on screen (1 to 4). GA only. */
export function trackCheckoutStep(step: number): void {
  send("checkout_step", { step_number: step, step_name: CHECKOUT_STEPS[step - 1] ?? "outra" });
}

// The only values checkout_error may carry: the name of a field, or the code of
// what went wrong. Never what the customer typed, never the server's message.
const CHECKOUT_ERRORS = new Set([
  "name", "email", "phone", "cpf", "cep", "street", "number", "district", "city", "state",
  "frete", "pedido_junto", "price_changed", "out_of_stock", "join_not_found",
  "shipping_changed", "coupon_invalid", "login_required", "sem_conexao",
]);

/** What stopped the customer, one event per field or code. GA only. */
export function trackCheckoutError(step: number, codes: string[]): void {
  for (const code of codes) {
    send("checkout_error", {
      step_number: step,
      step_name: CHECKOUT_STEPS[step - 1] ?? "outra",
      error_code: CHECKOUT_ERRORS.has(code) ? code : "outro",
    });
  }
}

/** The shipping options shown for the CEP (the CEP itself is never sent). GA only. */
export function trackShippingOptions(result: "ok" | "nenhuma" | "erro", pricesBRL: number[]): void {
  send("shipping_options", {
    result,
    options: pricesBRL.length,
    cheapest: pricesBRL.length > 0 ? Math.min(...pricesBRL) : undefined,
    free: pricesBRL.includes(0),
    currency: CURRENCY,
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
): void {
  // Same id as the server's Purchase (Conversions API): "pedido-<order id>".
  send("purchase", {
    transaction_id: orderId,
    currency: CURRENCY,
    value: totalBRL,
    shipping: shippingBRL,
    items: lines.map((l) => ({
      item_id: l.name,
      item_name: l.name,
      item_category2: l.kind,
      item_variant: l.meta,
      price: l.unitBRL,
      quantity: l.qty,
    })),
  }, `pedido-${orderId}`);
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

export function trackViewOrderArt(name: string): void {
  send("view_order_art", { item_name: name });
}
