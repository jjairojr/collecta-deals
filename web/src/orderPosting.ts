import type { Order } from "./api";
import { shipsFromLabel } from "./format";
import { isPickup } from "./orderAddress";
import { boxOf } from "./orderReturn";
import { names, togetherTitle } from "./orderShipping";
import { storeDate } from "./postDeadline";

// G729 (lote 232): marcar antes da data da pré-venda pergunta se o produto já chegou.
// Só pergunta: o que grava continua o mesmo de antes.

/** A última data de pré-venda, depois de hoje em Brasília, do que ainda está no pedido. Vazio: já pode sair. */
export function preorderAhead(o: Pick<Order, "lines">, now: Date): string {
  const today = storeDate(now.toISOString());
  return o.lines.reduce(
    (last, l) => (l.shipsFrom && l.shipsFrom > today && l.shipsFrom > last && boxOf(l).count > 0 ? l.shipsFrom : last),
    "",
  );
}

export type Leaving = "shipped" | "delivered";

/** Uma pergunta que pode parar o envio. O botão de destaque, `stay`, não grava nada. */
export interface StopQuestion {
  title: string;
  /** Por que perguntar, uma frase por linha. */
  reasons?: string[];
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

/** Marcar antes da data da pré-venda pergunta se o produto chegou. */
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
        stay: "Ainda não",
        go: `Já chegou, marcar ${markedAs(o, status)}`,
      };
}

export interface TogetherQuestion<T> {
  title: string;
  riders: T[];
  /** Com pré-venda de data futura no pacote, o destaque é deixar esse pedido na loja. */
  waiting: boolean;
  all: string;
  only: string;
  /** Quem vai junto quando a pessoa escolhe `only`. */
  onlyRiders: T[];
}

function listed(all: string[], article = ""): string {
  return all.length < 2 ? all.join("") : `${all.slice(0, -1).join(`, ${article}`)} e ${article}${all[all.length - 1]}`;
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
    return { title: togetherTitle(numbers, left), riders, waiting: false, all, only: `Só o #${base.number}`, onlyRiders: [] };
  }
  const one = waits.length === 1;
  // As datas seguem a ordem dos pedidos; a mesma data aparece uma vez só.
  const each = waits.map((r) => shipsFromLabel(preorderAhead(r, now)));
  const dates = new Set(each).size === 1 ? each.slice(0, 1) : each;
  const ask =
    status === "shipped"
      ? one
        ? "Ele já está no pacote?"
        : "Eles já estão no pacote?"
      : one
        ? "Ele já foi entregue junto?"
        : "Eles já foram entregues junto?";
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

/** ", pré-venda 15/01", na lista de quem vai junto. */
export function waitNote(o: Pick<Order, "lines">, now: Date): string {
  const date = preorderAhead(o, now);
  return date === "" ? "" : `, pré-venda ${shipsFromLabel(date)}`;
}
