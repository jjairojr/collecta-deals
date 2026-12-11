import type { PurchasesResponse, TradeView } from "./api";
import { onSite, savedListing } from "./listingCheck";

// undoQuestion diz quantas unidades voltam: desfazer é sempre a venda inteira. Quem manda no
// site é o lote que as recebe, e não a venda.
export function undoQuestion(sale: Pick<TradeView, "name" | "qty">, lot: TradeView): string {
  const units = Math.max(sale.qty, 1);
  const back = units === 1 ? "Volta 1 unidade" : `Voltam ${units.toLocaleString("pt-BR")} unidades`;
  return `Desfazer a venda de ${sale.name}? ${back} para o estoque${onSite(savedListing(lot)) ? " e para o site" : ""}.`;
}

// lotOf é o lote que recebe a venda de volta: o de onde ela saiu, se ainda está em estoque.
// Sem ele, a própria venda volta a ser um lote.
export function lotOf(sale: TradeView, { purchases, unassigned }: PurchasesResponse): TradeView {
  const items = [...purchases.flatMap((p) => p.items), ...unassigned];
  return items.find((t) => t.id === sale.splitFrom && !t.realized) ?? sale;
}

// confirmUndo lê o estoque antes de perguntar, porque o lote pode ter saído do site depois da
// venda. Se a leitura falhar, vale o que a venda guardou.
export async function confirmUndo(sale: TradeView, read: () => Promise<PurchasesResponse>): Promise<boolean> {
  const lot = sale.splitFrom ? await read().then((all) => lotOf(sale, all), () => sale) : sale;
  return confirm(undoQuestion(sale, lot));
}
