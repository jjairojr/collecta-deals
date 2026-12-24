import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 257 B, G791 e G792 (review/design.md, 19/12). Na home, o comentário mostra até 6 linhas
// e a resposta da loja até 4. Quando um deles passa disso, um link leva para /sobre#avaliacoes:
// no máximo 1 por cartão, e "Ver avaliação inteira" ganha de "Ver resposta inteira".
// Em /sobre, comentário e resposta aparecem inteiros, sem corte e sem link.

registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return next("next/link.js", ctx);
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

const lib = await import("../lib/avaliacoes.ts");
const { passaDeLinhas, linkDoCartao } = lib;
const { HomeReviews, AboutReviews } = await import("../components/avaliacoes/StoreReviewsBlock.tsx");
const { createElement } = await import("react");
const { renderToStaticMarkup } = await import("react-dom/server");

const CURTA = "Valeu, Bruno! Já ajustamos a postagem.";
const LONGA = "a".repeat(1000);
const COMENTARIO_LONGO = "b".repeat(1000);

// Cada cartão: [comentário, resposta]. Resposta vazia = sem resposta.
const reviews = (...cards) => ({
  media: 4.8,
  total: cards.length,
  recentes: cards.map(([comentario, resposta], i) => ({
    nota: 5,
    comentario,
    nomeExibido: `Cliente ${i + 1}.`,
    em: `2026-12-1${i + 1}T12:00:00Z`,
    ...(resposta ? { resposta: { texto: resposta, em: `2026-12-1${i + 1}T13:00:00Z` } } : {}),
  })),
});

const home = (...c) => renderToStaticMarkup(createElement(HomeReviews, { reviews: reviews(...c) }));
const sobre = (...c) => renderToStaticMarkup(createElement(AboutReviews, { reviews: reviews(...c) }));

const classes = (html, marca) =>
  [...html.matchAll(/<p class="([^"]*)">/g)].map((m) => m[1].split(" ")).filter((c) => c.includes(marca));
const comentarioP = (html) => classes(html, "text-[15px]");
const respostaP = (html) => classes(html, "text-[#c9c9d1]");
const LINK = /<a class="([^"]*)" href="\/sobre#avaliacoes">(Ver (?:avaliação|resposta) inteira)<span class="sr-only"> de ([^<]*)<\/span><\/a>/g;
const links = (html) => [...html.matchAll(LINK)].map((m) => ({ cls: m[1].split(" "), texto: m[2], nome: m[3] }));

test("passaDeLinhas: casos do design (resposta 4 × 30, comentário 6 × 28)", () => {
  assert.equal(passaDeLinhas(CURTA, 4, 30), false);
  assert.equal(passaDeLinhas("a".repeat(120), 4, 30), false);
  assert.equal(passaDeLinhas("a".repeat(121), 4, 30), true);
  assert.equal(passaDeLinhas(["Oi", "tudo", "bem", "com", "você"].join("\n"), 4, 30), true);
  assert.equal(passaDeLinhas(LONGA, 4, 30), true);
  assert.equal(passaDeLinhas("a".repeat(168), 6, 28), false);
  assert.equal(passaDeLinhas("a".repeat(169), 6, 28), true);
  assert.equal(passaDeLinhas(["1", "2", "3", "4", "5", "6", "7"].join("\n"), 6, 28), true);
});

test("passaDeLinhas: linha vazia conta como 1, e 4 parágrafos curtos cabem em 4", () => {
  assert.equal(passaDeLinhas("a\nb\nc\nd", 4, 30), false);
  assert.equal(passaDeLinhas("a\n\nb\nc\nd", 4, 30), true);
});

test("limites do cartão: 6 linhas no comentário e 4 na resposta, letras por faixa de tela", () => {
  assert.equal(lib.COMENTARIO_LINHAS, 6);
  assert.equal(lib.RESPOSTA_LINHAS, 4);
  assert.deepEqual([...lib.FAIXAS], ["celular", "tablet", "computador"]);
  assert.deepEqual(lib.LETRAS_POR_LINHA, {
    comentario: { celular: 21, tablet: 53, computador: 30 },
    resposta: { celular: 20, tablet: 55, computador: 31 },
  });
});

