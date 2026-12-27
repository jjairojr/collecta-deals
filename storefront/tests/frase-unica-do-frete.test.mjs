import "./hooks.mjs";
import { a100 } from "./letra-grande.mjs";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

// Lote 167 (CEO, G547; Designer, design.md "Lote 167: frase única do frete"): o site diz o frete
// grátis com uma frase só, "Frete grátis na opção mais barata em compras a partir de R$ 300 (valor
// no Pix).", e, onde ela não cabe (selo da home, linha embaixo do preço), com a curta "Frete
// grátis a partir de R$ 300 (valor no Pix)" (CEO, 13/12). Nenhum texto do frete cita boosters (G548). O checkout
// mantém as linhas de estado (item 19).
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return next("next/link.js", ctx);
    }
    if (spec === "next/image") {
      return { url: "data:text/javascript,export default () => null", shortCircuit: true };
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const regra = await import("../lib/free-shipping.ts");
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const { default: FreeShippingNote } = await import("../components/product/FreeShippingNote.tsx");
const { default: ShippingFacts } = await import("../components/ui/ShippingFacts.tsx");
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const texto = (html) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/[ \t\r\n]+/g, " ").trim();

const INTEIRA = "Frete grátis na opção mais barata em compras a partir de R$\u00a0300 (valor no Pix).";
const CURTA = "Frete grátis a partir de R$\u00a0300 (valor no Pix)";

test("duas frases: a inteira e a curta, com o mínimo do servidor", () => {
  assert.equal(regra.freeShippingRule(300), INTEIRA);
  assert.equal(regra.freeShippingShort(300), CURTA);
  assert.equal(regra.freeShippingRule(450), "Frete grátis na opção mais barata em compras a partir de R$\u00a0450 (valor no Pix).");
  assert.match(regra.freeShippingShort(299.9), /^Frete grátis a partir de R\$\s299,90 \(valor no Pix\)$/);
  // A curta mora num lugar fácil de trocar: o fim dela é uma constante só.
  assert.equal(regra.FREE_SHIPPING_SHORT_TAIL, "(valor no Pix)");
  // Sem mínimo no servidor, o selo e a linha somem.
  assert.equal(regra.freeShippingBanner(0), null);
  assert.equal(regra.productFreeShippingLine(0), null);
  assert.equal(regra.freeShippingBanner(300), CURTA);
  assert.equal(regra.productFreeShippingLine(300), CURTA);
  // As seis antigas viraram duas.
  assert.equal(regra.freeShippingSentence, undefined);
  assert.equal(regra.freeShippingProductSentence, undefined);
  // A faixa do topo fica como está (item 23).
  assert.equal(regra.freeShippingBarNote(300), "FRETE GRATIS A PARTIR DE R$\u00a0300 (VALOR NO PIX)");
});

test("caixa Entrega do produto: a frase inteira, sem o Tem, e as outras opções pagas", () => {
  const html = renderToStaticMarkup(createElement(FreeShippingNote, { minBRL: 300 }));
  assert.ok(texto(html).includes(`${INTEIRA} As outras opções de envio continuam pagas.`), texto(html));
  assert.doesNotMatch(texto(html), /Tem frete|booster/i);
  assert.doesNotMatch(texto(renderToStaticMarkup(createElement(FreeShippingNote, { minBRL: 0 }))), /grátis na opção/);
});

