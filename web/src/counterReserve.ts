import { ApiError } from "./errors";

// Venda no balcão de item reservado no site (lote 151). O servidor recusa com 409 e
// os números dos pedidos; o formulário mostra o aviso e quem vende escolhe.

const reason = "reservado_no_site";

// reservedOrders lê os pedidos do 409 de item reservado, em ordem crescente. null
// quando o erro é outro.
export function reservedOrders(err: unknown): number[] | null {
  if (!(err instanceof ApiError) || err.status !== 409 || typeof err.data !== "object" || err.data === null) {
    return null;
  }
  const { motivo, pedidos } = err.data as { motivo?: unknown; pedidos?: unknown };
  if (motivo !== reason || !Array.isArray(pedidos)) {
    return null;
  }
  const nums = pedidos.filter((n): n is number => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
  return nums.length > 0 ? nums : null;
}

// orderList: "#123", "#123 e #124", "#123, #124 e #125", "#123, #124 e mais 2".
export function orderList(nums: number[]): string {
  const tags = nums.map((n) => `#${n}`);
  if (tags.length <= 1) {
    return tags.join("");
  }
  if (tags.length > 3) {
    return `${tags[0]}, ${tags[1]} e mais ${tags.length - 2}`;
  }
  return `${tags.slice(0, -1).join(", ")} e ${tags[tags.length - 1]}`;
}

export interface ReservedWarning {
  title: string;
  detail: string;
  confirm: string;
}

export function reservedWarning(nums: number[], writeOff: boolean): ReservedWarning {
  const one = nums.length === 1;
  const act = writeOff ? "Se der baixa aqui" : "Se vender aqui";
  return {
    title: `Reservado no site para ${one ? "o pedido" : "os pedidos"} ${orderList(nums)}.`,
    detail: one ? `${act}, esse pedido fica sem o item.` : `${act}, falta o item para pelo menos um deles.`,
    confirm: writeOff ? "Dar baixa mesmo assim" : "Vender mesmo assim",
  };
}

// siteNote é a 2ª linha da nota verde depois de vender mesmo assim.
export function siteNote(nums: number[] | undefined): string | undefined {
  if (!nums || nums.length === 0) {
    return undefined;
  }
  return nums.length === 1
    ? `O pedido ${orderList(nums)} do site ficou com a nota "item vendido no balcão". Se for pago, vai para Pedidos › Problemas.`
    : `Os pedidos ${orderList(nums)} do site ficaram com a nota "item vendido no balcão". Os que forem pagos vão para Pedidos › Problemas.`;
}
