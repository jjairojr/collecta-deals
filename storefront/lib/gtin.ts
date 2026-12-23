// G1013: leitor do código de barras (GTIN) digitado no cadastro de selado e acessório.
// Aceita EAN-13, UPC-12 e EAN-8, com espaço, hífen ou ponto entre os números.
// Só confere: nada aqui obriga a preencher, e o vazio é um estado válido.
export type GtinFormat = "EAN-13" | "UPC-12" | "EAN-8";

export type GtinReading =
  | { kind: "empty" }
  | { kind: "ok"; value: string; format: GtinFormat }
  // letras: sobrou algo que não é número. tamanho: não tem 8, 12 nem 13 números.
  // digito: o último número não bate com a conta dos outros; expected é o certo.
  | { kind: "bad"; reason: "letras" }
  | { kind: "bad"; reason: "tamanho"; digits: number }
  | { kind: "bad"; reason: "digito"; value: string; format: GtinFormat; expected: number };

const FORMATS: Record<number, GtinFormat> = { 8: "EAN-8", 12: "UPC-12", 13: "EAN-13" };

// Dígito verificador GS1: da direita para a esquerda, pesos 3, 1, 3, 1…
// sobre os números sem o último. O dígito é o que falta para a próxima dezena.
export function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = body.charCodeAt(body.length - 1 - i) - 48;
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

export function readGtin(text: string | undefined): GtinReading {
  const t = (text ?? "").replace(/[\s.\-]/g, "");
  if (t === "") {
    return { kind: "empty" };
  }
  if (!/^\d+$/.test(t)) {
    return { kind: "bad", reason: "letras" };
  }
  const format = FORMATS[t.length];
  if (!format) {
    return { kind: "bad", reason: "tamanho", digits: t.length };
  }
  const expected = gtinCheckDigit(t.slice(0, -1));
  if (expected !== Number(t[t.length - 1])) {
    return { kind: "bad", reason: "digito", value: t, format, expected };
  }
  return { kind: "ok", value: t, format };
}

// G1013 (Lead, 23/12): o código que vai ao Google como g:gtin. Só sai quando a
// leitura confere e o código não começa com 2, que é de uso interno de loja.
// Senão o feed fica como hoje, com identifier_exists=no: GTIN errado é pior que nenhum.
export function feedGtin(text: string | undefined): string | undefined {
  const r = readGtin(text);
  return r.kind === "ok" && !r.value.startsWith("2") ? r.value : undefined;
}
