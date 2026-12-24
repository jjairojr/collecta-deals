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
  // G244: no computador, a barra só fica escondida com o FINALIZAR COMPRA do Resumo inteiro na tela.
  assert.match(carrinho, /className=\{`barra-fixa [^`]*\$\{payInView \? "lg:hidden" : ""\}`\}/);
  assert.equal(carrinho.match(/trackBeginCheckout\(lines, total\)/g).length, 2, "o da compra e o do WhatsApp");
});

test("a barra só existe com item no carrinho e mostra o mesmo total do Resumo", () => {
  const vazio = carrinho.indexOf("Carrinho vazio");
  const barra = carrinho.indexOf("barra-fixa fixed");
  assert.ok(vazio > 0 && barra > vazio, "a tela do carrinho vazio volta antes da barra");
  assert.match(carrinho.slice(barra), /Total sem o frete[\s\S]*?\{brl\(total\)\}[\s\S]*?no Pix/);
});

// G446: no celular o Resumo fica 1,6 a 2,3 telas abaixo; a barra diz também o total no
// cartão, o mesmo do Resumo, na mesma linha pequena de hoje (a barra não cresce a 360).
test("a barra mostra o total no cartão quando ele é outro, na linha do Pix", () => {
  const barra = carrinho.slice(carrinho.indexOf("barra-fixa fixed"));
  // G1061: a linha só quebra depois de "no Pix ·"; o valor no cartão fica num nowrap.
  const linha = barra.match(
    /<div className="([^"]*)">\s*\{cardTotal !== total \? \(\s*<>\s*(no Pix ·) <span className="whitespace-nowrap">(\{brl\(cardTotal\)\} no cartão)<\/span>\s*<\/>\s*\) : \(\s*"([^"]*)"\s*\)\}\s*<\/div>/,
  );
  assert.ok(linha, "a linha de baixo da barra escolhe entre só Pix e Pix com cartão");
  assert.equal(linha[1], "text-[11px] text-muted", "mesma letra e cor de hoje");
  assert.equal(`${linha[2]} ${linha[3]}`, "no Pix · {brl(cardTotal)} no cartão");
  assert.equal(linha[4], "no Pix", "sem diferença entre Pix e cartão, fica como hoje");
  assert.ok(barra.indexOf("{brl(total)}") < barra.indexOf("{cardTotal !== total"), "o Pix continua em destaque, acima");
  // O mesmo total do Resumo: uma conta só, pelo preço no cartão de cada item.
  assert.equal(carrinho.match(/const cardTotal = /g).length, 1);
  assert.match(carrinho, /const cardTotal = lines\.reduce\(\(s, l\) => s \+ unitPriceFor\(l, "card"\) \* l\.qty, 0\);/);
  assert.match(carrinho, /`sem o frete · no Pix · \$\{brl\(cardTotal\)\} no cartão/);
});

test("a página abre espaço para a barra, e o aviso NO CARRINHO sobe", () => {
  assert.match(ler("app/globals.css"), /body:has\(\.barra-fixa\)/);
  assert.match(ler("components/cart/CartToast.tsx"), /var\(--barra-fixa,0px\)/);
});
