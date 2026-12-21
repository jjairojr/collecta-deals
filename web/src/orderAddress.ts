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

export function cpfLabel(cpf: string): string {
  return cpf.length === 11 ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : cpf;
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

/**
 * Há quantos dias o cliente pagou e ainda não retirou, pelo calendário de Brasília.
 * Vazio quando não é retirada ou não há o que esperar.
 */
export function pickupWait(o: Pick<Order, "shipping" | "status" | "paidAt">, now: Date): string {
  if (!isPickup(o) || (o.status !== "paid" && o.status !== "shipped")) {
    return "";
  }
  const paid = new Date(o.paidAt);
  if (!o.paidAt || o.paidAt.startsWith("0001-") || Number.isNaN(paid.getTime())) {
    return "Retirada";
  }
  const days = Math.max(0, dayNumber(now) - dayNumber(paid));
  return `Retirada · ${days === 0 ? "hoje" : `há ${days} ${days === 1 ? "dia" : "dias"}`}`;
}

/**
 * Prazo do pedido de avaliação sem a entrega marcada: 10 dias depois da postagem
 * (ReviewAfterPosting, internal/postsale/review.go). Passou dele, a idade fica em amarelo.
 */
export const POSTED_LATE_DAYS = 10;

/**
 * Há quantos dias o pedido foi postado, pelo calendário de Brasília. Só em Enviados e só
 * para entrega: retirada tem pickupWait. Só mostra: nada marca Entregue sozinho.
 */
export function postedAge(
  o: Pick<Order, "shipping" | "status" | "shippedAt">,
  now: Date,
): { text: string; late: boolean } | null {
  if (o.status !== "shipped" || isPickup(o)) {
    return null;
  }
  const shipped = new Date(o.shippedAt);
  if (!o.shippedAt || o.shippedAt.startsWith("0001-") || Number.isNaN(shipped.getTime())) {
    return null;
  }
  const days = Math.max(0, dayNumber(now) - dayNumber(shipped));
  return {
    text: days === 0 ? "Postado hoje" : `Postado há ${days} ${days === 1 ? "dia" : "dias"}`,
    late: days > POSTED_LATE_DAYS,
  };
}

/**
 * O frete que a transportadora cotou na compra, como ficou gravado no pedido
 * (shipping.costBRL, também com frete grátis ao cliente): "Cotado: R$ 23,45,
 * Correios PAC, prazo 7 dias". Vazio em retirada, em pedido que vai junto e em
 * pedido sem o custo gravado: não inventa um número.
 */
export function quotedLine(o: Pick<Order, "shipping">): string {
  const s = o.shipping;
  if (isPickup(o) || s.serviceID === JOIN_SERVICE || !s.costBRL || s.costBRL <= 0) {
    return "";
  }
  const money = s.costBRL.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const service = [s.company, s.serviceName].filter(Boolean).join(" ");
  const days = s.deliveryDays > 0 ? `prazo ${s.deliveryDays} ${s.deliveryDays === 1 ? "dia" : "dias"}` : "";
  return ["Cotado: " + money, service, days].filter(Boolean).join(", ");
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

/** Uma linha do bloco Etiqueta: o que a tela mostra e o que o botão copia. */
export interface LabelField {
  key: "cep" | "name" | "phone" | "email" | "cpf" | "street" | "number" | "complement" | "district" | "city";
  label: string;
  /** O nome inteiro, para o botão e o leitor de tela ("Copiar Complemento"). */
  name: string;
  shown: string;
  /** Só o valor, sem rótulo. Vazio: a linha não tem botão. */
  copy: string;
  /** Texto cinza depois do valor (a UF da cidade), fora do que copia. */
  after?: string;
  /** Linha cinza embaixo do valor ("de quem comprou" no CPF de um presente). */
  note?: string;
}

const digits = (s: string) => s.replace(/\D/g, "");

/**
 * Os campos da etiqueta do Melhor Envio, na ordem do formulário (desenho do lote 262):
 * CEP da calculadora, depois o Destinatário. CEP, telefone e CPF copiam só dígitos;
 * Cidade sem UF; campo vazio e o e-mail ficam sem botão (o e-mail no Melhor Envio
 * manda e-mail de rastreio ao cliente: decisão do Jairo). Retirada e pedido que vai
 * junto não têm etiqueta própria: null, e a tela fica como hoje.
 */
export function labelFields(o: Order): LabelField[] | null {
  const a = o.address;
  if (!a.cep || isPickup(o) || o.shipping.serviceID === JOIN_SERVICE) {
    return null;
  }
  const text = (v: string | undefined) => (v ?? "").trim();
  const field = (key: LabelField["key"], label: string, value: string, extra: Partial<LabelField> = {}): LabelField => ({
    key,
    label,
    name: label,
    shown: value,
    copy: value,
    ...extra,
  });
  const recipient = recipientOf(o);
  return [
    field("cep", "CEP", cepLabel(a.cep), { copy: digits(a.cep) }),
    field("name", "Nome", recipient || text(o.buyer.name)),
    field("phone", "Telefone", phoneLabel(o.buyer.phone), { copy: digits(o.buyer.phone) }),
    field("email", "E-mail", text(o.buyer.email), { copy: "" }),
    field("cpf", "CPF", cpfLabel(o.buyer.cpf), {
      copy: digits(o.buyer.cpf),
      ...(recipient ? { note: "de quem comprou" } : {}),
    }),
    field("street", "Rua", text(a.street)),
    field("number", "Número", text(a.number)),
    field("complement", "Complem.", text(a.complement), { name: "Complemento" }),
    field("district", "Bairro", text(a.district)),
    field("city", "Cidade", text(a.city), a.state ? { after: ` - ${a.state}` } : {}),
  ].map((f) => (f.shown ? f : { ...f, copy: "" }));
}
