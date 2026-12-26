import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 176 (Designer, rodada 13/12 noite, R1 a R5): G566 a G570. Só a tela do checkout e a nota
// da barra; nada muda preço, valor de frete, cupom, regra do grátis nem o que vem marcado.
const regra = await import("../lib/free-shipping.ts");
const checkout = await import("../lib/checkout.ts");
const tela = readFileSync(new URL("../components/checkout/CheckoutView.tsx", import.meta.url), "utf8");
const regraFonte = readFileSync(new URL("../lib/free-shipping.ts", import.meta.url), "utf8");

// Preços em centavos, no Pix: Kit 6 do 30 Anos JP (6 × R$ 55,90) e 1 booster.
const KIT6 = 6 * 5590;
const UM_BOOSTER = 5590;
const MINIMO = 300;

test("G566: abaixo de 640 px o topo encolhe; o h1 segue no HTML e o computador fica igual", () => {
  assert.match(tela, /<h1 className="max-sm:sr-only font-display text-4xl font-bold leading-none text-white sm:text-\[52px\]">\s*Checkout\s*<\/h1>/);
  assert.match(tela, /<div className="mt-3 hidden font-pixel text-\[9px\] text-brand sm:block">PLAYER 1 · 4 PASSOS PARA PAGAR<\/div>/);
  assert.match(tela, /<div className="mt-2 sm:mt-6">\s*<StepIndicator /);
});

test("G567: Kit 6 sem frete escolhido diz frete grátis liberado; 1 booster não fala em grátis", () => {
  assert.equal(regra.checkoutBarUnlockedNote("pix", false, MINIMO, KIT6), "no Pix · frete grátis liberado");
  // Abaixo do mínimo, sem mínimo no servidor, no cartão ou com frete já escolhido: sem a nota.
  assert.equal(regra.checkoutBarUnlockedNote("pix", false, MINIMO, UM_BOOSTER), null);
  assert.equal(regra.checkoutBarUnlockedNote("pix", false, 0, KIT6), null);
  assert.equal(regra.checkoutBarUnlockedNote("card", false, MINIMO, KIT6), null);
  assert.equal(regra.checkoutBarUnlockedNote("pix", true, MINIMO, KIT6), null);
  // A conta é a mesma do carrinho, no limite exato.
  assert.equal(regra.checkoutBarUnlockedNote("pix", false, MINIMO, 30000), "no Pix · frete grátis liberado");
  assert.equal(regra.checkoutBarUnlockedNote("pix", false, MINIMO, 29999), null);
  // 1 booster cai na nota de sempre, sem "grátis"; depois da escolha segue "no Pix · frete grátis".
  assert.doesNotMatch(checkout.checkoutBarNote("pix", 6, true, false), /grátis/);
  assert.equal(checkout.checkoutBarNote("pix", 6, true, true), "no Pix · frete grátis");
  // O texto sai de lib/free-shipping.ts, não de texto solto na tela, e não cita boosters (G548).
  assert.match(regraFonte, /export const FREE_SHIPPING_UNLOCKED = "frete grátis liberado";/);
  assert.doesNotMatch(tela, /frete grátis liberado/);
  assert.doesNotMatch(regra.checkoutBarUnlockedNote("pix", false, MINIMO, KIT6), /booster/i);
  // G789 (lote 256): com a caixa do topo à vista, a barra não repete o "liberado".
  assert.match(
    tela,
    /const barNote =\s*\(topInView \? null : checkoutBarUnlockedNote\(payment, !!chosen, freeShippingMinBRL, pixCents\)\) \?\?\s*checkoutBarNote\(/,
  );
  // O rótulo continua "SEM O FRETE" até escolher.
  assert.match(tela, /\{shownChosen \? "TOTAL" : "SEM O FRETE"\}/);
});

test("Nada vem marcado: frete, forma de envio e novidades seguem sem escolha ao abrir", () => {
  assert.match(tela, /const \[carrierID, setCarrierID\] = useState<number \| null>\(null\);/);
  assert.match(tela, /const \[marketingOptIn, setMarketingOptIn\] = useState\(false\);/);
});

test("G568: a caixa de novidades desmarcada é branca, com a mesma borda e 44 px de toque", () => {
  const caixa = tela.slice(tela.indexOf("aria-checked={marketingOptIn}"), tela.indexOf("{MARKETING_TEXT}"));
  assert.match(caixa, /className="flex min-h-\[44px\] items-center/);
  assert.match(caixa, /sticker flex h-6 w-6 shrink-0/);
  assert.match(caixa, /marketingOptIn \? "bg-brand text-white" : "bg-white"/);
  assert.doesNotMatch(caixa, /bg-outline/);
});

test("G569: na Revisão, e-mail e telefone em linhas separadas, telefone sem quebrar", () => {
  // G1312: o telefone quebra só depois do DDD, e cada parte fica inteira (nowrap).
  assert.match(tela, /<p className="text-muted \[overflow-wrap:anywhere\]">\{buyer\.email\}<\/p>\s*<p className="text-muted">\s*\{phoneParts\(buyer\.phone\)\.map\(\(part, i\) => \(\s*<Fragment key=\{i\}>\s*\{i > 0 && " "\}\s*<span className="whitespace-nowrap">\{part\}<\/span>/);
  assert.doesNotMatch(tela, /\{buyer\.email\} · \{buyer\.phone\}/);
});

test("G570: a reserva de 2 horas fica no bloco Pagamento, só no Pix; a linha de 8 px sai só no celular", () => {
  const bloco = tela.slice(tela.indexOf('<ReviewBlock title="Pagamento"'), tela.indexOf("</ReviewBlock>", tela.indexOf('<ReviewBlock title="Pagamento"')));
  assert.match(
    bloco,
    /"O QR Code e o código copia e cola aparecem na próxima tela, aqui no site\."[\s\S]*\{payment === "pix" && \(\s*<p className="text-muted">Os itens ficam reservados por 2 horas depois que você gera o Pix\.<\/p>/,
  );
  // G1034: a linha segue só do sm para cima, agora em letra normal, como o carrinho.
  assert.match(tela, /<p className="mt-3 hidden text-balance text-center text-xs text-muted sm:block">\s*\{pixHere/);
  assert.match(tela, /<br \/>\s*Estoque reservado por 2 horas\.\s*<\/p>/);
});
