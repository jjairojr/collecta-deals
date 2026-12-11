// Porcentagem digitada no painel: "62,5" e "62.5" são a mesma coisa. O que não dá para
// entender vira "bad", nunca zero.
export type PercentReading = { kind: "empty" } | { kind: "ok"; value: number } | { kind: "bad"; reason: string };

export function readPercent(text: string): PercentReading {
  const t = text.trim().replace(/\s*%$/, "");
  if (t === "") {
    return { kind: "empty" };
  }
  if (/^[-−]/.test(t)) {
    return { kind: "bad", reason: "Não pode ser negativo." };
  }
  if (/^\d{1,3}(?:[.,]\d{0,2})?$/.test(t)) {
    return { kind: "ok", value: Number(t.replace(",", ".")) };
  }
  return { kind: "bad", reason: "Não entendi. Escreva assim: 62,5." };
}

export function percentText(value: number): string {
  return Number.isNaN(value) ? "" : String(value).replace(".", ",");
}

// blendedPercent é a porcentagem do total de uma oferta. Todos os itens com a mesma: sai
// como foi digitada. Misturadas: a média pelo valor, com 1 casa quando não for inteira.
export function blendedPercent(parts: { value: number; pct: number }[], fallback: number): number {
  const first = parts.length > 0 ? parts[0].pct : fallback;
  if (parts.every((p) => p.pct === first)) {
    return first;
  }
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const offer = parts.reduce((sum, p) => sum + p.value * p.pct, 0);
  return total > 0 ? Math.round((offer / total) * 10) / 10 : fallback;
}
