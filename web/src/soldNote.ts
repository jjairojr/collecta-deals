import type { SaleExit } from "./components/SaleExitSelect";
import { brl2, usd } from "./format";
import { shortName } from "./itemLabel";
import { channelLabels, writeOffLabels } from "./ligasales";

export interface Sold {
  name: string;
  // Número e variante da carta.
  traits?: string;
  units: number;
  total: number;
  currency: "BRL" | "USD";
  exit: SaleExit;
  // Pedidos do site que ficaram com a nota de item vendido no balcão (lote 151).
  siteOrders?: number[];
}

// Quanto tempo o aviso de venda feita fica na tela.
export const SOLD_MS = 8_000;

// soldNote é a linha verde depois da baixa: o que saiu, por quanto e por onde.
export function soldNote({ name, traits, units, total, currency, exit }: Sold): string {
  const what = `${units.toLocaleString("pt-BR")} × ${shortName(name)}${traits ? ` ${traits}` : ""}`;
  return exit.kind === "sale"
    ? `Vendido: ${what} por ${currency === "USD" ? usd(total) : brl2(total)} · ${channelLabels[exit.channel]}.`
    : `Baixa sem venda: ${what} · ${writeOffLabels[exit.reason]}.`;
}
