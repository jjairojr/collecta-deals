import { brl2 } from "./format";
import { shortName } from "./itemLabel";

// CostSaved é o custo que acabou de entrar pela linha do estoque, com o que o
// Desfazer precisa para voltar o custo a vazio.
export interface CostSaved {
  id: string;
  game?: string;
  name: string;
  // traits é o que separa dois itens de mesmo nome (itemTraits): número, coleção,
  // variante, idioma e estado.
  traits?: string;
  unitBRL: number;
  // at numera cada salvamento: o mesmo item salvo de novo ganha aviso e 8 s novos.
  at?: number;
}

// Quanto tempo a linha verde do custo salvo fica na tela.
export const COST_SAVED_MS = 8_000;

// costSavedNote é a linha verde depois de salvar o custo na linha: qual item e quanto
// entrou por unidade, porque a linha sai do filtro "Sem custo" na hora. Os traços dizem
// qual variante, porque a normal e a Reverse Foil têm o mesmo nome e número.
export function costSavedNote({ name, traits, unitBRL }: CostSaved): string {
  return `Custo salvo: ${shortName(name)}${traits ? ` (${traits})` : ""}, ${brl2(unitBRL)} por unidade.`;
}

// No máximo 3 avisos de custo ao mesmo tempo: quem preenche a fila "Sem custo" salva
// vários em poucos segundos, e cada um precisa do próprio Desfazer.
export const COST_SAVED_MAX = 3;

// addCostSaved põe o aviso novo no fim (embaixo, perto da borda). O mesmo item salvo de
// novo troca o aviso dele. Passou de 3, o mais velho sai: o custo dele continua salvo,
// só some o Desfazer.
export function addCostSaved(list: CostSaved[], saved: CostSaved): CostSaved[] {
  return [...list.filter((s) => s.id !== saved.id), saved].slice(-COST_SAVED_MAX);
}

// dropCostSaved tira só o aviso daquele item; os outros ficam com o tempo que tinham.
export function dropCostSaved(list: CostSaved[], id: string): CostSaved[] {
  return list.filter((s) => s.id !== id);
}
