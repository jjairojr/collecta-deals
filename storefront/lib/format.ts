// Prices are integers in cents (centavos) throughout the marketplace, formatted
// pt-BR: brl(112320) → "R$ 1.123,20". Keeping money in cents avoids float drift
// when summing cart lines.
export function brl(cents: number): string {
  return (cents / 100)
    .toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
    .replace(/\u00a0/g, " ");
}

// Press Start 2P has no accented glyphs — normalize any string rendered in it to
// uppercase, accent-free. pixelText("Obsidian Flames") → "OBSIDIAN FLAMES".
export function pixelText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase();
}

// Lote 167 (G536): the same value with "R$" glued to the number by a no-break space, for
// narrow cards where "R$" alone at the end of a line reads badly. Only where it is used:
// brl() stays as it is in the rest of the site.
export function brlTogether(cents: number): string {
  return brl(cents).replace("R$ ", "R$\u00a0");
}

// G1088 e G1089: o TOTAL rosa do resumo, no carrinho e no checkout. No computador a coluna do
// resumo tem 220 px a 1024 e 243 px a 1280. A fonte pixel tem largura fixa (cada caractere mede o
// tamanho da fonte), então o tamanho sai do texto: até "R$ 999,99" (9 caracteres) fica o de hoje;
// de "R$ 1.000,00" a "R$ 99.999,99" (11 e 12), 18 px; com 13 ou mais, 16 px. Só a partir de lg.
export function totalLgSize(text: string): string {
  return text.length > 12 ? "lg:text-[16px]" : text.length > 9 ? "lg:text-[18px]" : "";
}
