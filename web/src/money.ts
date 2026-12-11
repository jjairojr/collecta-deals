// Leitor único do dinheiro digitado no painel, no jeito brasileiro: ponto separa
// milhar, vírgula separa centavos. O que não dá para entender vira "bad", nunca zero.
export type MoneyReading =
  | { kind: "empty" }
  // guessed: o texto só tem ponto ("1.250", "34.05"), que também pode ser lido do
  // jeito americano. A tela mostra o valor entendido antes de gravar.
  | { kind: "ok"; value: number; guessed: boolean }
  | { kind: "bad"; reason: string };

const HOW_TO_WRITE = "Escreva assim: 1.250,00.";

export function readMoney(text: string): MoneyReading {
  const t = text
    .replace(/ /g, " ")
    .trim()
    .replace(/^(R\$|US\$|\$)\s*/i, "");
  if (t === "") {
    return text.trim() === "" ? { kind: "empty" } : { kind: "bad", reason: `Falta o valor. ${HOW_TO_WRITE}` };
  }
  if (/^[-−]/.test(t)) {
    return { kind: "bad", reason: "O valor não pode ser negativo." };
  }
  const brazilian = t.match(/^(\d{1,9}|\d{1,3}(?:\.\d{3})+|)(?:,(\d{0,2}))?$/);
  if (brazilian && /\d/.test(t)) {
    const value = Number(`${brazilian[1].replace(/\./g, "") || "0"}.${brazilian[2] || "0"}`);
    // "0.250" não é milhar de ninguém.
    if (!/^0\d*\./.test(t)) {
      return { kind: "ok", value, guessed: t.includes(".") && !t.includes(",") };
    }
  }
  if (/^\d{1,9}\.\d{0,2}$/.test(t)) {
    return { kind: "ok", value: Number(t), guessed: true };
  }
  return { kind: "bad", reason: `Não entendi “${text.trim()}”. ${HOW_TO_WRITE}` };
}

// moneyText escreve um valor gravado do jeito que o campo lê de volta.
export function moneyText(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(".", ",");
}

// moneyOf lê o campo na hora de gravar e interrompe com uma mensagem quando não dá
// para entender. Com saved, o campo que ninguém mexeu devolve o valor gravado sem
// arredondar (há custo com mais de duas casas), e vazio deixa de valer zero.
export function moneyOf(label: string, text: string, saved?: number): number {
  if (saved !== undefined && text === moneyText(saved)) {
    return saved;
  }
  const r = readMoney(text);
  if (r.kind === "ok") {
    return r.value;
  }
  throw new Error(`${label}: ${r.kind === "bad" ? r.reason : "escreva um valor. Se for zero, escreva 0."}`);
}

// optionalMoneyOf é o moneyOf dos campos em que vazio quer dizer zero, como o frete.
export function optionalMoneyOf(label: string, text: string, saved?: number): number {
  return text.trim() === "" ? 0 : moneyOf(label, text, saved);
}
