import type { Order } from "./api";
import { dayLabel, type PostDeadline } from "./postDeadline";

// G955 (rodada 22/12, P8 e P10): o bloco "Postar" do pedido aberto e o aviso depois de
// marcar enviado. Só tela: o "Desfazer" usa a mesma troca de status que o seletor de
// Status já oferece (Enviado → Pago), sem regra nova.

const PICKUP_SERVICE = -1;
const JOIN_SERVICE = -2;
const VAULT_SERVICE = -3;

/**
 * O título do bloco Postar, logo abaixo dos itens:
 * - pago, com prazo: "Postar por SEDEX até ter, 29/12", ou "Postar por SEDEX hoje";
 * - pago, sem prazo: "Postar por SEDEX";
 * - enviado ou entregue: "Enviado por SEDEX";
 * - retirada: "Retirada na loja", e "Retirado" depois;
 * - pedido que vai junto: "Vai junto com outro pedido".
 * Nada para o cofre: ele não sai pelo correio.
 */
export function postTitle(o: Pick<Order, "status" | "shipping">, deadline: PostDeadline | null): string | null {
  const done = o.status === "shipped" || o.status === "delivered";
  switch (o.shipping.serviceID) {
    case PICKUP_SERVICE:
      return o.status === "delivered" ? "Retirado" : "Retirada na loja";
    case JOIN_SERVICE:
      return done ? "Foi junto com outro pedido" : "Vai junto com outro pedido";
    case VAULT_SERVICE:
      return null;
  }
  const service = (o.shipping.serviceName ?? "").trim();
  const by = service ? ` por ${service}` : "";
  if (done) {
    return `Enviado${by}`;
  }
  if (!deadline) {
    return `Postar${by}`;
  }
  return deadline.line === "Postar hoje" ? `Postar${by} hoje` : `Postar${by} até ${dayLabel(deadline.by)}`;
}

/**
 * O próximo da fila depois de marcar enviado: o primeiro pedido pago que vem depois na
 * lista que estava na tela, sem contar os que acabaram de sair. Nenhum: null.
 */
export function nextInQueue(
  visible: Pick<Order, "id" | "status">[],
  fromID: string,
  marked: string[],
): string | null {
  const at = visible.findIndex((o) => o.id === fromID);
  if (at < 0) {
    return null;
  }
  const next = visible.slice(at + 1).find((o) => o.status === "paid" && !marked.includes(o.id));
  return next ? next.id : null;
}

/** Por quanto tempo o aviso fica na tela, com o "Desfazer". */
export const SHIPPED_TOAST_MS = 6_000;

/** "#6 enviado · AB123456789BR", ou "#6 e #7 enviados · …" quando foram juntos. */
export function shippedText(numbers: number[], code: string): string {
  const list =
    numbers.length <= 1
      ? `#${numbers[0]}`
      : `${numbers.slice(0, -1).map((n) => `#${n}`).join(", ")} e #${numbers[numbers.length - 1]}`;
  const word = numbers.length > 1 ? "enviados" : "enviado";
  return code ? `${list} ${word} · ${code}` : `${list} ${word}`;
}

/** O que o "Desfazer" grava em cada pedido marcado: volta a Pago, como no seletor de Status. */
export const UNDO_SHIPPED = { status: "paid" } as const;

/**
 * Só vira aviso o "Marcar enviado" que tirou o pedido de "A enviar": estava pago, foi
 * gravado como enviado e não ficou texto por salvar.
 */
export function shippedNow(
  before: Pick<Order, "status">,
  sent: { status?: string },
  after: Pick<Order, "status">,
  unsaved: boolean,
): boolean {
  return before.status === "paid" && sent.status === "shipped" && after.status === "shipped" && !unsaved;
}
