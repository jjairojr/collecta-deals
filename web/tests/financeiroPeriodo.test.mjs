import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

// G1410: no Financeiro, os 4 botões do seletor de período (3 meses, 6 meses, 12 meses, Tudo)
// somam 307 px e só cabem numa linha a partir de 380 px de tela. Abaixo disso o ToggleGroup
// rolava por dentro, sem pista, e o "Tudo" ficava escondido (320 e 360 a 100%, e com zoom 200%).
// Agora, só no Financeiro e só por className: grade 2×2 abaixo de 380 px e 1 coluna com px-2
// abaixo de 260 px. De 380 px para cima, igual à main. O "Maiores lucros | Maiores prejuízos"
// (259 px) rolava a 320: abaixo de 329 px vira 1 coluna, e abaixo de 260 px o texto quebra.
// Nos dois, gap-0.5 entre as linhas e overflow-visible para o anel de foco (Designer).
// A medida no navegador fica no relatório.
const dir = new URL("../src/components/", import.meta.url);
const read = (name) => readFileSync(new URL(name, dir), "utf8");
const financeiro = read("FinanceiroPage.tsx");
const toggle = read("ui/toggle-group.tsx");

const GRADE =
  "max-[379px]:grid max-[379px]:grid-cols-2 max-[379px]:gap-0.5 max-[379px]:overflow-visible max-[379px]:rounded-[14px]! max-[259px]:grid-cols-1 max-[259px]:[&>button]:px-2";

const grade = () => {
  const m = financeiro.match(/const TOGGLE_EM_GRADE =\s*"([^"]*)";/);
  assert.ok(m, "falta TOGGLE_EM_GRADE no FinanceiroPage");
  return m[1];
};

test("seletor de período: a grade tem exatamente as classes aprovadas", () => {
  assert.equal(grade(), GRADE);
});

test("seletor de período: 2×2 abaixo de 380 px, 1 coluna e px-2 abaixo de 260 px", () => {
  const list = grade().split(/\s+/);
  for (const c of ["max-[379px]:grid", "max-[379px]:grid-cols-2", "max-[379px]:gap-0.5", "max-[379px]:overflow-visible", "max-[259px]:grid-cols-1", "max-[259px]:[&>button]:px-2"]) {
    assert.ok(list.includes(c), `falta ${c}`);
  }
  // O .pill (theme.css) fica fora das camadas: sem o `!` o canto segue 999px.
  assert.ok(list.includes("max-[379px]:rounded-[14px]!"), "falta o rounded-[14px]! abaixo de 380 px");
});

test("seletor de período: nada muda de 380 px para cima", () => {
  for (const c of grade().split(/\s+/)) {
    assert.match(c, /^max-\[(379|259)px\]:/, `${c} valeria em toda largura`);
  }
});

test("seletor de período: o ToggleGroup do Financeiro usa a grade", () => {
  const at = financeiro.indexOf("options={PRESETS}");
  assert.ok(at >= 0, "não achei o seletor de período");
  const tag = financeiro.slice(financeiro.lastIndexOf("<ToggleGroup", at), financeiro.indexOf("/>", at));
  assert.match(tag, /className=\{TOGGLE_EM_GRADE\}/);
});

test("as outras páginas não mudam: o ToggleGroup comum segue igual e só o Financeiro usa a grade", () => {
  assert.match(toggle, /"pill pill-sm inline-flex max-w-full overflow-x-auto bg-raised p-0\.5"/);
  assert.match(toggle, /"shrink-0 whitespace-nowrap rounded-full border-2 px-3 py-1 text-xs font-bold transition-colors"/);
  const outros = readdirSync(dir).filter((f) => f.endsWith(".tsx") && f !== "FinanceiroPage.tsx");
  for (const f of outros) {
    const src = read(f);
    assert.ok(!/TOGGLE_EM_GRADE|RANKING_EM_COLUNA|max-\[(379|329)px\]:/.test(src), `${f} não devia mudar`);
  }
});

const RANKING =
  "max-[329px]:grid max-[329px]:grid-cols-1 max-[329px]:gap-0.5 max-[329px]:overflow-visible max-[329px]:rounded-[14px]! max-[259px]:[&>button]:px-2 max-[259px]:[&>button]:whitespace-normal";

const ranking = () => {
  const m = financeiro.match(/const RANKING_EM_COLUNA =\s*"([^"]*)";/);
  assert.ok(m, "falta RANKING_EM_COLUNA no FinanceiroPage");
  return m[1];
};

test("seletor de ranking: 1 coluna abaixo de 329 px, texto quebra abaixo de 260 px", () => {
  assert.equal(ranking(), RANKING);
  // Designer: as linhas não se encostam (gap-0.5) e o anel de foco não é cortado.
  for (const c of ["max-[329px]:gap-0.5", "max-[329px]:overflow-visible"]) {
    assert.ok(ranking().split(/\s+/).includes(c), `falta ${c}`);
  }
  for (const c of ranking().split(/\s+/)) {
    assert.match(c, /^max-\[(329|259)px\]:/, `${c} valeria em toda largura`);
  }
});

test("seletor de ranking: o ToggleGroup do Vendas item a item usa a coluna", () => {
  const at = financeiro.indexOf("options={RANK_ORDER}");
  assert.ok(at >= 0, "não achei o seletor de ranking");
  const tag = financeiro.slice(financeiro.lastIndexOf("<ToggleGroup", at), financeiro.indexOf("/>", at));
  assert.match(tag, /className=\{RANKING_EM_COLUNA\}/);
});

// G1410 (Designer): o aviso das vendas sem data não usa travessão; são 2 frases.
test("aviso das vendas sem data: 2 frases, sem travessão", () => {
  const ini = financeiro.indexOf("{undated.length > 0 && (");
  assert.ok(ini >= 0, "não achei o aviso das vendas sem data");
  const bloco = financeiro.slice(ini, financeiro.indexOf("</p>", ini)).replace(/\s+/g, " ");
  assert.ok(bloco.includes("fora de qualquer período. Preencha a data na aba Vendas para entrar na conta."), "frase do aviso mudou");
  assert.ok(!bloco.includes("—"), "o aviso voltou a ter travessão");
});
