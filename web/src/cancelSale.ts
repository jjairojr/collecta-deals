import type { CancelOption, CancellationRow, TradeView } from "./api";
import { brl2 } from "./format";
import { channelLabels } from "./ligasales";
import { onSite, savedListing } from "./listingCheck";

// G1331: cancelar uma venda pelo painel. Os textos ficam aqui para a janela e os testes.

// C6 (G1333): a frase diz onde fica o pedido.
export const siteSaleText = "Venda do site: o cancelamento e o estorno são feitos no pedido, em Pedidos.";

// Motivos curtos; "Outro" pede o texto.
export const cancelReasons = ["Cliente desistiu", "Lançamento duplicado", "Erro de digitação", "Outro"] as const;
export type CancelReason = (typeof cancelReasons)[number];

export const optionLabels: Record<CancelOption, string> = {
  devolver: "Cancelar e devolver ao estoque",
  duplicada: "Apagar lançamento duplicado, sem devolver",
};

// SaleLike serve à venda do painel (TradeView) e à venda guardada no cancelamento (Trade, sem valueBRL).
type SaleLike = Pick<TradeView, "name" | "qty" | "channel" | "sellDate" | "sellPrice" | "sellCurrency" | "writeOff"> & {
  valueBRL?: number;
};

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
      : brl2(sale.sellPrice ?? sale.valueBRL ?? 0);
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

// semLastroText é a nota do "devolver" numa venda sem lastro (G1332, decisão do CEO):
// a opção fica desabilitada, e o servidor recusa com o mesmo texto.
export const semLastroText = "Esta venda foi lançada sem lastro e não tirou unidade do estoque. Use Apagar lançamento.";

// optionBlocked diz se a opção fica desabilitada: devolver uma venda sem lastro criaria
// um lote que não existia.
export function optionBlocked(option: CancelOption, sale: Pick<TradeView, "semLastro">): boolean {
  return option === "devolver" && Boolean(sale.semLastro);
}

// optionNote diz o que cada opção faz com o estoque. lot é o lote que recebe as unidades.
export function optionNote(option: CancelOption, sale: Pick<TradeView, "qty" | "semLastro">, lot: TradeView): string {
  if (option === "duplicada") {
    return sale.semLastro
      ? "O estoque não muda."
      : "O estoque não muda. Use só quando a mesma venda foi lançada duas vezes e o estoque já está certo. Se ela tirou uma unidade a mais, use Cancelar e devolver.";
  }
  if (sale.semLastro) {
    return semLastroText;
  }
  const units = Math.max(sale.qty, 1);
  const back = units === 1 ? "Volta 1 unidade" : `Voltam ${units.toLocaleString("pt-BR")} unidades`;
  return `${back} para o estoque${onSite(savedListing(lot)) ? " e para o site" : ""}.`;
}

// confirmLabel é o botão principal da janela (G1333, C3): diz o que vai acontecer.
export function confirmLabel(option: CancelOption | null): string {
  if (option === "devolver") {
    return "Cancelar e devolver";
  }
  if (option === "duplicada") {
    return "Apagar duplicado";
  }
  return "Confirmar";
}

// choiceFor é o motivo depois de escolher a opção (G1333, C5): a duplicada já marca
// "Lançamento duplicado" quando o motivo está vazio. A pessoa pode trocar; devolver não marca nada.
export function choiceFor(option: CancelOption, choice: CancelReason | ""): CancelReason | "" {
  if (option === "duplicada" && choice === "") {
    return "Lançamento duplicado";
  }
  return choice;
}

// reasonOf é o motivo que vai ao servidor; vazio quando falta escrever o "Outro".
export function reasonOf(choice: CancelReason | "", other: string): string {
  if (choice === "Outro") {
    return other.trim();
  }
  return choice;
}

// ligaSaleText é o aviso da venda da Liga: o painel não cancela o pedido de lá, e a
// volta das unidades na Liga vem do cancelamento do pedido na Liga, não da fila.
export const ligaSaleText = "Venda da Liga: cancele também o pedido na Liga. O estoque de lá volta quando o pedido for cancelado.";

export function isLigaSale(sale: Pick<TradeView, "channel">): boolean {
  return sale.channel === "liga";
}

// optionShort é o nome curto da opção na lista de canceladas.
export const optionShort: Record<CancelOption, string> = {
  devolver: "Devolvida ao estoque",
  duplicada: "Duplicada, sem devolver",
};

// cancelledDay é o dia do cancelamento em dd/mm/aaaa, na hora local.
export function cancelledDay(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) {
    return "Sem data";
  }
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

export interface CancelledFilter {
  from: string;
  channels: string[];
  q: string;
}

// filterCancelled aplica à lista de canceladas os filtros da tela de vendas: período
// (pelo dia do cancelamento, from em aaaa-mm-dd), canais e busca. Sem channels, não
// filtra o canal (é o que os chips contam).
export function filterCancelled(
  rows: CancellationRow[],
  { from, channels, q }: { from: string; channels?: string[]; q: string },
): CancellationRow[] {
  return rows.filter((c) => {
    const d = new Date(c.at);
    const day = Number.isNaN(d.getTime())
      ? ""
      : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    if (from && day < from) {
      return false;
    }
    if (channels && !channels.includes(c.sale.channel ?? "outros")) {
      return false;
    }
    if (!q) {
      return true;
    }
    const s = c.sale;
    return `${s.name} ${s.number ?? ""} ${s.set ?? ""} ${c.gameName} ${s.buyer ?? ""} ${c.reason} ${c.by ?? ""}`
      .toLowerCase()
      .includes(q);
  });
}

// cancelledCounts conta as canceladas por canal com o período e a busca já aplicados,
// como os chips das vendas: o número diz quantas ligar o canal acrescenta.
export function cancelledCounts(rows: CancellationRow[], { from, q }: { from: string; q: string }): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of filterCancelled(rows, { from, q })) {
    const ch = c.sale.channel ?? "outros";
    out.set(ch, (out.get(ch) ?? 0) + 1);
  }
  return out;
}

// cancelledTotals são os cartões da aba: quantas no filtro, por opção, e o momento da
// cancelada mais nova de todas (como "Última venda", que não depende do filtro).
export function cancelledTotals(
  rows: CancellationRow[],
  visible: CancellationRow[],
): { total: number; devolver: number; duplicada: number; last: string } {
  return {
    total: visible.length,
    devolver: visible.filter((c) => c.option === "devolver").length,
    duplicada: visible.filter((c) => c.option === "duplicada").length,
    last: rows.reduce((max, c) => (max === "" || Date.parse(c.at) > Date.parse(max) ? c.at : max), ""),
  };
}

// cancelledEmpty é o texto da aba vazia, ou null quando há linha para mostrar. Sem
// nenhuma cancelada, só diz isso. "Tente um período maior" só aparece quando há
// canceladas antes do período escolhido.
export function cancelledEmpty(rows: CancellationRow[], filter: CancelledFilter): { text: string; hint?: string } | null {
  if (rows.length === 0) {
    return { text: "Nenhuma venda cancelada." };
  }
  if (filterCancelled(rows, filter).length > 0) {
    return null;
  }
  const older = filter.from !== "" && filterCancelled(rows, { ...filter, from: "" }).length > 0;
  return { text: "Nenhuma venda cancelada no filtro.", hint: older ? "tente um período maior" : "ajuste os canais ou a busca" };
}
