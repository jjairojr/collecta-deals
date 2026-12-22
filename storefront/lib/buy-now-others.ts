// G925: o COMPRAR AGORA mantém o carrinho. Quando ele já tinha outros itens, a página do
// produto deixa um sinal de uma vez só, e o checkout abre o resumo do passo 1 com o aviso.
// Fica no sessionStorage, não no endereço: recarregar o checkout não abre de novo.

export const BUY_NOW_OTHERS_KEY = "comprar-agora-com-outros";

/** Antes de ir ao checkout: grava o sinal se o carrinho tinha algum item além do `sku`. */
export function markBuyNowWithOthers(lines: readonly { sku: string }[], sku: string): void {
  if (!lines.some((l) => l.sku !== sku)) {
    return;
  }
  try {
    sessionStorage.setItem(BUY_NOW_OTHERS_KEY, "1");
  } catch {
    // Sem sessionStorage (aba privada antiga): só não abre o resumo.
  }
}

/** No checkout: lê e apaga o sinal. Só a 1ª leitura devolve true. */
export function takeBuyNowWithOthers(): boolean {
  try {
    const on = sessionStorage.getItem(BUY_NOW_OTHERS_KEY) === "1";
    sessionStorage.removeItem(BUY_NOW_OTHERS_KEY);
    return on;
  } catch {
    return false;
  }
}
