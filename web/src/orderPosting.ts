import type { Order, OrderPatch } from "./api";
import { isUnauthorized, reasonOf } from "./errors";
import { hasTime, shipsFromLabel } from "./format";
import { isPickup, serviceLabel, storeDayOf } from "./orderAddress";
import { boxOf, boxUnits } from "./orderReturn";
import { halfway, names, togetherTitle } from "./orderShipping";

// O que a loja precisa saber para postar o pedido certo e na ordem (lote 232).

const DAY_MS = 86_400_000;

const paidTime = (o: Pick<Order, "paidAt">) => (hasTime(o.paidAt) ? Date.parse(o.paidAt) || 0 : 0);

/** Quem pagou primeiro vem primeiro. Sem a hora do pagamento, o pedido vai para o topo. */
export function oldestPaidFirst<T extends Pick<Order, "paidAt" | "number">>(orders: T[]): T[] {
  return [...orders].sort((a, b) => paidTime(a) - paidTime(b) || a.number - b.number);
}

// Os mesmos feriados da vitrine (storefront/lib/christmas.ts).
const holidays = ["12-25", "01-01"];

/** Quantos dias úteis vão do dia `from` até o dia `to`, sem contar o primeiro. */
function businessDays(from: string, to: string): number {
  let days = 0;
  for (let at = Date.parse(from) + DAY_MS; at <= Date.parse(to); at += DAY_MS) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0 && !holidays.includes(day.toISOString().slice(5, 10))) {
      days++;
    }
  }
  return days;
}

/** A última data de pré-venda, depois de hoje, do que ainda está no pedido. Vazio: já pode sair. */
export function preorderAhead(o: Pick<Order, "lines">, now: Date): string {
  const today = storeDayOf(now);
  return o.lines.reduce(
    (last, l) => (l.shipsFrom && l.shipsFrom > today && l.shipsFrom > last && boxOf(l).count > 0 ? l.shipsFrom : last),
    "",
  );
}

/**
 * Há quantos dias o pedido foi pago e ainda não saiu, pelo calendário de Brasília. `late`: passou
 * do dia útil que a loja promete para postar. Retirada não tem: ela já mostra a própria espera.
 */
export function paidWait(
  o: Pick<Order, "status" | "paidAt" | "shipping" | "lines">,
  now: Date,
): { text: string; late: boolean } | null {
  if (o.status !== "paid" || isPickup(o) || paidTime(o) === 0) {
    return null;
  }
  const paid = storeDayOf(new Date(o.paidAt));
  const today = storeDayOf(now);
  const days = Math.max(0, (Date.parse(today) - Date.parse(paid)) / DAY_MS);
  return {
    text: days === 0 ? "Pago hoje" : `Pago há ${days} ${days === 1 ? "dia" : "dias"}`,
    late: businessDays(paid, today) > 1 && preorderAhead(o, now) === "",
  };
}

const posted = (o: Pick<Order, "shipping">) => !isPickup(o) && !o.shipping.joinOrder;

/** Como o pedido sai da loja. O que vai na caixa de outro diz qual é ela. */
const sentBy = (o: Pick<Order, "shipping">) =>
  o.shipping.joinOrder ? `Junto com o #${o.shipping.joinOrder}` : serviceLabel(o);

/**
 * O que vai na caixa, para separar sem abrir o pedido: só o que ainda falta enviar. `phone` é a
 * linha do celular, onde a coluna Frete fica fora da tela.
 */
export function packing(o: Pick<Order, "shipping" | "lines">) {
  const units = `${boxUnits(o)} un.`;
  return {
    units,
    names: o.lines.filter((l) => boxOf(l).count > 0).map((l) => l.name).join(", "),
    service: sentBy(o),
    company: posted(o) ? o.shipping.company : "",
    phone: posted(o) ? `${serviceLabel(o)} · ${units}` : units,
  };
}

export type Leaving = "shipped" | "delivered";

/** Uma pergunta que pode parar o envio. O botão de destaque, `stay`, não grava nada. */
export interface StopQuestion {
  title: string;
  reasons: string[];
  stay: string;
  go: string;
}

/** O pedido ainda está na loja e vai ser marcado como enviado, entregue ou retirado. */
export function leaves(o: Pick<Order, "status">, status: Order["status"] | undefined): status is Leaving {
  return (o.status === "paid" || o.status === "oversold") && (status === "shipped" || status === "delivered");
}

/** "enviado", "entregue" ou, em retirada, "retirado". */
export function markedAs(o: Pick<Order, "shipping">, status: Leaving): "enviado" | "entregue" | "retirado" {
  return status === "shipped" ? "enviado" : isPickup(o) ? "retirado" : "entregue";
}

/** Marcar assim tira o pedido da mão da loja: saiu da lista de envio, ou o cliente já retirou. */
export function marksOut(o: Pick<Order, "status" | "shipping">, status: Order["status"] | undefined): boolean {
  return (isPickup(o) && o.status === "shipped" && status === "delivered") || leaves(o, status);
}

