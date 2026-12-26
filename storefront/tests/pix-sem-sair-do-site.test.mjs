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
  // O computador também diz GERAR PIX (G1098); o cartão no site diz PAGAR COM CARTÃO (G1099);
  // o cartão e o Pix de fora seguem PAGAR COM MERCADO PAGO.
  assert.ok(
    checkout.includes(
      ': pixHere ? "GERAR PIX" // G1098: o mesmo texto da barra do celular (G433) : cardHere ? "PAGAR COM CARTÃO" // G1099: o formulário do cartão abre aqui no site : "PAGAR COM MERCADO PAGO"',
    ),
  );
});

test("G434: /pedido/ usa o topo do checkout (só a marca), sem busca, menu nem carrinho", () => {
  const topo = source("components/chrome/ShopTop.tsx");
  assert.match(topo, /path === "\/checkout" \|\| path\.startsWith\("\/pedido\/"\) \? <CheckoutHeader \/> : <>\{children\}<\/>/);
  // O topo do checkout não tem carrinho nem busca; a marca leva ao início.
  const cabecalho = source("components/chrome/CheckoutHeader.tsx");
  assert.match(cabecalho, /<Link href="\/"/);
  assert.doesNotMatch(cabecalho, /CartButton|useCart|Search|TabBar/);
  // O rodapé fica fora do ShopTop, então segue no pedido.
  const layout = source("app/layout.tsx");
  assert.ok(layout.indexOf("<Footer />") > layout.indexOf("</ShopTop>"));
  // As situações que encerram o pedido têm o próprio botão de saída na tela.
  const pedido = source("components/checkout/OrderStatusView.tsx");
  for (const saida of ["VOLTAR PARA A LOJA", "FAZER PEDIDO NOVO", "CONTINUAR COMPRANDO", "VOLTAR AO CARRINHO", "VOLTAR À LOJA"]) {
    assert.ok(pedido.includes(`label: "${saida}"`), saida);
  }
});

test("G435: no computador os passos do Pix falam em ler o QR com o celular; no celular, os de hoje", () => {
  const painel = source("components/checkout/PixPanel.tsx");
  const lista = painel.slice(painel.indexOf("<ol"), painel.indexOf("</ol>")).replace(/\s+/g, " ");
  const celular = [...lista.matchAll(/<span className="sm:hidden">([^<]+)<\/span>/g)].map((m) => m[1].trim());
  const computador = [...lista.matchAll(/<span className="hidden sm:inline">([^<]+)<\/span>/g)].map((m) => m[1].trim());
  assert.deepEqual(celular, ["Abra o app do seu banco e entre na área Pix.", "Escolha “Pix copia e cola” e cole o código, ou leia o QR Code."]);
  assert.deepEqual(computador, [
    "Abra o app do seu banco no celular e entre na área Pix.",
    "Escolha ler QR Code e aponte a câmera para o QR Code acima. Se você usa o banco no computador, copie o código.",
  ]);
  // Três passos, o do valor igual, sem o recuo a mais no último.
  assert.equal(lista.match(/<li>/g).length, 3);
  assert.match(painel, /\n {8}<li>Confira se o valor é/);
  // A ordem dos blocos não muda: copiar antes do QR.
  assert.ok(painel.indexOf("COPIAR CODIGO PIX") < painel.indexOf("data:image/png"));
});
