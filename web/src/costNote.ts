import { brl2 } from "./format";
import { shortName } from "./itemLabel";

// CostSaved é o custo que acabou de entrar pela linha do estoque, com o que o
// Desfazer precisa para voltar o custo a vazio.
export interface CostSaved {
  id: string;
  game?: string;
  name: string;
  number?: string;
  set?: string;
  unitBRL: number;
}

// Quanto tempo a linha verde do custo salvo fica na tela.
export const COST_SAVED_MS = 8_000;

// costSavedNote é a linha verde depois de salvar o custo na linha: qual item e quanto
// entrou por unidade, porque a linha sai do filtro "Sem custo" na hora.
export function costSavedNote({ name, number, set, unitBRL }: CostSaved): string {
  const tag = [number, set].filter(Boolean).join(" · ");
  return `Custo salvo: ${shortName(name)}${tag ? ` (${tag})` : ""}, ${brl2(unitBRL)} por unidade.`;
}
