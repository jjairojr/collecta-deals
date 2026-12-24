import type { Order, OrderLine, OrderReturn, OrderStatus, ReturnChoice } from "./api";
import { dayOf } from "./format";
import { isPickup } from "./orderAddress";
import { partlyBack } from "./orderRefund";

// Devolver ao estoque só uma parte do pedido. As contas são em unidades soltas, como no
// estoque: um kit de 4 são 4. Quem decide o que pode voltar é o servidor.

type Line = Pick<OrderLine, "name" | "qty" | "unitBRL"> & Partial<OrderLine>;
type Lines = { lines: Line[] };

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const unitsText = (n: number) => plural(n, "unidade", "unidades");

const perItem = (l: Line) => Math.max(l.units ?? 1, 1);
const soldIn = (l: Line) => l.qty * perItem(l);
const returnedOf = (l: Line) => (l.returns ?? []).reduce((n, r) => n + r.units, 0);

// outOf é o que ainda conta como vendido na linha. Sem a conta do servidor, o que ela baixou.
export const outOf = (l: Line): number => l.unitsOut ?? (l.tradeIDs?.length ? soldIn(l) : 0);
export const unitsOut = (order: Lines): number => order.lines.reduce((n, l) => n + outOf(l), 0);

const live: OrderStatus[] = ["paid", "shipped", "delivered", "vault"];
// inStore: pago e ainda na loja, sem envio (no cofre também).
const inStore = (order: Pick<Order, "status">): boolean => order.status === "paid" || order.status === "vault";
export const isLive = (order: Pick<Order, "status">): boolean => live.includes(order.status);
const restGoes = (order: Pick<Order, "status" | "shipping">): string =>
  order.status === "vault" ? "fica no cofre" : isPickup(order) ? "fica para a retirada" : "segue para envio";

// removedUnits é o que saiu com o pedido valendo.
export function removedUnits(order: Lines): number {
  return order.lines.reduce((n, l) => n + (l.returns ?? []).reduce((m, r) => m + (r.live ? r.units : 0), 0), 0);
}

// boxOf é quanto da linha segue com o pedido, como a pessoa conta na mão: kit inteiro conta
// um, e só o kit quebrado conta em unidades soltas.
export function boxOf(l: Line): { count: number; text: string; broken: boolean } {
  const left = soldIn(l) - returnedOf(l);
  const broken = left % perItem(l) !== 0;
  const count = broken ? left : left / perItem(l);
  return { count, text: broken ? `${count} un.` : `${count}×`, broken };
}

export interface GoneRow {
  back: OrderReturn;
  text: string;
  totalBRL: number;
}

export interface LineRows {
  // Nulo: a linha inteira voltou, e só aparece o que saiu.
  box: { text: string; note: string | null; totalBRL: number } | null;
  // O preço de uma unidade, quando ele vale para as linhas de baixo.
  unitBRL: number | null;
  gone: GoneRow[];
}

// rowsOf separa a linha do pedido no que segue com ele e no que saiu, cada volta por si. A
// soma é sempre o valor da linha.
export function rowsOf(l: Line): LineRows {
  const total = Math.round(l.qty * l.unitBRL * 100);
  const share = (units: number) => Math.round((total * units) / soldIn(l));
  let sum = 0;
  const gone = (l.returns ?? []).map((back) => {
    const cents = share(back.units);
    sum += cents;
    return { back, text: perItem(l) > 1 ? `${back.units} un.` : `${back.units}×`, totalBRL: cents / 100 };
  });
  const box = boxOf(l);
  return {
    box:
      box.count > 0
        ? {
            text: box.text,
            note: box.broken ? `${box.count} de ${soldIn(l)} unidades ${l.qty > 1 ? "dos kits" : "do kit"}` : null,
            totalBRL: (total - sum) / 100,
          }
        : null,
    unitBRL: perItem(l) > 1 && gone.length > 0 ? null : l.unitBRL,
    gone,
  };
}

const sendVerb = (order: Pick<Order, "shipping">) => (isPickup(order) ? "entregar" : "enviar");

