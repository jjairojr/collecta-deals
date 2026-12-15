import { isGradedCondition } from "@/lib/grade";

/** O estado da carta solta, do melhor para o pior, com o que a sigla quer dizer. */
const CONDITIONS: Record<string, string> = {
  NM: "Quase nova",
  SP: "Pouco uso",
  MP: "Uso moderado",
  HP: "Muito uso",
};

/** Lote 145 (G458): "MP · Uso moderado". Sigla fora da lista fica como veio. */
export function conditionLabel(condition: string): string {
  const words = CONDITIONS[condition];
  return words ? `${condition} · ${words}` : condition;
}

/**
 * As opções do filtro de estado: do melhor estado para o pior, sem as notas ("PSA 10") no
 * meio. Só quando a lista é toda de graduadas, as opções são as notas.
 */
export function conditionOptions(conditions: string[]): string[] {
  const all = [...new Set(conditions.filter(Boolean))].sort();
  const loose = all.filter((c) => !isGradedCondition(c));
  const order = Object.keys(CONDITIONS);
  const rank = (c: string) => (order.includes(c) ? order.indexOf(c) : order.length);
  return loose.length > 0 ? loose.sort((a, b) => rank(a) - rank(b)) : all;
}