// Medida do lab (19/12, calib791, quebra real do Chrome, 8 começos de texto diferentes): o menor
// texto que passa do limite no cartão mais estreito de cada faixa. Com o divisor da faixa, esse
// texto (e qualquer maior) tem de ganhar o link: nada fica cortado sem saída.
const MEDIDA_DO_LAB = {
  comentario: { celular: 133, tablet: 341, computador: 197 }, // a 320, 640 e 1024
  resposta: { celular: 87, tablet: 233, computador: 136 },
};

test("letras por linha: o menor texto cortado no lab sempre ganha link, em cada faixa", () => {
  for (const f of lib.FAIXAS) {
    const c = MEDIDA_DO_LAB.comentario[f];
    const r = MEDIDA_DO_LAB.resposta[f];
    assert.equal(linkDoCartao({ comentario: "a".repeat(c) }, f), "avaliacao", `comentário ${c} no ${f}`);
    assert.equal(linkDoCartao({ comentario: "x", resposta: { texto: "a".repeat(r) } }, f), "resposta", `resposta ${r} no ${f}`);
  }
});

// G795: texto TODO EM MAIÚSCULAS no começo de cada faixa (320, 640, 1024). Antes, esses textos
// ficavam cortados sem link: o QA do #345 achou os de cima (lote-257.md, "QA (257 B, #345)",
// divisores.json) e o lab do G795 (valid795) os de baixo, que são ainda mais curtos.
const CAPS = (n) => "CHEGOU TUDO CERTO, BEM EMBALADO E RAPIDO. RECOMENDO MUITO A LOJA! ".repeat(20).slice(0, n);
const CAPS_MEDIDOS = [
  { quem: "QA", faixa: "celular", largura: 320, comentario: 121 },
  { quem: "QA", faixa: "tablet", largura: 640, comentario: 299, resposta: 210 },
  { quem: "QA", faixa: "computador", largura: 1024, comentario: 162, resposta: 107 },
  { quem: "lab", faixa: "celular", largura: 320, comentario: 117, resposta: 68 },
  { quem: "lab", faixa: "tablet", largura: 640, comentario: 291, resposta: 193 },
  { quem: "lab", faixa: "computador", largura: 1024, comentario: 170, resposta: 99 },
];

test("G795: texto em MAIÚSCULAS no começo de cada faixa (320, 640, 1024) ganha o link", () => {
  assert.equal(lib.PESO_MAIUSCULA, 1.4);
  for (const c of CAPS_MEDIDOS) {
    assert.equal(
      linkDoCartao({ comentario: CAPS(c.comentario) }, c.faixa),
      "avaliacao",
      `comentário de ${c.comentario} em maiúsculas a ${c.largura} (${c.quem})`,
    );
    assert.equal(
      linkDoCartao({ comentario: "x", resposta: { texto: CAPS(c.resposta ?? 81) } }, c.faixa),
      "resposta",
      `resposta de ${c.resposta ?? 81} em maiúsculas a ${c.largura} (${c.quem})`,
    );
  }
});

test("G795: o mesmo tamanho em minúsculas não ganha link à toa, e a 1ª letra maiúscula não pesa", () => {
  // 117 letras comuns cabem nas 6 linhas do celular (6 × 21 = 126); em maiúsculas, não.
  assert.equal(linkDoCartao({ comentario: CAPS(117).toLowerCase() }, "celular"), null);
  assert.equal(linkDoCartao({ comentario: CAPS(117) }, "celular"), "avaliacao");
  // Frase normal com maiúscula só no começo: 126 letras ainda cabem.
  assert.equal(linkDoCartao({ comentario: "C" + "a".repeat(125) }, "celular"), null);
});

test("G795: só a palavra gritada pesa (sem minúscula e com 2+ maiúsculas)", () => {
  assert.equal(lib.tamanhoNaLinha("ETB"), 4.2);
  assert.equal(lib.tamanhoNaLinha("PSA 10"), 7.2);
  assert.equal(lib.tamanhoNaLinha("ÓTIMA!"), 8);
  assert.equal(lib.tamanhoNaLinha("A loja"), 6);
  assert.equal(lib.tamanhoNaLinha("WhatsApp e Pokémon"), 18);
  assert.equal(lib.tamanhoNaLinha("TCG's"), 5);
});