// goneText é a situação de uma volta, na linha cinza. Em pedido pago ela é ordem: não vai na caixa.
export function goneText(order: Pick<Order, "status" | "shipping">, r: { at: string; shipped?: boolean; live?: boolean }) {
  const day = dayOf(r.at);
  if (inStore(order) && r.live) {
    return { text: `Saiu do pedido em ${day}: não ${sendVerb(order)}`, alert: true };
  }
  return { text: r.live && !r.shipped ? `Saiu do pedido em ${day}, antes do envio` : `Voltou ao estoque em ${day}`, alert: false };
}

// canUndo: só com o pedido valendo. O que saiu antes do envio não foi na caixa, e depois
// dele não volta para o pedido.
export function canUndo(order: Pick<Order, "status">, r: { shipped?: boolean; live?: boolean }): boolean {
  return isLive(order) && Boolean(r.live) && (Boolean(r.shipped) || inStore(order));
}

// rowNote é o aviso na linha do pedido, na lista.
export function rowNote(order: Pick<Order, "status" | "shipping"> & Lines): { text: string; alert: boolean } | null {
  const removed = removedUnits(order);
  if (removed === 0 || !isLive(order)) {
    return null;
  }
  if (inStore(order)) {
    return { text: `${plural(removed, "unidade saiu", "unidades saíram")} do pedido: não ${sendVerb(order)}`, alert: true };
  }
  const all = order.lines.reduce((n, l) => n + soldIn(l), 0);
  return { text: `${removed} de ${unitsText(all)} ${removed === 1 ? "voltou" : "voltaram"}`, alert: false };
}

export const boxUnits = (order: Lines): number => order.lines.reduce((n, l) => n + boxOf(l).count, 0);

// itemsTitle conta o que falta separar; depois do envio, o pedido como foi comprado.
export function itemsTitle(order: Pick<Order, "status" | "shipping"> & Lines): string {
  const sending = inStore(order) && removedUnits(order) > 0;
  const n = sending ? boxUnits(order) : order.lines.reduce((sum, l) => sum + l.qty, 0);
  const products = sending ? order.lines.filter((l) => boxOf(l).count > 0).length : order.lines.length;
  const verb = isPickup(order) ? "Entregar" : "Enviar";
  return `${sending ? verb : "Itens"} · ${unitsText(n)}, ${plural(products, "produto", "produtos")}`;
}

export interface ReturnButton {
  label: string;
  help: string;
  // whole: devolve tudo com uma pergunta só, sem escolher item.
  whole: boolean;
}

// returnButton é o botão de devolver de cada situação. Uma unidade só, em pedido que vale, é o
// pedido inteiro: aí o caminho é mudar o status.
export function returnButton(order: Pick<Order, "status" | "shipping"> & Lines): ReturnButton | null {
  const out = unitsOut(order);
  if (order.status === "refunded" || order.status === "cancelled") {
    if (!order.lines.some((l) => l.tradeIDs?.length)) {
      return null;
    }
    const known = order.lines.every((l) => l.unitsOut !== undefined) && out > 0;
    const count = known
      ? `${unitsText(out)} deste pedido ainda ${out === 1 ? "conta como vendida" : "contam como vendidas"}.`
      : "Os itens deste pedido ainda contam como vendidos.";
    return { label: "Devolver ao estoque", help: `${count} Use quando o produto voltar para a loja.`, whole: !known || out < 2 };
  }
  if (!isLive(order) || out < 2 || order.lines.some((l) => l.unitsOut === undefined)) {
    return null;
  }
  return inStore(order)
    ? {
        label: "Tirar item do pedido",
        help: `O cliente desistiu de uma parte. O resto ${restGoes(order)}.`,
        whole: false,
      }
    : { label: "Devolver item ao estoque", help: "Voltou só uma parte? Escolha o item. O resto do pedido não muda.", whole: false };
}

const resale = "Aberto ou com defeito não volta por aqui.";

export interface ReturnWindow {
  title: string;
  intro: string;
  // O valor é só para consulta: a loja decide quanto devolver.
  values: string;
  trade: string | null;
  // Reembolsado ou cancelado começa com tudo marcado.
  startsFull: boolean;
}

