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
const { passaDeLinhas } = lib;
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

test("limites do cartão: 6 linhas no comentário e 4 na resposta", () => {
  assert.equal(lib.COMENTARIO_LINHAS, 6);
  assert.equal(lib.RESPOSTA_LINHAS, 4);
  // As letras por linha saem da medida no lab (G791); o comentário (15 px) cabe menos que a resposta (14 px).
  assert.ok(lib.COMENTARIO_LETRAS_POR_LINHA > 0 && lib.COMENTARIO_LETRAS_POR_LINHA <= lib.RESPOSTA_LETRAS_POR_LINHA);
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
