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
 * Limite do nome do destinatário na etiqueta: Correios, API Pré-postagem,
 * DestinatarioDTO.nome, de 3 a 50 caracteres (G916). O Melhor Envio não publica
 * o dele; não conferido.
 */
export const LABEL_NAME_MAX = 50;

/** Aviso no pedido aberto quando o nome copiado vai cortado. Texto provisório até o Designer. */
export const LABEL_NAME_CUT_NOTICE = "Nome com mais de 50 letras: na etiqueta vai cortado.";

/**
 * O nome como vai na etiqueta: espaços repetidos viram um, sem espaço nas pontas,
 * e no máximo LABEL_NAME_MAX letras. Corta na última palavra inteira que cabe; se a
 * 1ª palavra sozinha já passa do limite, corta seco nele. Conta letras, não unidades
 * de UTF-16, para um acento solto (NFD) não contar em dobro.
 */
export function labelName(name: string): string {
  const clean = name.normalize("NFC").replace(/\s+/g, " ").trim();
  if ([...clean].length <= LABEL_NAME_MAX) {
    return clean;
  }
  let out = "";
  for (const word of clean.split(" ")) {
    const next = out ? `${out} ${word}` : word;
    if ([...next].length > LABEL_NAME_MAX) {
      break;
    }
    out = next;
  }
  return out || [...clean].slice(0, LABEL_NAME_MAX).join("");
}

/** O nome que abre o endereço de envio: quem recebe ou, sem ele, quem comprou. */
function shipName(o: Order): string {
  return recipientOf(o) || o.buyer.name;
}

/**
 * Verdadeiro quando "Copiar endereço" leva o nome cortado. Só no envio: retirada
 * não tem etiqueta. Espaço repetido que some não conta como corte.
 */
export function labelNameCut(o: Order): boolean {
  if (!o.address.cep) {
    return false;
  }
  const clean = shipName(o).normalize("NFC").replace(/\s+/g, " ").trim();
  return labelName(clean) !== clean;
}

/**
 * Endereço mostrado no pedido. Com quem recebe, o nome dele abre o endereço no
 * lugar do de quem comprou; o telefone continua o de quem comprou. Na tela o nome
 * vai inteiro; o texto copiado é o de addressCopy.
 */
export function addressLabel(o: Order): string {
  return addressText(o, false);
}

/** O que "Copiar endereço" copia: o mesmo endereço, com o nome no tamanho da etiqueta. */
export function addressCopy(o: Order): string {
  return addressText(o, true);
}

function addressText(o: Order, forLabel: boolean): string {
  const a = o.address;
  if (!a.cep) {
    return [o.buyer.name, `${serviceLabel(o)} · ${o.shipping.company}`, `Tel ${phoneLabel(o.buyer.phone)}`].join("\n");
  }
  const street = [a.street, a.number, a.complement].filter(Boolean).join(", ");
  return [
    forLabel ? labelName(shipName(o)) : shipName(o),
    street,
    a.district,
    `${a.city} - ${a.state}`,
    `CEP ${cepLabel(a.cep)}`,
    `Tel ${phoneLabel(o.buyer.phone)}`,
  ]
    .filter(Boolean)
    .join("\n");
}
