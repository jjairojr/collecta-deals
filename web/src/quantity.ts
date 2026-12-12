// Leitor da quantidade digitada: número inteiro, de 1 para cima, e ponto separa milhar.
// O que não dá para entender vira "bad" e a tela não grava, nunca 1.
export type QtyReading = { kind: "ok"; value: number; dotted: boolean } | { kind: "bad"; reason: string };

// Texto do Designer (lote 146): cabe numa linha embaixo do campo Un. a 1440 e a 390.
const ONLY_INTEGER = "Só número inteiro, como 12.";

export function readQty(text: string): QtyReading {
  const t = text.trim();
  if (t === "") {
    return { kind: "bad", reason: "Escreva quantas unidades." };
  }
  if (/^[-−]/.test(t)) {
    return { kind: "bad", reason: "Não pode ser negativa." };
  }
  if (!/^(\d{1,7}|[1-9]\d{0,2}(\.\d{3}){1,2})$/.test(t)) {
    return { kind: "bad", reason: ONLY_INTEGER };
  }
  const value = Number(t.replace(/\./g, ""));
  return value > 0
    ? { kind: "ok", value, dotted: t.includes(".") }
    : { kind: "bad", reason: "Precisa ser 1 ou mais." };
}

// qtyOf lê o campo na hora de gravar e interrompe com a mensagem quando não vale. Com
// saved, o campo que ninguém mexeu devolve o valor gravado, mesmo um antigo fora da regra.
export function qtyOf(text: string, saved?: number): number {
  if (saved !== undefined && text === String(saved)) {
    return saved;
  }
  const r = readQty(text);
  if (r.kind === "bad") {
    // Depois de "Quantidade:" este erro segue com "só" minúsculo; os outros não mudam.
    const reason = r.reason === ONLY_INTEGER ? "só número inteiro, como 12." : r.reason;
    throw new Error(`Quantidade: ${reason}`);
  }
  return r.value;
}

// unitsToSell diz quantas unidades saem do lote: o que foi digitado, no máximo o que há
// nele. null quando o texto não vale, e aí nada sai do estoque.
export function unitsToSell(text: string, lot: number): number | null {
  const r = readQty(text);
  return r.kind === "ok" ? Math.min(r.value, lot) : null;
}
