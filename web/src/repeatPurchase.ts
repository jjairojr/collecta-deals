import type { Order } from "./api";
import { hasTime } from "./format";
import { isPickup } from "./orderAddress";
import { markedAs, type Leaving, type StopQuestion } from "./orderPosting";

// Quanto tempo depois de uma compra paga outra igual ainda parece engano.
const WINDOW_MS = 24 * 60 * 60 * 1000;

type Source = Pick<Order, "id" | "number" | "status" | "lines" | "buyer" | "shipping" | "paidAt">;

export interface RepeatPurchase {
  // A compra igual, paga antes desta.
  number: number;
  // Quanto tempo antes.
  gapMS: number;
}

const paidStatuses: Order["status"][] = ["paid", "shipped", "delivered", "vault"];

const digits = (s: string) => s.replace(/\D/g, "");

function sameBuyer(a: Source["buyer"], b: Source["buyer"]): boolean {
  const cpf = digits(a.cpf);
  const email = a.email.trim().toLowerCase();
  return (cpf !== "" && cpf === digits(b.cpf)) || (email !== "" && email === b.email.trim().toLowerCase());
}

// basket é o que foi comprado, sem contar a ordem. O preço e a entrega podem ter mudado.
function basket(order: Source): string {
  const units = new Map<string, number>();
  for (const { sku, qty } of order.lines) {
    units.set(sku, (units.get(sku) ?? 0) + qty);
  }
  return JSON.stringify([...units].sort(([a], [b]) => (a < b ? -1 : 1)));
}

// repeatGap diz quanto tempo depois de `first` o mesmo comprador pagou `second`, a mesma
// compra. null: não é repetida. Quem juntou a um pedido pago já sabia dele.
function repeatGap(second: Source, first: Source): number | null {
  if (
    second.id === first.id ||
    second.shipping.joinOrder ||
    second.lines.length === 0 ||
    !hasTime(second.paidAt) ||
    !hasTime(first.paidAt) ||
    !sameBuyer(first.buyer, second.buyer)
  ) {
    return null;
  }
  const gapMS = Date.parse(second.paidAt) - Date.parse(first.paidAt);
  // Pagos no mesmo instante: o segundo é o de número maior.
  const after = gapMS > 0 || (gapMS === 0 && first.number < second.number);
  return after && gapMS <= WINDOW_MS && basket(first) === basket(second) ? gapMS : null;
}

// repeatOf acha a última compra igual que o mesmo comprador pagou antes desta. Só avisa no
// pedido que ainda vai sair: depois de enviado ou estornado, não há o que confirmar.
export function repeatOf(order: Source, orders: Source[]): RepeatPurchase | null {
  if (order.status !== "paid") {
    return null;
  }
  let found: RepeatPurchase | null = null;
  for (const o of orders) {
    const gapMS = paidStatuses.includes(o.status) ? repeatGap(order, o) : null;
    if (gapMS !== null && (!found || gapMS < found.gapMS)) {
      found = { number: o.number, gapMS };
    }
  }
  return found;
}

function gapLabel(gapMS: number): string {
  const minutes = Math.floor(gapMS / 60_000);
  return minutes < 1 ? "menos de 1 min" : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h`;
}

export function repeatLabel({ number, gapMS }: RepeatPurchase): string {
  return `Mesma compra do #${number}, paga ${gapLabel(gapMS)} antes`;
}

// repeatQuestion é o que perguntar antes de marcar um dos dois da compra repetida, seja o
// primeiro ou o segundo (G730). Com mais de um igual, vale o que já saiu; sem nenhum, o que
// foi pago mais perto deste.
export function repeatQuestion(order: Source, status: Leaving, orders: Source[]): StopQuestion | null {
  const twins = orders
    .filter((o) => paidStatuses.includes(o.status))
    .flatMap((o) => {
      const before = repeatGap(order, o);
      const gapMS = before ?? repeatGap(o, order);
      return gapMS === null ? [] : [{ o, gapMS, when: before === null ? "depois" : "antes", gone: o.status !== "paid" }];
    })
    .sort((a, b) => Number(b.gone) - Number(a.gone) || a.gapMS - b.gapMS);
  if (twins.length === 0) {
    return null;
  }
  const { o: other, gapMS, when, gone } = twins[0];
  const state = other.status === "shipped" ? "enviado" : isPickup(other) ? "retirado" : "entregue";
  const marked = markedAs(order, status);
  const stays = { enviado: "Não enviar agora", retirado: "Não entregar agora", entregue: "Não marcar agora" };
  return {
    title: `O #${order.number} é igual ao #${other.number}. O cliente quer os dois?`,
    reasons: [
      // O do cofre não saiu da loja: fica guardado para o cliente (QA A1).
      other.status === "vault"
        ? `O #${other.number} está no Cofre.`
        : gone
          ? `O #${other.number} já foi ${state}.`
        : `O #${other.number} foi pago ${gapLabel(gapMS)} ${when} e ainda não saiu.`,
      isPickup(order)
        ? "Na dúvida, pergunte a quem veio retirar, ou no WhatsApp, antes de entregar."
        : "Na dúvida, pergunte no WhatsApp antes de enviar.",
    ],
    stay: stays[marked],
    go: `Quer os dois, marcar ${marked}`,
  };
}
