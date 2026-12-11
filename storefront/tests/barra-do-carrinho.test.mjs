import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const carrinho = ler("components/cart/CartView.tsx");

// O clique em si e a trava de "uma vez só" estão em medicao.test.mjs; aqui fica que os
// dois botões chamam o mesmo evento e que só um aparece em cada largura.
test("barra do carrinho e botão do Resumo: mesmo evento, um de cada vez na tela", () => {
  const links = carrinho.match(/<Link\s+href="\/checkout"[\s\S]*?<\/Link>/g);
  assert.equal(links.length, 2);
  for (const link of links) {
    assert.match(link, /onClick=\{startCheckout\}/);
  }
  const [resumo, barra] = links;
  assert.match(resumo, /\bhidden\b[^"]*\blg:block\b/);
  assert.match(barra, /FINALIZAR\s*<\/Link>/);
  assert.match(carrinho, /className="barra-fixa [^"]*\blg:hidden\b/);
  assert.equal(carrinho.match(/trackBeginCheckout\(lines, total\)/g).length, 2, "o da compra e o do WhatsApp");
});

test("a barra só existe com item no carrinho e mostra o mesmo total do Resumo", () => {
  const vazio = carrinho.indexOf("Carrinho vazio");
  const barra = carrinho.indexOf("barra-fixa fixed");
  assert.ok(vazio > 0 && barra > vazio, "a tela do carrinho vazio volta antes da barra");
  assert.match(carrinho.slice(barra), /Total sem o frete[\s\S]*?\{brl\(total\)\}[\s\S]*?no Pix/);
});

test("a página abre espaço para a barra, e o aviso NO CARRINHO sobe", () => {
  assert.match(ler("app/globals.css"), /body:has\(\.barra-fixa\)/);
  assert.match(ler("components/cart/CartToast.tsx"), /var\(--barra-fixa,0px\)/);
});
