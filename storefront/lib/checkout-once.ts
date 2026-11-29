// begin_checkout uma vez por carrinho. O botão do carrinho e a abertura do
// checkout chamam os dois, e recarregar chamava de novo: em 21 a 28/11 foram 160
// eventos de 41 pessoas. O carrinho conta de novo depois de esvaziado (compra
// paga ou itens tirados). Vale por aba: outra visita conta outra vez.
const KEY = "collecta.checkout-iniciado";
let started = false;

/** Verdadeiro só na primeira chamada deste carrinho, nesta aba. */
export function firstBeginCheckout(): boolean {
  try {
    if (sessionStorage.getItem(KEY) === "1") {
      return false;
    }
    sessionStorage.setItem(KEY, "1");
    return true;
  } catch {
    // navegador sem armazenamento: vale enquanto a página estiver aberta
    if (started) {
      return false;
    }
    started = true;
    return true;
  }
}

/** O carrinho esvaziou: o próximo é outro. */
export function resetBeginCheckout(): void {
  started = false;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // sem armazenamento, nada a apagar
  }
}
