import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G549 (lote 171): no navegador do Instagram (390 x 744 de tela útil), o COMPRAR AGORA
// da página do booster começava em y 739 e terminava em 791, fora da primeira tela.
// Medidas no ar (13/12, main 44850ff8), a 390 x 744:
// - faixa de cima, cabeçalho e menu: 226 px (iguais em todas as páginas; aqui não mudam);
// - moldura da foto: 5 px de borda em cima e embaixo (sticker-5);
// - do título até o fim do COMPRAR AGORA: 343 px (título, preço, parcelas, frete, botões);
// - a sombra do botão desce mais 6 px.
const TELA = 744;
const TOPO_FIXO = 226;
const BORDA_DA_MOLDURA = 10;
const DO_TITULO_AO_FIM_DO_BOTAO = 343;
const SOMBRA = 6;

const pagina = readFileSync(new URL("../components/product/SealedDetailView.tsx", import.meta.url), "utf8");
const trilha = readFileSync(new URL("../components/ui/Breadcrumb.tsx", import.meta.url), "utf8");

const px = (tw) => Number(tw) * 4; // escala do Tailwind: 1 = 4 px
const classes = (re) => re.exec(pagina)[1].split(/\s+/);
const celular = (lista) => lista.filter((c) => !/^(sm|md|lg|xl|2xl):/.test(c));
const espaco = (lista, prefixo) => {
  const c = celular(lista).find((x) => new RegExp(`^${prefixo}-[\\d.]+$`).test(x));
  return c ? px(c.split("-").pop()) : 0;
};

function alturaDaFoto(altura) {
  const [, min, vh, max] = /h-\[clamp\((\d+)px,(\d+(?:\.\d+)?)svh,(\d+)px\)\]/.exec(pagina).map(Number);
  return Math.min(max, Math.max(min, Math.round((vh / 100) * altura)));
}

function fimDoComprarAgora(altura) {
  const container = classes(/<Container className="([^"]+)">\s*(?:\{\/\*[\s\S]*?\*\/\}\s*)?<Breadcrumb/);
  const breadcrumbTag = /<Breadcrumb\s+([\s\S]*?)items=/.exec(pagina)[1];
  const trilhaNoCelular = !/className="[^"]*max-lg:hidden/.test(breadcrumbTag);
  const grade = classes(/<div className="([^"]*\bgrid\b[^"]*lg:grid-cols-2[^"]*)">/);
  const moldura = classes(/className="(sticker sticker-5[^"]+)"/);
  let y = TOPO_FIXO + espaco(container, "pt");
  if (trilhaNoCelular) y += 15; // a trilha "POKEMON > SELADOS" tem 15 px no celular
  y += espaco(grade, "mt");
  y += BORDA_DA_MOLDURA + 2 * espaco(moldura, "p") + alturaDaFoto(altura);
  y += espaco(grade, "gap");
  return y + DO_TITULO_AO_FIM_DO_BOTAO + SOMBRA;
}

test("no Instagram a 390 x 744, o COMPRAR AGORA inteiro cabe na primeira tela", () => {
  const fim = fimDoComprarAgora(TELA);
  assert.ok(fim <= TELA, `o botão termina em y ${fim}, depois dos ${TELA} px da tela`);
});

test("a foto continua com no máximo 220 px no celular e pode ser aberta", () => {
  for (const altura of [640, 664, 744, 844, 932]) assert.ok(alturaDaFoto(altura) <= 220, String(altura));
  assert.ok(alturaDaFoto(TELA) >= 100, "a foto não fica menor que 100 px");
  assert.match(pagina, /aria-label=\{`Ver a foto inteira de \$\{item\.name\}`\}/);
});

test("no computador, a trilha, a foto e a grade não mudam", () => {
  assert.match(pagina, /lg:aspect-\[5\/7\] lg:h-auto/);
  assert.match(pagina, /sticker sticker-5 rounded-\[18px\] bg-brand-soft p-2 lg:p-\[26px\]/);
  assert.match(pagina, /grid gap-3 lg:mt-6 lg:grid-cols-2 lg:gap-10/);
  // A trilha só some abaixo de 1024 px; a classe vem de fora e o componente a aceita.
  assert.match(pagina, /<Breadcrumb\s+className="max-lg:hidden"/);
  assert.match(trilha, /className\?: string/);
});
