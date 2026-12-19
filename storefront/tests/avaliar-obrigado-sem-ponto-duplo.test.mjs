import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 257 B (#338, achado do QA): a tela "Obrigado pela avaliação!" dizia
// "com o nome Cliente Q.. Se a loja responder". O nome exibido já termina em ponto
// quando vem abreviado, e a frase punha outro.

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const lib = await import("../lib/avaliacoes.ts");

test("nome que já termina em ponto não ganha outro", () => {
  assert.equal(lib.nameSentenceEnd("Cliente Q."), "Cliente Q.");
  assert.equal(lib.nameSentenceEnd("Maria S."), "Maria S.");
  assert.equal(lib.nameSentenceEnd("Maria S. "), "Maria S.");
});

test("nome sem ponto ganha o ponto que fecha a frase", () => {
  assert.equal(lib.nameSentenceEnd("Cliente"), "Cliente.");
  assert.equal(lib.nameSentenceEnd("Maria Souza"), "Maria Souza.");
});

test("a frase montada nunca tem ponto duplo", () => {
  for (const nome of ["Cliente Q.", "Cliente", "Ana B.", "Zé"]) {
    const frase = `Ela já aparece no site com o nome ${lib.nameSentenceEnd(nome)} Se a loja responder`;
    assert.doesNotMatch(frase, /\.\./, nome);
    assert.match(frase, /\. Se a loja responder$/, nome);
  }
});

test("a tela de obrigado usa o fecho, sem ponto fixo depois do nome", () => {
  const src = read("components/avaliacoes/AvaliarView.tsx");
  assert.match(src, /com o nome \{nameSentenceEnd\(form\.nomeExibido\)\} Se a loja responder/);
  assert.doesNotMatch(src, /\{form\.nomeExibido\}\./);
});
