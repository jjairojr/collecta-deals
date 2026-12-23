import type { Order, OrderPatch } from "./api";
import { hasTime } from "./format";
import { recipientOf } from "./orderAddress";
import { cleanTracking } from "./orderShipping";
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
 * - pedido que vai junto: "Vai junto com o pedido #213" (G727), ou "com outro pedido"
 *   quando o número não veio.
 * Nada para o cofre: ele não sai pelo correio.
 */
export function postTitle(o: Pick<Order, "status" | "shipping">, deadline: PostDeadline | null): string | null {
  const done = o.status === "shipped" || o.status === "delivered";
  switch (o.shipping.serviceID) {
    case PICKUP_SERVICE:
      return o.status === "delivered" ? "Retirado" : "Retirada na loja";
    case JOIN_SERVICE: {
      const host = o.shipping.joinOrder ? `o pedido #${o.shipping.joinOrder}` : "outro pedido";
      return `${done ? "Foi" : "Vai"} junto com ${host}`;
    }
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

// G727: número e nome ficam colados no campo e no botão, para não postar o pedido errado
// depois de rolar a tela. O nome é o de quem recebe, como no endereço. Sem nome nenhum, só
// o número, sem a vírgula sobrando.
export function trackingLabel(o: Order): string {
  const name = recipientOf(o) || o.buyer.name.trim();
  return name ? `Rastreio do #${o.number}, ${name}` : `Rastreio do #${o.number}`;
}

export function postButton(o: Pick<Order, "status" | "number">): string {
  return o.status === "shipped" || o.status === "delivered" ? "Atualizar rastreio" : `Marcar #${o.number} enviado`;
}

/**
 * O que o bloco Postar grava, pelo botão ou pelo Enter no campo: só o rastreio depois de
 * enviado, e "enviado" junto no pedido pago. Em outro status, nada (null).
 */
export function postSent(o: Pick<Order, "status">, typed: string): OrderPatch | null {
  const trackingCode = cleanTracking(typed);
  if (o.status === "shipped" || o.status === "delivered") {
    return { trackingCode };
  }
  return o.status === "paid" ? { status: "shipped", trackingCode } : null;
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

/**
 * O aviso diz qual pedido acabou de sair da loja (lote 90, item 5): o aberto primeiro, depois
 * quem foi junto, com o nome do cliente e como saiu.
 * - "#6 enviado, Ana Souza. SEDEX · AB123456789BR", ou "#6 e #7 enviados, …" quando foram juntos;
 * - "SEDEX · sem rastreio" sem o código, "Ana. Sem rastreio" sem o serviço também, e
 *   "Junto com o #213." no que vai na caixa de outro;
 * - "#5 entregue, Ana Souza. PAC · …", e "#2 retirado, Ana Souza." na retirada, que não tem frete;
 * - "Jadlog .Package · …" no serviço que começa com ponto, e "Cofre." no pedido do cofre.
 */
export function markedText(
  marked: Pick<Order, "number" | "buyer" | "shipping" | "trackingCode">[],
  status: "shipped" | "delivered",
): string {
  const [main] = marked;
  const numbers = marked.map((o) => o.number);
  const list =
    numbers.length <= 1
      ? `#${numbers[0]}`
      : `${numbers.slice(0, -1).map((n) => `#${n}`).join(", ")} e #${numbers[numbers.length - 1]}`;
  const pickup = main.shipping.serviceID === PICKUP_SERVICE;
  const word = status === "shipped" ? "enviado" : pickup ? "retirado" : "entregue";
  // "Ana S." não vira "Ana S..": o ponto do fim já está no head.
  const name = (main.buyer?.name?.trim() ?? "").replace(/\.+$/, "").trimEnd();
  const head = `${list} ${word}${numbers.length > 1 ? "s" : ""}${name ? `, ${name}` : ""}.`;
  if (pickup) {
    return head;
  }
  if (main.shipping.serviceID === JOIN_SERVICE) {
    return `${head} Junto com ${main.shipping.joinOrder ? `o #${main.shipping.joinOrder}` : "outro pedido"}.`;
  }
  // O cofre não tem frete nem rastreio. Só chega aqui o pedido do cofre posto em Pago à mão.
  if (main.shipping.serviceID === VAULT_SERVICE) {
    return `${head} Cofre.`;
  }
  // O Jadlog chama o serviço de ".Package": sem a empresa, sairia "Ana Souza. .Package".
  // Sem a empresa no pedido, o serviço sai sem o ponto da frente: "Package".
  const service = main.shipping.serviceName.trim();
  const company = (main.shipping.company ?? "").trim();
  const how = !service.startsWith(".") ? service : company ? `${company} ${service}` : service.replace(/^\.+/, "").trim();
  const code = (main.trackingCode ?? "").trim();
  // Sem o nome do serviço, o "sem rastreio" abre a frase: "#6 enviado, Ana. Sem rastreio".
  return how ? `${head} ${how} · ${code || "sem rastreio"}` : `${head} ${code || "Sem rastreio"}`;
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

/**
 * Qual aviso a gravação abre (lote 90, item 5): "shipped" no Marcar enviado de antes, com o
 * Desfazer, e "delivered" quando o pedido sai da loja como entregue ou retirado, sem Desfazer.
 * Sai da loja o pago e a retirada que estava enviada; o enviado pelo correio que vira entregue
 * já tinha saído. Nada: null.
 */
export function markedNow(
  before: Pick<Order, "status" | "shipping">,
  sent: { status?: string },
  after: Pick<Order, "status">,
  unsaved: boolean,
): "shipped" | "delivered" | null {
  if (shippedNow(before, sent, after, unsaved)) {
    return "shipped";
  }
  const inStore = before.status === "paid" || (before.status === "shipped" && before.shipping.serviceID === PICKUP_SERVICE);
  return inStore && sent.status === "delivered" && after.status === "delivered" && !unsaved ? "delivered" : null;
}

// Aviso do rastreio ao cliente (G955, pedido do Lead em 22/12). O painel só lê o que o
// servidor já manda (trackingNotified e trackingNotifiedAt) e informa quem está postando.
// Nada aqui manda mensagem nem muda a regra do pós-venda (internal/api/postsale.go).

type Notified = Pick<Order, "trackingCode" | "trackingNotified" | "trackingNotifiedAt">;

/** Mesmo código para o cliente, como sameTracking do servidor: espaço e maiúscula não contam. */
export function sameTracking(a: string, b: string): boolean {
  return a.replace(/\s+/g, "").toUpperCase() === b.replace(/\s+/g, "").toUpperCase();
}

/**
 * O código que o cliente já tem ou está para receber:
 * - o já avisado (trackingNotified);
 * - sem ele, mas com o aviso pego pelo pós-venda: o código do pedido, que está saindo.
 * Nenhum: "".
 */
export function codeOnWay(o: Notified): string {
  const sent = (o.trackingNotified ?? "").trim();
  if (sent) {
    return sent;
  }
  return hasTime(o.trackingNotifiedAt ?? "") ? (o.trackingCode ?? "").trim() : "";
}

/** A linha do bloco Postar quando o cliente já recebeu o rastreio. */
export function notifiedLine(o: Notified): string | null {
  const sent = (o.trackingNotified ?? "").trim();
  return sent ? `O cliente já recebeu o rastreio ${sent}.` : null;
}

/**
 * O alerta antes de gravar outro código: o cliente já tem (ou está recebendo) um código,
 * e o digitado é outro. O pós-venda manda outra mensagem com ele (caso b).
 */
export function newCodeWarning(o: Notified, typed: string): string | null {
  const known = codeOnWay(o);
  const code = typed.trim();
  if (!known || !code || sameTracking(known, code)) {
    return null;
  }
  return "Com um código novo, o cliente recebe outra mensagem.";
}

/**
 * O aviso depois do Desfazer, lido do pedido que o servidor devolveu já em Pago (caso c).
 * Nenhum aviso saiu nem foi pego: null, e o aviso some como antes.
 */
export function undoneText(o: Notified): string | null {
  const sent = (o.trackingNotified ?? "").trim();
  if (sent) {
    return `Voltou para Pago. O cliente já recebeu o rastreio ${sent}.`;
  }
  const going = codeOnWay(o);
  if (going) {
    return `Voltou para Pago. O rastreio ${going} já está indo para o cliente.`;
  }
  return null;
}