// QA do #346 (lote-257.md, "QA (257 B, G795, #346)"): frase comum, com maiúscula no começo e em
// nomes, ganhava link mesmo cabendo inteira. No limite exato de cada faixa, nada de link; com 1
// letra a mais, o link aparece (o limite continua o mesmo da main).
const FRASE_COMUM =
  "A loja respondeu rápido pelo WhatsApp e o Pokémon chegou certinho. Recomendo a Collecta para quem joga em Goiânia. ";
const COMUM = (n) => {
  const t = FRASE_COMUM.repeat(20).slice(0, n);
  return t.endsWith(" ") ? t.slice(0, -1) + "x" : t;
};

test("G795: frase comum (WhatsApp, Pokémon) logo abaixo do limite não ganha link, em cada faixa", () => {
  for (const f of lib.FAIXAS) {
    const com = lib.COMENTARIO_LINHAS * lib.LETRAS_POR_LINHA.comentario[f];
    const resp = lib.RESPOSTA_LINHAS * lib.LETRAS_POR_LINHA.resposta[f];
    assert.equal(COMUM(com).length, com);
    assert.match(COMUM(com), /WhatsApp/);
    assert.equal(linkDoCartao({ comentario: COMUM(com) }, f), null, `comentário comum de ${com} no ${f}`);
    assert.equal(linkDoCartao({ comentario: COMUM(com + 1) }, f), "avaliacao", `comentário comum de ${com + 1} no ${f}`);
    assert.equal(linkDoCartao({ comentario: "x", resposta: { texto: COMUM(resp) } }, f), null, `resposta comum de ${resp} no ${f}`);
    assert.equal(
      linkDoCartao({ comentario: "x", resposta: { texto: COMUM(resp + 1) } }, f),
      "resposta",
      `resposta comum de ${resp + 1} no ${f}`,
    );
  }
});

test("linkDoCartao: bordas de cada faixa e o comentário ganha da resposta", () => {
  // comentário: 6 × 21 = 126 no celular, 6 × 53 = 318 no tablet, 6 × 30 = 180 no computador
  const com = (n) => lib.FAIXAS.map((f) => linkDoCartao({ comentario: "a".repeat(n) }, f));
  assert.deepEqual(com(126), [null, null, null]);
  assert.deepEqual(com(127), ["avaliacao", null, null]);
  assert.deepEqual(com(181), ["avaliacao", null, "avaliacao"]);
  assert.deepEqual(com(319), ["avaliacao", "avaliacao", "avaliacao"]);
  // resposta: 4 × 20 = 80, 4 × 55 = 220, 4 × 31 = 124
  const res = (n) => lib.FAIXAS.map((f) => linkDoCartao({ comentario: "x", resposta: { texto: "a".repeat(n) } }, f));
  assert.deepEqual(res(80), [null, null, null]);
  assert.deepEqual(res(81), ["resposta", null, null]);
  assert.deepEqual(res(125), ["resposta", null, "resposta"]);
  assert.deepEqual(res(221), ["resposta", "resposta", "resposta"]);
  // os dois passam: só o do comentário
  assert.deepEqual(
    lib.FAIXAS.map((f) => linkDoCartao({ comentario: "a".repeat(400), resposta: { texto: LONGA } }, f)),
    ["avaliacao", "avaliacao", "avaliacao"],
  );
});

test("home: o link só aparece nas faixas de tela em que o texto passa", () => {
  const cls = (html) => links(html).map((l) => [l.texto, l.cls.filter((c) => /(^|:)(hidden|inline-flex)$/.test(c)).join(" ")]);
  // 150 letras: passa só no celular (126); no tablet (318) e no computador (180) cabe.
  assert.deepEqual(cls(home(["a".repeat(150), ""])), [["Ver avaliação inteira", "inline-flex sm:hidden"]]);
  // 200 letras: passa no celular e no computador, cabe no tablet (cartão mais largo).
  assert.deepEqual(cls(home(["a".repeat(200), ""])), [["Ver avaliação inteira", "inline-flex sm:hidden lg:inline-flex"]]);
  // 1000: em todas.
  assert.deepEqual(cls(home(["a".repeat(1000), ""])), [["Ver avaliação inteira", "inline-flex"]]);
  // Resposta de 100: só no celular.
  assert.deepEqual(cls(home(["x", "a".repeat(100)])), [["Ver resposta inteira", "inline-flex sm:hidden"]]);
  // Comentário de 150 e resposta de 1000: no celular fica o do comentário; no tablet e no
  // computador o comentário cabe e fica o da resposta. Nunca 2 links na mesma tela.
  assert.deepEqual(cls(home(["a".repeat(150), LONGA])), [
    ["Ver avaliação inteira", "inline-flex sm:hidden"],
    ["Ver resposta inteira", "hidden sm:inline-flex"],
  ]);
});

