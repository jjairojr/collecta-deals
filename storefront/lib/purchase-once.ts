// A compra conta uma vez por navegador. A marca guarda o que já saiu:
//   "pixel" = o Pixel recebeu, o GA ainda não confirmou;
//   "1"     = o GA confirmou (ou é pedido marcado antes desta regra).
// Antes a marca era gravada antes de o evento sair: quem voltava do Mercado Pago
// e fechava a página antes de o GA carregar perdia a compra para sempre, mesmo
// abrindo o pedido de novo (pedido 107, 10/12).
export interface PurchaseSend {
  /** Manda ao Pixel nesta vez. */
  pixel: boolean;
  /** Chamado quando o GA confirma o envio. */
  onGA: () => void;
}

export function purchaseOnce(key: string, send: (s: PurchaseSend) => void): void {
  let mark: string | null;
  try {
    mark = localStorage.getItem(key);
    if (mark === "1") {
      return;
    }
    localStorage.setItem(key, "pixel");
  } catch {
    // sem armazenamento não dá para saber se já contou: não conta
    return;
  }
  send({
    pixel: mark === null,
    onGA: () => {
      try {
        localStorage.setItem(key, "1");
      } catch {
        // sem armazenamento, nada a marcar
      }
    },
  });
}
