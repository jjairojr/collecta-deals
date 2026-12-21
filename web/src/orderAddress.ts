import type { Order } from "./api";

export function phoneLabel(digits: string): string {
  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  return digits;
}

export function cepLabel(cep: string): string {
  return cep.length === 8 ? `${cep.slice(0, 5)}-${cep.slice(5)}` : cep;
}

/** PickupServiceID, em internal/shipping/shipping.go. */
const PICKUP_SERVICE = -1;
/** JoinServiceID: vai junto de outro pedido do mesmo cliente, sem postagem própria. */
const JOIN_SERVICE = -2;

export function isPickup(o: Pick<Order, "shipping">): boolean {
  return o.shipping.serviceID === PICKUP_SERVICE;
}

/** O nome do frete na tela. O gravado no pedido, que a medição também usa, não muda. */
export function serviceLabel(o: Pick<Order, "shipping">): string {
  return isPickup(o) ? "Retirar na loja" : o.shipping.serviceName;
}

const storeDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" });
const dayNumber = (at: Date) => Date.parse(storeDay.format(at)) / 86_400_000;

/** Há quantos dias, pelo calendário de Brasília, o cliente pagou a retirada. null sem hora do pagamento. */
function pickupDays(o: Pick<Order, "paidAt">, now: Date): number | null {
  const paid = new Date(o.paidAt);
  if (!o.paidAt || o.paidAt.startsWith("0001-") || Number.isNaN(paid.getTime())) {
    return null;
  }
  return Math.max(0, dayNumber(now) - dayNumber(paid));
}

function waitsPickup(o: Pick<Order, "shipping" | "status">): boolean {
  return isPickup(o) && (o.status === "paid" || o.status === "shipped");
}

/**
 * Há quantos dias o cliente pagou e ainda não retirou, pelo calendário de Brasília.
 * Pago (G855, lote 282): "Pago há N dias", com o prazo do Natal depois de " · ".
 * Vazio quando não é retirada ou não há o que esperar.
 */
export function pickupWait(o: Pick<Order, "shipping" | "status" | "paidAt">, now: Date): string {
  if (!waitsPickup(o)) {
    return "";
  }
  const days = pickupDays(o, now);
  const age = days === null ? "" : days === 0 ? "hoje" : `há ${days} ${days === 1 ? "dia" : "dias"}`;
  if (o.status !== "paid") {
    return age ? `Retirada · ${age}` : "Retirada";
  }
  const parts = [age ? `Pago ${age}` : "Retirada", pickupDue(o, now)];
  return parts.filter(Boolean).join(" · ");
}

/** G855 (lote 282): com 3 dias ou mais de pago, a retirada parada fica em destaque. */
const PICKUP_LATE_DAYS = 3;

/** Se a retirada espera há PICKUP_LATE_DAYS dias ou mais. */
export function pickupLate(o: Pick<Order, "shipping" | "status" | "paidAt">, now: Date): boolean {
  const days = waitsPickup(o) ? pickupDays(o, now) : null;
  return days !== null && days >= PICKUP_LATE_DAYS;
}

/**
 * G855 (lote 282): o prazo de retirada do Natal que o site promete, em
 * storefront/lib/christmas.ts (CHRISTMAS_PICKUP_NOTE: "Retirada até 24/12 às 20h ou a
 * partir de 26/12"; loja fechada em 25/12). Até 24/12 às 20h de Brasília, o último dia; depois,
 * até o fim de 25/12, a reabertura. De 26/12 em diante, nada. Só no pedido pago.
 */
const CHRISTMAS_PICKUP_END = Date.parse("2026-12-24T20:00:00-03:00");
const CHRISTMAS_EVE = "2026-12-24";
const STORE_CLOSED_DAY = "2026-12-25";

function pickupDue(o: Pick<Order, "shipping" | "status">, now: Date): string {
  if (!isPickup(o) || o.status !== "paid") {
    return "";
  }
  const today = storeDay.format(now);
  if (now.getTime() < CHRISTMAS_PICKUP_END) {
    return today === CHRISTMAS_EVE ? "retirar hoje até 20h" : "retirar até qua, 24/12, 20h";
  }
  return today <= STORE_CLOSED_DAY ? "retirada a partir de sex, 26/12" : "";
}

/** O que falta fazer com os pedidos pagos: "4 para postar · 2 para retirar". Só entra o que existe. */
export function paidWaitLine(orders: Pick<Order, "shipping" | "status">[]): string {
  const paid = orders.filter((o) => o.status === "paid");
  const pickups = paid.filter(isPickup).length;
  const joined = paid.filter((o) => o.shipping.serviceID === JOIN_SERVICE).length;
  const parts: [number, string][] = [
    [paid.length - pickups - joined, "para postar"],
    [pickups, "para retirar"],
    [joined, "para juntar"],
  ];
  // Espaço que não quebra: o número nunca fica numa linha e o nome em outra.
  const line = parts
    .filter(([n]) => n > 0)
    .map(([n, what]) => `${n} ${what}`.replace(/ /g, "\u00a0"))
    .join(" · ");
  return line || "nenhum esperando";
}

/** Quem recebe o pacote, quando é outra pessoa (presente). Retirada não tem. */
export function recipientOf(o: Order): string {
  return o.address.cep ? (o.address.recipient ?? "").trim() : "";
}

/**
 * Endereço mostrado no pedido e copiado por "Copiar endereço". Com quem recebe,
 * o nome dele abre o endereço no lugar do de quem comprou; o telefone continua
 * o de quem comprou.
 */
export function addressLabel(o: Order): string {
  const a = o.address;
  if (!a.cep) {
    return [o.buyer.name, `${serviceLabel(o)} · ${o.shipping.company}`, `Tel ${phoneLabel(o.buyer.phone)}`].join("\n");
  }
  const street = [a.street, a.number, a.complement].filter(Boolean).join(", ");
  return [
    recipientOf(o) || o.buyer.name,
    street,
    a.district,
    `${a.city} - ${a.state}`,
    `CEP ${cepLabel(a.cep)}`,
    `Tel ${phoneLabel(o.buyer.phone)}`,
  ]
    .filter(Boolean)
    .join("\n");
}