/**
 * Marca a caixa inteira. Quem vai junto é gravado antes: se algum falhar, este pedido ainda está na
 * tela para dizer qual foi, e tentar de novo só repete o que faltou. `onRider` recebe cada um que entrou.
 */
export async function markTogether(
  order: Order,
  sent: OrderPatch,
  status: Leaving,
  together: Order[],
  save: (id: string, sent: OrderPatch) => Promise<Order>,
  onRider: (updated: Order) => void,
): Promise<Order> {
  const left = [...together, order];
  const done: number[] = [];
  for (;;) {
    const next = left[0];
    try {
      const updated = await save(next.id, next.id === order.id ? sent : { status });
      if (next.id === order.id) {
        return updated;
      }
      onRider(updated);
    } catch (err: unknown) {
      if (isUnauthorized(err)) {
        throw err;
      }
      throw halfway(status, done, left.map((o) => o.number), reasonOf(err));
    }
    done.push(next.number);
    left.shift();
  }
}

/**
 * O aviso de qual pedido acabou de ser marcado, com quem foi na mesma caixa. Lê o pedido como está
 * agora: código corrigido aparece corrigido, e pedido que voltou para a loja sai do aviso.
 */
export function markedNote(ids: string[], orders: Order[]): { order: Order; text: string; code: string } | null {
  const marked = ids
    .flatMap((id) => orders.find((o) => o.id === id) ?? [])
    .filter((o) => o.status === "shipped" || o.status === "delivered");
  const [order] = marked;
  if (!order) {
    return null;
  }
  const word = markedAs(order, order.status === "shipped" ? "shipped" : "delivered");
  const text = `${names(marked.map((o) => o.number))} ${word}${marked.length > 1 ? "s" : ""}, ${order.buyer.name}.`;
  if (isPickup(order)) {
    return { order, text, code: "" };
  }
  const code = order.trackingCode ?? "";
  return { order, text: `${text} ${sentBy(order)} · ${code ? "" : "sem rastreio"}`, code };
}

/** Marcar antes da data da pré-venda pergunta se o produto chegou (G729). */
export function preorderQuestion(
  o: Pick<Order, "number" | "lines" | "shipping">,
  status: Leaving,
  now: Date,
): StopQuestion | null {
  const date = preorderAhead(o, now);
  return date === ""
    ? null
    : {
        title: `O #${o.number} tem pré-venda de ${shipsFromLabel(date)}. O produto já chegou?`,
        reasons: [],
        stay: "Ainda não",
        go: `Já chegou, marcar ${markedAs(o, status)}`,
      };
}

export interface TogetherQuestion<T> {
  title: string;
  riders: T[];
  // Com pré-venda de data futura no pacote, o destaque é deixar esse pedido em espera.
  waiting: boolean;
  all: string;
  only: string;
  // Quem vai junto quando a pessoa escolhe `only`.
  onlyRiders: T[];
}

/** Quem vai no mesmo pacote. `left`: a caixa já saiu. */
export function togetherQuestion<T extends Pick<Order, "number" | "status" | "lines">>(
  base: Pick<Order, "number">,
  riders: T[],
  status: Leaving,
  left: boolean,
  now: Date,
): TogetherQuestion<T> {
  const numbers = riders.map((r) => r.number);
  const all = riders.length === 1 ? "Marcar os dois" : `Marcar os ${riders.length + 1}`;
  const waits = riders.filter((r) => r.status === "paid" && preorderAhead(r, now) !== "");
  if (waits.length === 0) {
    const only = `Só o #${base.number}`;
    return { title: togetherTitle(numbers, left), riders, waiting: false, all, only, onlyRiders: [] };
  }
  const one = waits.length === 1;
  // As datas seguem a ordem dos pedidos; a mesma data aparece uma vez só.
  const each = waits.map((r) => shipsFromLabel(preorderAhead(r, now)));
  const dates = new Set(each).size === 1 ? each.slice(0, 1) : each;
  const ask =
    status === "shipped"
      ? one ? "Ele já está no pacote?" : "Eles já estão no pacote?"
      : one ? "Ele já foi entregue junto?" : "Eles já foram entregues junto?";
  const onlyRiders = riders.filter((r) => !waits.includes(r));
  return {
    title: `O ${listed(waits.map((r) => `#${r.number}`), "o ")} ${one ? "tem" : "têm"} pré-venda de ${listed(dates)}. ${ask}`,
    riders,
    waiting: true,
    all,
    only: onlyRiders.length === 0 ? `Só o #${base.number}` : `Só ${names([base.number, ...onlyRiders.map((r) => r.number)])}`,
    onlyRiders,
  };
}

function listed(all: string[], article = ""): string {
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(`, ${article}`)} e ${article}${all[all.length - 1]}`;
}

/** "pré-venda 15/01", na lista de quem vai junto. */
export function waitNote(o: Pick<Order, "lines">, now: Date): string {
  const date = preorderAhead(o, now);
  return date === "" ? "" : `, pré-venda ${shipsFromLabel(date)}`;
}
