import type { SaleExit } from "./components/SaleExitSelect";
import { brl2, usd } from "./format";
import { channelLabels, writeOffLabels } from "./ligasales";

export interface Sold {
  name: string;
  units: number;
  total: number;
  currency: "BRL" | "USD";
  exit: SaleExit;
}

// Quanto tempo o aviso de venda feita fica na tela.
export const SOLD_MS = 8_000;

const NAME_MAX = 40;

// soldNote é a linha verde depois da baixa: o que saiu, por quanto e por onde.
export function soldNote({ name, units, total, currency, exit }: Sold): string {
  const short = name.length > NAME_MAX ? `${name.slice(0, NAME_MAX).trimEnd()}…` : name;
  const what = `${units.toLocaleString("pt-BR")} × ${short}`;
  return exit.kind === "sale"
    ? `Vendido: ${what} por ${currency === "USD" ? usd(total) : brl2(total)} · ${channelLabels[exit.channel]}.`
    : `Baixa sem venda: ${what} · ${writeOffLabels[exit.reason]}.`;
}