test("home, resposta de 1000 letras: 4 linhas e o link Ver resposta inteira, 44 px de toque", () => {
  const html = home(["Comentário 1", LONGA]);
  assert.ok(respostaP(html)[0].includes("line-clamp-4"));
  const l = links(html);
  assert.equal(l.length, 1);
  assert.equal(l[0].texto, "Ver resposta inteira");
  assert.equal(l[0].nome, "Cliente 1.");
  for (const c of ["mt-1", "inline-flex", "min-h-11", "items-center", "text-sm", "text-brand-soft", "underline", "underline-offset-4"]) {
    assert.ok(l[0].cls.includes(c), `falta ${c}`);
  }
});

test("home, resposta curta: 4 linhas e sem link", () => {
  const html = home(["Comentário 1", CURTA]);
  assert.ok(respostaP(html)[0].includes("line-clamp-4"));
  assert.equal(links(html).length, 0);
});

test("home, comentário e resposta de 1000: 6 linhas no comentário e só Ver avaliação inteira", () => {
  const html = home([COMENTARIO_LONGO, LONGA]);
  assert.ok(comentarioP(html)[0].includes("line-clamp-6"));
  assert.ok(respostaP(html)[0].includes("line-clamp-4"));
  assert.deepEqual(
    links(html).map((l) => l.texto),
    ["Ver avaliação inteira"],
  );
  // O link fica logo abaixo do comentário, antes da resposta da loja.
  assert.ok(html.indexOf("Ver avaliação inteira") < html.indexOf("RESPOSTA DA COLLECTA"));
});

test("home, comentário de 1000 sem resposta: Ver avaliação inteira", () => {
  const html = home([COMENTARIO_LONGO, ""]);
  assert.deepEqual(
    links(html).map((l) => l.texto),
    ["Ver avaliação inteira"],
  );
});

test("home, comentário curto e resposta de 1000: só Ver resposta inteira", () => {
  const html = home(["Comentário 1", LONGA]);
  assert.deepEqual(
    links(html).map((l) => l.texto),
    ["Ver resposta inteira"],
  );
});

test("home, os dois curtos: nenhum link; sem comentário, nada muda", () => {
  assert.equal(links(home(["Comentário 1", CURTA])).length, 0);
  const sem = home([undefined, ""]);
  assert.equal(links(sem).length, 0);
  assert.match(sem, /Deu a nota sem comentário\./);
});

test("home, longa e curta na mesma linha: só a longa ganha link, cada um com seu nome", () => {
  const html = home(["Comentário 1", LONGA], ["Comentário 2", CURTA], [COMENTARIO_LONGO, CURTA]);
  assert.ok(respostaP(html).every((p) => p.includes("line-clamp-4")));
  assert.ok(comentarioP(html).every((p) => p.includes("line-clamp-6")));
  assert.deepEqual(
    links(html).map((l) => [l.texto, l.nome]),
    [
      ["Ver resposta inteira", "Cliente 1."],
      ["Ver avaliação inteira", "Cliente 3."],
    ],
  );
});

test("/sobre: comentário e resposta de 1000 inteiros, sem corte e sem link", () => {
  const html = sobre([COMENTARIO_LONGO, LONGA], ["Comentário 2", CURTA]);
  assert.equal(comentarioP(html).length, 2);
  assert.equal(respostaP(html).length, 2);
  assert.ok(!html.includes("line-clamp"));
  assert.equal(links(html).length, 0);
  assert.ok(html.includes(COMENTARIO_LONGO));
  assert.ok(html.includes(LONGA));
});

test("o resto da classe do comentário não muda", () => {
  const base = ["mt-3", "text-[15px]", "leading-relaxed", "whitespace-pre-line", "text-white", "[overflow-wrap:anywhere]"];
  for (const html of [home([COMENTARIO_LONGO, ""]), sobre([COMENTARIO_LONGO, ""])]) {
    const [p] = comentarioP(html);
    assert.deepEqual(
      p.filter((c) => c !== "line-clamp-6"),
      base,
    );
  }
});
