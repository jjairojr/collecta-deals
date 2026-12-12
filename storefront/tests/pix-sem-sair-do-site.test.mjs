import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 137: o caminho do Pix no site não manda o cliente para fora (G432 a G435).
const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const checkout = source("components/checkout/CheckoutView.tsx").replace(/\s+/g, " ");

test("G432: com o Pix marcado, o passo Pagamento não fala em parcelas nem no Mercado Pago", () => {
  const nota = checkout.slice(checkout.indexOf("O preço dos itens muda conforme"), checkout.indexOf("CUPONS"));
  const pix = nota.slice(nota.indexOf(": pixHere"));
  assert.match(pix, /^: pixHere \? "No Pix, o QR Code e o código aparecem aqui no site, depois de revisar o pedido\."/);
  const aqui = pix.match(/pixHere \? "([^"]+)"/)[1];
  assert.doesNotMatch(aqui, /Mercado Pago|parcela/i);
  // Chave desligada: o QR vem do Mercado Pago, sem prometer parcelas.
  assert.match(pix, /: "No Pix, o QR Code aparece na tela do Mercado Pago, depois de revisar o pedido\."/);
  // O cartão fica como hoje.
  assert.ok(
    nota.includes(
      'payment === "card" ? cardInSite ? "Você escolhe as parcelas no próximo passo." : "Você escolhe o número de parcelas na tela do Mercado Pago, depois de revisar o pedido." : pixHere',
    ),
  );
});

test("G433: no celular, a Revisão com o Pix no site diz GERAR PIX; cartão e Pix de fora seguem PAGAR", () => {
  const barra = checkout.slice(checkout.indexOf('"ABRIR NAVEGADOR"'), checkout.indexOf('"CONTINUAR"', checkout.indexOf('"ABRIR NAVEGADOR"')));
  assert.ok(
    barra.includes('step === 4 ? submitting ? pixHere ? "GERANDO..." : "ABRINDO..." : pixHere ? "GERAR PIX" // G433: diz que vem o QR, não que cobra agora : "PAGAR"'),
  );
  // Mesmo tamanho de letra e de recuo: "GERAR PIX" tem as 9 letras de "CONTINUAR", que já cabe a 360.
  assert.equal("GERAR PIX".length, "CONTINUAR".length);
  assert.equal("GERANDO...".length, "ABRINDO...".length);
  // O computador continua com PAGAR COM PIX.
  assert.ok(checkout.includes(': pixHere ? "PAGAR COM PIX" : "PAGAR COM MERCADO PAGO"'));
});