test("FAQ da carta: a frase inteira depois do texto fixo", () => {
  const carta = le("app/carta/[slug]/page.tsx");
  // G1352: o texto saiu da página para lib/single-faq.ts (singleFaq), que o llms-full também lê.
  assert.match(carta, /singleFaq\(item\.gameLabel, item\.condition, freeShippingMinBRL\)/);
  // G1360: a frase muda na carta graduada (SHIPPING_GRADED), e as duas acabam no mesmo ponto antes
  // da regra do frete grátis.
  const faq = le("lib/single-faq.ts");
  assert.match(
    faq,
    /\$\{graded \? SHIPPING_GRADED : SHIPPING_SINGLE\}\$\{freeShippingMinBRL > 0 \? ` \$\{freeShippingRule\(freeShippingMinBRL\)\}` : ""\}/,
  );
  for (const nome of ["SHIPPING_SINGLE", "SHIPPING_GRADED"]) {
    assert.match(faq, new RegExp(`const ${nome} =\\s*"[^"]*Em Goiânia você pode retirar na loja sem frete\\.";`), nome);
  }
  assert.doesNotMatch(carta, /Tem \{/);
});

test("faixa de fatos das listas: a regra curta com a opção mais barata, sem ponto no meio", () => {
  const html = texto(renderToStaticMarkup(createElement(ShippingFacts, { freeShippingMinBRL: 300 })));
  assert.ok(
    html.startsWith("Frete calculado pelo CEP no checkout · Frete grátis na opção mais barata a partir de R$\u00a0300 (valor no Pix) · Postagem"),
    html,
  );
  assert.doesNotMatch(texto(renderToStaticMarkup(createElement(ShippingFacts, { freeShippingMinBRL: 0 }))), /grátis na opção/);
});

test("/frete: a frase inteira em negrito, sem o bloco dos boosters", () => {
  const pagina = le("app/frete/page.tsx");
  assert.match(pagina, /<strong>\{freeShippingRule\(freeShippingMinBRL\)\}<\/strong> Vale para todo o Brasil: no checkout,/);
  assert.match(pagina, /As outras opções de envio continuam pagas\. O\s+valor conta o preço dos produtos no Pix, também quando você paga no cartão, sem o frete\./);
  assert.doesNotMatch(pagina, /booster|sem limite de valor|seja qual for/i);
});

test("carrinho: a letra miúda e o aviso do envelope com a frase inteira; os estados ficam", () => {
  const tela = le("components/cart/CartView.tsx");
  assert.match(tela, /\{ENVELOPE_NOTE\}<\/p>\s*<p className="mt-2 text-\[11px\] text-muted">\s*\{freeShippingRule\(minBRL\)\}\s*<\/p>/);
  assert.match(tela, /<p className="mt-2 text-\[11px\] text-muted">\s*\{freeShippingRule\(minBRL\)\} As outras opções de envio continuam pagas\.\s*<\/p>/);
  // Estado do Resumo e da barra: ficam (itens 15 e 16).
  assert.match(tela, /`Frete grátis liberado \$\{FREE_OPTION\}\.` : `Faltam \$\{missing\} para o frete grátis\.`/);
  // A caixa dormente dos boosters (BoosterProgress) fica para o G557: só aparece com a regra ligada.
});

test("Google: a descrição do frete começa pela frase inteira", async () => {
  const { shippingService } = await import("../lib/seo.ts");
  const s = shippingService(300);
  assert.equal(s.name, "Frete grátis");
  assert.ok(s.description.startsWith(INTEIRA), s.description);
  assert.equal(shippingService(0), undefined);
});

test("nenhuma das telas da regra cita boosters nem as frases antigas", () => {
  const telas = [
    "app/frete/page.tsx",
    "app/llms-full.txt/route.ts",
    "components/ui/ShippingFacts.tsx",
    "lib/llms.ts",
    "lib/seo.ts",
    "lib/sealed-faq.ts",
  ];
  for (const f of telas) {
    const s = le(f);
    // "booster box" é nome de produto; o que não pode é a regra: contagem de boosters ou o código dela.
    assert.doesNotMatch(s, /\d+\s*boosters|leve \d|\bboosters? (avulsos|em kit)|boosterDeal|boosterQty|boosterMissing/i, f);
    assert.doesNotMatch(s, /freeShippingSentence|freeShippingProductSentence|para todo o Brasil em compras|em produtos, pelo preço no Pix/, f);
  }
  // A carta fala de booster só na condição NM ("como saiu do booster"), não no frete.
  assert.doesNotMatch(le("app/carta/[slug]/page.tsx"), /freeShippingSentence|Tem \{|boosterQty/);
  // A letra miúda do Resumo e o aviso do envelope também não dizem mais a frase antiga.
  assert.doesNotMatch(le("components/cart/CartView.tsx"), /O frete grátis vale para compras|Para todo o Brasil, em compras/);
});

test("checkout: barra em dois andares abaixo de 360px ou com ABRIR NAVEGADOR, sem tapar o rodapé (item 11)", () => {
  // G1307: a 100%, sem as classes de letra grande.
  const tela = a100(le("components/checkout/CheckoutView.tsx"));
  assert.match(tela, /const barTwoFloors = cardOutside && step >= STEP_PAYMENT;/);
  assert.match(tela, /data-barra-andares=\{barTwoFloors \? "2" : undefined\}/);
  assert.match(tela, /floors\("flex-wrap", "max-\[359px\]:flex-wrap"\)/);
  assert.match(tela, /floors\("order-first basis-full min-h-11", "min-h-12 max-\[359px\]:order-first max-\[359px\]:basis-full max-\[359px\]:min-h-11"\)/);
  // A barra abre o espaço dela no fim da página, como no carrinho e no selado.
  assert.match(tela, /className=\{`barra-fixa barra-checkout \$\{barTwoFloors \? "barra-fixa-dois " : ""\}fixed inset-x-0 bottom-0/);
  const css = le("app/globals.css");
  assert.match(css, /body:has\(\.barra-fixa-dois\) \{\s*--barra-fixa-linha: 52px;/);
  assert.match(css, /@media \(max-width: 359\.98px\) \{\s*body:has\(\.barra-checkout\) \{\s*--barra-fixa-linha: 52px;/);
  // O preço do card de pagamento desce para baixo do texto a 320, sem passar da borda.
  const passos = le("components/checkout/steps.tsx");
  assert.match(passos, /max-\[399px\]:flex-wrap/);
  // G1363: com letra grande (cartão abaixo de 12em) o preço perde o recuo de 36px.
  assert.match(passos, /data-preco-escolha className="flex shrink-0 flex-col items-end max-\[399px\]:basis-full max-\[399px\]:items-start max-\[399px\]:pl-9 @max-\[12em\]:pl-0"/);
});

// Lote 167, QA nota 1 (Lead, 13/12): "R$" e o valor ficam juntos na quebra de linha. Os dois ramos
// de freeShippingMinLabel usam o espaço que não quebra (U+00A0); o brl() geral não muda.
test("o mínimo do frete grátis junta R$ e o valor com espaço que não quebra", async () => {
  const { brl } = await import("../lib/format.ts");
  assert.equal(regra.freeShippingMinLabel(300), "R$\u00a0300");
  assert.equal(regra.freeShippingMinLabel(299.9), "R$\u00a0299,90");
  assert.equal(brl(29990), "R$ 299,90");
});