export function returnWindow(order: Pick<Order, "status" | "number" | "totals" | "shipping">): ReturnWindow {
  const values = `Valor pago${order.totals.discountBRL ? ", já com o cupom e" : ""} sem o frete. Só para consulta.`;
  if (inStore(order)) {
    return {
      title: `Tirar item do pedido #${order.number}`,
      intro: `O item volta à venda agora, e o resto ${restGoes(order)}. ${resale}`,
      values,
      trade: null,
      startsFull: false,
    };
  }
  const title = `O que voltou do pedido #${order.number}?`;
  return isLive(order)
    ? {
        title,
        intro: `Marque só o que chegou e dá para vender de novo. ${resale}`,
        values,
        trade: "Trocou por um igual? Não devolva aqui: um entrou e outro saiu.",
        startsFull: false,
      }
    : { title, intro: `Deixe marcado só o que chegou e dá para vender de novo. ${resale}`, values, trade: null, startsFull: true };
}

export interface ReturnRow {
  // O que já saiu desta linha, ou por que ela não tem contador.
  note: string | null;
  // O máximo do contador. Zero: sem contador.
  max: number;
  paid: string | null;
  kit: string | null;
}

export function returnRow(order: Pick<Order, "status">, l: Line, money: (v: number) => string): ReturnRow {
  const max = outOf(l);
  const all = soldIn(l);
  const back = all - max;
  const left = inStore(order);
  const ofLine =
    perItem(l) > 1 ? (l.qty > 1 ? ` pelos ${l.qty} kits` : " pelo kit") : l.qty > 1 ? ` por ${l.qty}` : "";
  const neverSold = max === 0 && !l.returns?.length && !l.returnedTradeIDs?.length;
  return {
    max,
    note: neverSold
      ? "Sem baixa neste pedido. Acerte a quantidade no Estoque."
      : max === 0
        ? left
          ? "Já saiu"
          : "Já voltou"
        : back > 0
          ? `${back} de ${all} já ${left ? (back === 1 ? "saiu" : "saíram") : back === 1 ? "voltou" : "voltaram"}`
          : null,
    paid: l.paidBRL === undefined ? null : `Pago: ${money(l.paidBRL)}${ofLine}`,
    kit: perItem(l) > 1 && max > 0 ? `Kit de ${perItem(l)}: conte as unidades soltas` : null,
  };
}

// resaleNote avisa que o que volta é mais barato que o produto no site: lá vale o menor preço.
export function resaleNote(l: Line, units: number, money: (v: number) => string): string | null {
  let left = units;
  let lowest = l.siteBRL ?? 0;
  for (const part of l.resale ?? []) {
    if (left > 0 && part.askBRL > 0 && part.askBRL < lowest) {
      lowest = part.askBRL;
    }
    left -= part.units;
  }
  return l.siteBRL && lowest < l.siteBRL
    ? `Volta à venda por ${money(lowest)}. Este produto está hoje por ${money(l.siteBRL)}.`
    : null;
}

// wholeOrder é o caminho certo quando a pessoa marcou tudo num pedido que vale.
export function wholeOrder(order: Pick<Order, "status"> & Lines, chosen: number): string | null {
  if (!isLive(order) || chosen < unitsOut(order)) {
    return null;
  }
  return inStore(order)
    ? "Isso é o pedido inteiro. Mude o status para Reembolsado."
    : "Isso é o pedido inteiro. Mude o status para Reembolsado e depois toque em Devolver ao estoque.";
}

export function sendLabel(order: Pick<Order, "status"> & Lines, chosen: number): string {
  const verb = inStore(order) ? "Tirar" : "Devolver";
  if (chosen === 0) {
    return verb;
  }
  return !isLive(order) && chosen === unitsOut(order) ? `${verb} tudo` : `${verb} ${unitsText(chosen)}`;
}

// choicesOf é o que vai ao servidor. Nulo: tudo, como o botão de antes.
export function choicesOf(order: Pick<Order, "status"> & Lines, picked: number[]): ReturnChoice[] | null {
  const total = picked.reduce((n, u) => n + u, 0);
  if (!isLive(order) && total === unitsOut(order)) {
    return null;
  }
  return order.lines.flatMap((l, line) => (picked[line] > 0 ? [{ line, units: picked[line], out: outOf(l) }] : []));
}

