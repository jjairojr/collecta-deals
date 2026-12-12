import type { OrderStatus } from "@/lib/checkout";

export interface SitePix {
  paymentId: number;
  code?: string;
  qrBase64?: string;
  secondsLeft?: number;
}

export interface PixToPay {
  code: string;
  qrBase64: string;
}

export type PixStage = { kind: "none" } | { kind: "over" } | ({ kind: "pay" } & PixToPay);

export const PIX_ASK_EVERY = 10;

export function pixStage(order: { status: OrderStatus; pix?: SitePix; replacedBy?: number }): PixStage {
  if (!order.pix) {
    return { kind: "none" };
  }
  // Cancelado porque um pedido anterior do mesmo comprador foi pago (lote 117): a página
  // diz para não pagar este nem o Pix dele, e não chama a fazer outro pedido (G398).
  if (order.status === "cancelled" && order.replacedBy) {
    return { kind: "none" };
  }
  switch (order.status) {
    case "pending":
      return order.pix.code && order.pix.qrBase64
        ? { kind: "pay", code: order.pix.code, qrBase64: order.pix.qrBase64 }
        : { kind: "over" };
    case "expired":
    case "cancelled":
      return { kind: "over" };
  }
  return { kind: "none" };
}

export function paymentToAsk(
  poll: number,
  asked: boolean,
  fromURL: string | undefined,
  pix: number | undefined,
): string | undefined {
  if (poll === 0) {
    return fromURL;
  }
  return pix !== undefined && (asked || poll % PIX_ASK_EVERY === 0) ? String(pix) : undefined;
}

export function timeLeft(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const clock = `${two(minutes)}:${two(total % 60)}`;
  return hours > 0 ? `${hours}:${clock}` : clock;
}

export async function copyCode(code: string, field: HTMLTextAreaElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(code);
    return true;
  } catch {
    if (!field) {
      return false;
    }
    field.focus();
    field.select();
    field.setSelectionRange(0, code.length);
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    }
  }
}

const SP = "America/Sao_Paulo";
const HOUR = new Intl.DateTimeFormat("pt-BR", { timeZone: SP, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DAY = new Intl.DateTimeFormat("pt-BR", { timeZone: SP, day: "2-digit", month: "2-digit" });

/**
 * Até quando o Pix vale, na hora de Brasília, como o prazo do pedido no servidor (o Pix
 * vence junto com ele). No mesmo dia só a hora; em outro, o dia antes. Sem prazo, nulo.
 */
export function pixValidUntil(expiresAt: string | undefined, now = Date.now()): string | null {
  const at = expiresAt ? Date.parse(expiresAt) : NaN;
  if (!Number.isFinite(at)) {
    return null;
  }
  const end = new Date(at);
  const day = DAY.format(end);
  const when = day === DAY.format(new Date(now)) ? HOUR.format(end) : `${day}, ${HOUR.format(end)}`;
  return `Vale até ${when}. Depois, os itens voltam para a loja.`;
}
