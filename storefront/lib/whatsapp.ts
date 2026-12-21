import { brl } from "@/lib/format";
import { absoluteURL } from "@/lib/site";
import { storeWhatsAppDigits } from "@/lib/store";
import type { CartLine } from "@/lib/types";

export interface OrderCoupon {
  code: string;
  valueCents: number;
}

export function buildOrder(lines: CartLine[], total: number, coupons: OrderCoupon[] = [], pickup = false): string {
  const out: string[] = ["Olá! Quero fechar este pedido na Collecta:", ""];
  for (const l of lines) {
    out.push(`• ${l.name} (${l.meta}) — ${l.qty}x ${brl(l.price)}`);
  }
  out.push("");
  const discount = coupons.reduce((sum, c) => sum + c.valueCents, 0);
  if (discount > 0) {
    out.push(`Subtotal: ${brl(total)}`);
    out.push(`Cupons: ${coupons.map((c) => `${c.code} (${brl(c.valueCents)})`).join(", ")}`);
    out.push(`Total: ${brl(Math.max(total - discount, 0))}`);
  } else {
    out.push(`Total: ${brl(total)}`);
  }
  out.push(pickup ? "Entrega: retirar na loja, em Goiânia" : "Frete: a combinar");
  return out.join("\n");
}

/** A pergunta de quem achou o produto esgotado. A loja não guarda pedido de aviso, então o
 * site não promete avisar. */
export function restockURL(name: string, path: string): string {
  return whatsappURL(`Olá! Vocês vão ter de novo ${name}? ${absoluteURL(path)}`);
}

/**
 * Fala com a loja sobre um pedido. É chamado por um botão, nunca por um link: o GA4
 * registra o endereço de todo link externo tocado, e o número iria junto.
 */
export function openOrderWhatsApp(orderNumber: number): void {
  openOrderMessage(orderNumber, "pedido");
}

/**
 * Lote 257 C (G813): o cliente diz que o pedido enviado ainda não chegou. Botão, nunca
 * link, pelo mesmo motivo de openOrderWhatsApp: o número não pode ir para o GA4.
 */
export function openLateOrderWhatsApp(orderNumber: number): void {
  window.open(whatsappURL(`Olá! O pedido #${orderNumber} ainda não chegou.`), "_blank", "noopener,noreferrer");
}

export function whatsappURL(text: string): string {
  return `https://wa.me/${storeWhatsAppDigits()}?text=${encodeURIComponent(text)}`;
}

/**
 * Avisa a loja que o cliente vai buscar o pedido. É chamado por um botão, nunca por um
 * link: o GA4 registra o endereço de todo link externo tocado, e o número iria junto.
 */
export function openPickupWhatsApp(orderNumber: number): void {
  window.open(whatsappURL(`Oi! Paguei o pedido #${orderNumber} e quero retirar na loja.`), "_blank", "noopener,noreferrer");
}

/**
 * Lote 266 (G815, G710): o que o cliente escreve à loja em cada tela do pedido, sempre com
 * o número. Não é mensagem da loja ao cliente: só abre o WhatsApp com a frase pronta.
 */
export type OrderMessageKind = "pedido" | "paguei" | "banco" | "analise";

export function orderMessage(orderNumber: number, kind: OrderMessageKind): string {
  switch (kind) {
    case "paguei":
      return `Olá! Paguei o pedido #${orderNumber} e a página não atualizou.`;
    case "banco":
      return `Olá! O banco pediu para confirmar o pagamento do pedido #${orderNumber}.`;
    case "analise":
      return `Olá! O pagamento do pedido #${orderNumber} está em análise.`;
    case "pedido":
      return `Olá! Quero falar do pedido #${orderNumber}.`;
  }
}

/** Abre a conversa com a frase do pedido. Só por botão, pelo mesmo motivo do openOrderWhatsApp. */
export function openOrderMessage(orderNumber: number, kind: OrderMessageKind): void {
  window.open(whatsappURL(orderMessage(orderNumber, kind)), "_blank", "noopener,noreferrer");
}
