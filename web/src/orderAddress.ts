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
    return [o.buyer.name, `${o.shipping.serviceName} · ${o.shipping.company}`, `Tel ${phoneLabel(o.buyer.phone)}`].join("\n");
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
