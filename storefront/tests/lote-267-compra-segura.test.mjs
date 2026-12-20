// Lote 267: o bloco "Compra segura" da /sobre (G818) e o trecho do Google sem o menu (G819).
import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { TRUST_FACTS } = await import("../lib/trust.ts");
const le = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const plano = (p) => le(p).replace(/\s+/g, " ");
const sobre = plano("../app/sobre/page.tsx");

test("G818: Compra segura logo depois de Quem somos, antes das avaliações", () => {
  const quem = sobre.indexOf('<Section title="Quem somos">');
  const compra = sobre.indexOf('<Section title="Compra segura">');
  assert.ok(quem > 0 && compra > quem, "depois de Quem somos");
  assert.ok(compra < sobre.indexOf("<AboutReviews"), "antes das avaliações");
  assert.ok(sobre.indexOf('<Section title="Loja física">') > compra);
});

test("G818: as frases são as do carrinho (TRUST_FACTS) e os dados vêm do STORE", () => {
  const bloco = sobre.slice(sobre.indexOf('<Section title="Compra segura">'), sobre.indexOf("<AboutReviews"));
  assert.match(bloco, /<ul className="grid gap-2"> <li> <Fact text=\{TRUST_FACTS\.payment\} \/> <\/li> <li> <Fact text=\{TRUST_FACTS\.shipping\} \/> <\/li> <li> <Fact text=\{TRUST_FACTS\.returns\} \/>\{" "\}/);
  assert.match(bloco, /<Link href="\/politica-de-devolucao" className="text-brand-soft underline-offset-4 hover:underline"> Ver política de devolução <\/Link> \. <\/li>/);
  assert.match(bloco, /<strong className="text-white">Loja física em \{STORE\.city\}<\/strong> e empresa registrada, CNPJ \{STORE\.cnpj\}\. <\/li> <\/ul>/);
  // O destaque vai até a primeira vírgula: cada frase tem uma.
  assert.match(sobre, /const cut = text\.indexOf\(", "\);/);
  for (const k of ["payment", "shipping", "returns"]) {
    assert.ok(TRUST_FACTS[k].indexOf(", ") > 0, k);
  }
  assert.equal(TRUST_FACTS.payment, "Pagamento pelo Mercado Pago, no Pix ou no cartão.");
  assert.equal(TRUST_FACTS.returns, "7 dias para desistir depois de receber, com o valor devolvido.");
  // Nada que só o Jairo pode dizer.
  assert.doesNotMatch(sobre, /nota fiscal|desde \d|desde 20/i);
});

test("G819: faixa, topo e menu ficam fora do trecho do Google (data-nosnippet)", () => {
  const caixa = plano("../components/ui/Container.tsx");
  assert.match(caixa, /data-nosnippet=\{nosnippet \? "" : undefined\}/);
  assert.match(plano("../components/chrome/Header.tsx"), /<header [^>]*> <Container nosnippet className=/);
  assert.match(plano("../components/chrome/TabBar.tsx"), /<nav [^>]*> <Container nosnippet className=/);
  assert.match(plano("../components/promo/DeadlineBar.tsx"), /<div data-faixa data-nosnippet="">\{children\}<\/div>/);
  // O texto da página não leva o atributo: o conteúdo segue no trecho.
  assert.doesNotMatch(sobre, /nosnippet/);
});

test("G819: a descrição da /sobre é a da loja", () => {
  assert.match(
    sobre,
    /description: `A Collecta é uma loja de cartas TCG em \$\{STORE\.city\}: Pokémon, One Piece, Riftbound e mais, com loja física e envio para todo o Brasil\.`/,
  );
});