export interface ReturnDone {
  text: string;
  remind: string | null;
}

// returnDone é o aviso verde, com o pedido como o servidor o devolveu.
export function returnDone(
  order: Pick<Order, "status" | "shipping"> & Lines,
  units: number,
  statusLabel: string,
): ReturnDone {
  const left = boxUnits(order);
  if (inStore(order)) {
    return {
      text: `${units === 1 ? "1 unidade saiu do pedido e voltou" : `${units} unidades saíram do pedido e voltaram`} ao estoque. Falta ${sendVerb(order)} ${unitsText(left)}.`,
      remind: "Avise o cliente: a página dele continua com o pedido inteiro.",
    };
  }
  const back = `${plural(units, "unidade voltou", "unidades voltaram")} ao estoque.`;
  if (isLive(order)) {
    return { text: `${back} O pedido continua ${statusLabel}.`, remind: null };
  }
  const out = unitsOut(order);
  return {
    text: out === 0 ? "Tudo voltou ao estoque." : `${back} ${unitsText(out)} ainda ${out === 1 ? "conta como vendida" : "contam como vendidas"}.`,
    remind: null,
  };
}

const named = (l: Line, units: number) => (perItem(l) > 1 ? `${units} un. de ${l.name}` : `${units}× ${l.name}`);

export function undoQuestion(order: Pick<Order, "status" | "number">, l: Line, units: number) {
  const stays = inStore(order) ? "para o pedido" : `a contar como ${units === 1 ? "vendida" : "vendidas"} no pedido`;
  return {
    title: inStore(order) ? "Pôr o item de volta no pedido?" : "Desfazer a devolução?",
    text: `${named(l, units)} ${units === 1 ? "sai" : "saem"} do estoque e ${units === 1 ? "volta" : "voltam"} ${stays} #${order.number}.`,
    confirm: inStore(order) ? "Pôr de volta" : "Desfazer",
  };
}

export const undoDone = (l: Line, units: number): string =>
  `Desfeito: ${units === 1 ? "1 unidade" : `${units} unidades`} de ${l.name} ${units === 1 ? "voltou" : "voltaram"} para o pedido.`;

// wholeQuestion é a pergunta de devolver tudo de uma vez, quando falta uma unidade só.
export function wholeQuestion(order: Pick<Order, "number"> & Lines): string {
  const last = order.lines.filter((l) => outOf(l) > 0);
  return unitsOut(order) === 1 && last[0].unitsOut === 1
    ? `Devolver ao estoque ${named(last[0], 1)}, do pedido #${order.number}?`
    : `Devolver ao estoque os itens do pedido #${order.number}?`;
}

export const wholeAdvice = `Só se já chegou e dá para vender de novo. ${resale}`;

// partialMoney lembra de conferir o dinheiro, quando o Mercado Pago não avisou de devolução de
// parte. Com o aviso, quem fala do dinheiro é moneyStatus.
export function partialMoney(order: Pick<Order, "status" | "mp"> & Lines): string | null {
  const removed = removedUnits(order);
  if (removed === 0 || !isLive(order)) {
    return null;
  }
  const back = `${plural(removed, "unidade voltou", "unidades voltaram")} ao estoque.`;
  return partlyBack(order)
    ? back
    : `${back} O painel não viu devolução de parte do dinheiro: confira este pagamento no Mercado Pago.`;
}

// closingText é o que a pergunta de Reembolsado ou Cancelado diz do estoque, quando ele volta.
export function closingText(order: Pick<Order, "status" | "shipping"> & Lines): string {
  if (removedUnits(order) > 0) {
    return `O que ainda está no pedido (${unitsText(unitsOut(order))}) volta para o estoque.`;
  }
  if (unitsOut(order) < 2) {
    return "Os itens vendidos voltam para o estoque.";
  }
  return returnButton(order)
    ? "Todos os itens voltam para o estoque, e não só um. Para tirar só um item, feche esta pergunta e use Tirar item do pedido."
    : "Todos os itens já baixados voltam para o estoque, e não só um.";
}
