import type { CancelOption, TradeView } from "./api";
import { brl2 } from "./format";
import { channelLabels } from "./ligasales";
import { onSite, savedListing } from "./listingCheck";

// G1331: cancelar uma venda pelo painel. Os textos ficam aqui para a janela e os testes.

export const siteSaleText = "Venda do site: o cancelamento e o estorno são feitos no pedido";

// Motivos curtos; "Outro" pede o texto.
export const cancelReasons = ["Cliente desistiu", "Lançamento duplicado", "Erro de digitação", "Outro"] as const;
export type CancelReason = (typeof cancelReasons)[number];

export const optionLabels: Record<CancelOption, string> = {
  devolver: "Cancelar e devolver ao estoque",
  duplicada: "Apagar lançamento duplicado, sem devolver",
};

type SaleLike = Pick<TradeView, "name" | "qty" | "channel" | "sellDate" | "sellPrice" | "sellCurrency" | "valueBRL" | "writeOff">;

export function isSiteSale(sale: Pick<TradeView, "channel">): boolean {
  return sale.channel === "site";
}

// saleFacts são as linhas da janela: produto, canal, data e valor, como o painel mostra.
export function saleFacts(sale: SaleLike): { label: string; value: string }[] {
  const units = Math.max(sale.qty, 1);
  const value = sale.writeOff
    ? "Baixa sem valor"
    : sale.sellCurrency === "USD"
      ? `US$ ${(sale.sellPrice ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : brl2(sale.sellPrice ?? sale.valueBRL);
  return [
    { label: "Produto", value: units > 1 ? `${sale.name} (${units.toLocaleString("pt-BR")} unidades)` : sale.name },
    { label: "Canal", value: channelLabels[sale.channel ?? "outros"] ?? "Outros" },
    { label: "Data", value: dateText(sale.sellDate) },
    { label: "Valor", value },
  ];
}

function dateText(day: string | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(day ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "Sem data";
}

// optionNote diz o que cada opção faz com o estoque. lot é o lote que recebe as unidades.
export function optionNote(option: CancelOption, sale: Pick<TradeView, "qty">, lot: TradeView): string {
  if (option === "duplicada") {
    return "O estoque não muda. Use quando a mesma venda foi lançada duas vezes.";
  }
  const units = Math.max(sale.qty, 1);
  const back = units === 1 ? "Volta 1 unidade" : `Voltam ${units.toLocaleString("pt-BR")} unidades`;
  return `${back} para o estoque${onSite(savedListing(lot)) ? " e para o site" : ""}.`;
}

// reasonOf é o motivo que vai ao servidor; vazio quando falta escrever o "Outro".
export function reasonOf(choice: CancelReason | "", other: string): string {
  if (choice === "Outro") {
    return other.trim();
  }
  return choice;
}
