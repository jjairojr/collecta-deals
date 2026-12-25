import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1034: o selo do checkout segue o carrinho (G1029), em letra normal, com acento e sem
// caixa alta. Regra em review/design.md, seção "G1028 + selo do checkout". Só leitura do código.
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const ini = tela.indexOf("{pixHere\n");
const selo = tela.slice(tela.lastIndexOf("<p ", ini), tela.indexOf("</p>", ini) + 4);

test("G1034.1: o selo tem a classe do carrinho e continua só do sm para cima", () => {
  assert.ok(ini > 0, "o selo existe");
  assert.match(selo, /^<p className="mt-3 hidden text-balance text-center text-xs text-muted sm:block">/);
  assert.doesNotMatch(selo, /font-pixel|text-\[8px\]|text-faint/);
});

test("G1034.2: as 3 frases e a 2ª linha, com acento, no mesmo caso de hoje", () => {
  const plano = selo.replace(/\s+/g, " ");
  assert.ok(
    plano.includes(
      '{pixHere ? "O QR Code aparece na próxima tela." : cardInSite && payment === "card" ? "Pagamento seguro pelo Mercado Pago." : "Você vai pagar no site do Mercado Pago."} <br /> Estoque reservado por 2 horas. </p>',
    ),
    plano,
  );
});

test("G1034.3: nada de caixa alta no selo; o prazo segue em 2 horas", () => {
  assert.doesNotMatch(selo, /QR CODE|PROXIMA|PAGAMENTO SEGURO|VOCE|REDIRECIONADO|ESTOQUE RESERVADO/);
  assert.equal(selo.match(/\d+ horas/g)?.join(), "2 horas");
});

test("G1034.4: RESUMO, TOTAL e CUPONS seguem em pixel", () => {
  assert.match(tela, /<h3 className="mb-3 font-pixel text-\[9px\] text-brand-soft">CUPONS<\/h3>/);
  assert.match(tela, /<div className="font-pixel text-\[11px\] text-brand-soft">RESUMO<\/div>/);
  assert.match(tela, /<span className="font-pixel text-\[10px\] text-white">\{(?:shownChosen|chosen) \? "TOTAL" : "TOTAL SEM O FRETE"\}<\/span>/);
});

test("G1034.5: o selo usa text-balance, uma vez, só no <p> do selo", () => {
  // A 1024, sem pagamento no site, "Você vai pagar no site do Mercado Pago." quebrava
  // e deixava "Pago." sozinho na 2ª linha (PRE-LAB-ACEITE-515-qa.md).
  assert.equal(selo.match(/text-balance/g)?.length, 1);
  assert.match(selo.slice(0, selo.indexOf(">")), /\btext-balance\b/);
  assert.match(selo, /<br \/>/, "a 2ª frase segue em linha própria");
});
