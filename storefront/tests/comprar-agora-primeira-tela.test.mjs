import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G549 (lote 171): no navegador do Instagram (390 x 744 de tela útil), o COMPRAR AGORA
// da página do booster começava em y 739 e terminava em 791, fora da primeira tela.
// G662 (lote 204): com a barra do Safari à vista, o iPhone mostra só 699 px da página, e o
// botão ainda saía cortado por 31 px. A conta vale para as duas telas.
// Medidas do booster japonês de 30 anos a 390 de largura (15/12, com "em 6x ... sem juros"):
// - faixa de cima, cabeçalho e menu: 226 px (iguais em todas as páginas; aqui não mudam);
// - do título até o fim do COMPRAR AGORA, só o que não é respiro: 284 px (título em 2 linhas,
//   "de ... por", parcelas, faixa do frete com a margem dela, os 2 botões e os 12 px entre eles);
// - a linha do preço: 33 px com o espaço de linha de sempre, 22 px com leading-none;
// - a sombra do botão desce mais 6 px.
// Os respiros e a moldura são lidos das classes: afrouxar qualquer um conta aqui.
const INSTAGRAM = 744;
const SAFARI = 699;
const TOPO_FIXO = 226;
const DO_TITULO_AO_FIM_DO_BOTAO = 284;
const LINHA_DO_PRECO = 33;
const LINHA_DO_PRECO_JUSTA = 22;
const SOMBRA = 6;

const pagina = readFileSync(new URL("../components/product/SealedDetailView.tsx", import.meta.url), "utf8");
const trilha = readFileSync(new URL("../components/ui/Breadcrumb.tsx", import.meta.url), "utf8");

const px = (tw) => Number(tw) * 4; // escala do Tailwind: 1 = 4 px
const classes = (re) => re.exec(pagina)[1].split(/\s+/);
const celular = (lista) => lista.filter((c) => !/^(sm|md|lg|xl|2xl):/.test(c));
// A classe "max-lg:" vale no celular por cima da classe sem prefixo.
const espaco = (lista, prefixo) => {
  const acha = (antes) => celular(lista).find((x) => new RegExp(`^${antes}${prefixo}-[\\d.]+$`).test(x));
  const c = acha("max-lg:") ?? acha("");
  return c ? px(c.split("-").pop()) : 0;
};
const bordaDaMoldura = (lista) => {
  const c = lista.map((x) => /^max-lg:border-\[(\d+)px\]!$/.exec(x)).find(Boolean);
  return c ? Number(c[1]) : 5; // sticker-5
};

