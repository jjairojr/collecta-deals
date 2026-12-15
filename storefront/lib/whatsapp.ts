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
  window.open(whatsappURL(`Olá! Quero falar do pedido #${orderNumber}.`), "_blank", "noopener,noreferrer");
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
 * O WhatsApp da própria pessoa, com o link do pedido escrito: sem telefone no endereço, é ela
 * quem escolhe a conversa e envia. É um botão, nunca um link: o GA4 registra o endereço de
 * todo link externo tocado, e o do pedido iria junto.
 */
export function openSaveOrderWhatsApp(orderNumber: number, link: string): void {
  const text = encodeURIComponent(`Meu pedido #${orderNumber} na Collecta: ${link}`);
  window.open(`https://wa.me/?text=${text}`, "_blank", "noopener,noreferrer");
}