const MOLDURA = /className="(sticker sticker-5[^"]+)"/;
const PROMOCAO = /\{wasPrice !== undefined && \(promoLabel \|\| !kit\) && \(\s*<div className="([^"]+)"/;
const PRECO = /<div className="([^"]*\bitems-baseline\b[^"]*)">\s*<span className="font-pixel text-\[22px\]/;
const PARCELAS = /\{cardPrice !== undefined && \(\s*<p className="([^"]+)"/;
const KIT = /\{kit && \(\s*<p className="([^"]+)"/;
const QUANTIDADE = /<div className=\{`([^`$]+)\$\{notice \? "([^"]*)" : "([^"]*)"\}`\}>\s*<Stepper/;

function alturaDaFoto(altura) {
  const [, min, vh, max] = /h-\[clamp\((\d+)px,(\d+(?:\.\d+)?)svh,(\d+)px\)\]/.exec(pagina).map(Number);
  return Math.min(max, Math.max(min, Math.round((vh / 100) * altura)));
}

function fimDoComprarAgora(altura) {
  const container = classes(/<Container className="([^"]+)">\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<Breadcrumb/);
  const breadcrumbTag = /<Breadcrumb\s+([\s\S]*?)items=/.exec(pagina)[1];
  const trilhaNoCelular = !/className="[^"]*max-lg:hidden/.test(breadcrumbTag);
  const grade = classes(/<div className="([^"]*\bgrid\b[^"]*lg:grid-cols-2[^"]*)">/);
  const moldura = classes(MOLDURA);
  let y = TOPO_FIXO + espaco(container, "pt");
  if (trilhaNoCelular) y += 15; // a trilha "POKEMON > SELADOS" tem 15 px no celular
  y += espaco(grade, "mt");
  y += 2 * bordaDaMoldura(moldura) + 2 * espaco(moldura, "p") + alturaDaFoto(altura);
  y += espaco(grade, "gap");
  y += espaco(classes(PROMOCAO), "mb");
  y += classes(PRECO).includes("max-lg:leading-none") ? LINHA_DO_PRECO_JUSTA : LINHA_DO_PRECO;
  y += espaco(classes(PARCELAS), "mt") + espaco(classes(QUANTIDADE), "mt");
  return y + DO_TITULO_AO_FIM_DO_BOTAO + SOMBRA;
}

for (const [onde, tela] of [["Instagram", INSTAGRAM], ["Safari do iPhone", SAFARI]]) {
  test(`no ${onde} a 390 x ${tela}, o COMPRAR AGORA inteiro cabe na primeira tela`, () => {
    const fim = fimDoComprarAgora(tela);
    assert.ok(fim <= tela, `o botão termina em y ${fim}, depois dos ${tela} px da tela`);
  });
}

test("a foto continua com no máximo 220 px no celular e pode ser aberta", () => {
  for (const altura of [640, 664, 699, 744, 844, 932]) assert.ok(alturaDaFoto(altura) <= 220, String(altura));
  assert.ok(alturaDaFoto(SAFARI) >= 100, "a foto não fica menor que 100 px");
  assert.match(pagina, /aria-label=\{`Ver a foto inteira de \$\{item\.name\}`\}/);
});

test("no computador, a trilha, a foto e a grade não mudam", () => {
  assert.match(pagina, /lg:aspect-\[5\/7\] lg:h-auto/);
  assert.match(pagina, /sticker sticker-5 rounded-\[18px\] bg-brand-soft p-1 max-lg:border-\[3px\]! lg:p-\[26px\]/);
  assert.match(pagina, /grid gap-3 lg:mt-6 lg:grid-cols-2 lg:gap-10/);
  // A trilha só some abaixo de 1024 px; a classe vem de fora e o componente a aceita.
  assert.match(pagina, /<Breadcrumb\s+className="max-lg:hidden"/);
  assert.match(trilha, /className\?: string/);
});

test("no computador, o respiro de cima, o preço, as parcelas e os botões não mudam (G662)", () => {
  // O que cada linha tem no computador: a classe "lg:" ou, sem ela, a classe sem prefixo.
  const computador = (lista) => lista.filter((c) => c && !c.startsWith("max-lg:"));
  assert.match(pagina, /<Container className="pb-9 pt-2 lg:pt-9">/);
  // A linha do preço, as parcelas e o "Kit com N unidades" são as de antes.
  assert.deepEqual(computador(classes(PRECO)), ["flex", "flex-wrap", "items-baseline", "gap-x-3", "gap-y-1"]);
  assert.match(pagina, /font-pixel text-\[22px\] text-brand sm:text-\[32px\]/);
  for (const linha of [PARCELAS, KIT]) {
    assert.deepEqual(computador(classes(linha)), ["mt-2", "text-sm", "text-muted"]);
    assert.ok(classes(linha).includes("max-lg:mt-1"), "as duas linhas encolhem no celular");
  }
  assert.deepEqual(computador(classes(PROMOCAO)), [], "o bloco da promoção só tem classe do celular");
  // Os botões: 14 px com aviso do produto, 20 px sem, como sempre.
  const [, , comAviso, semAviso] = QUANTIDADE.exec(pagina);
  assert.deepEqual([comAviso, semAviso], ["lg:mt-3.5", "lg:mt-5"]);
});
