import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1344 (design.md "#655 · junção 902292cb81f3"): o link da linha pacote/caixa da G1198 tinha 18 px de
// toque. Agora tem 44, com a folga em linha: 8 px em cima e 18 embaixo, sobre os 18 da letra.
// Medido no preview (review/screens/g1344/): desenho igual em pixels, e o link da devolução acima
// não perde toque. Com 12 em cima, ele perdia; com inline-block, a linha do pacote quebrava em outro lugar.
const view = readFileSync(new URL("../components/product/SealedDetailView.tsx", import.meta.url), "utf8");
const semComentario = view.replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

function linkDoPacote() {
  const tags = semComentario.match(/<Link href=\{otherPack\.href\}[^>]*>/g) ?? [];
  assert.equal(tags.length, 1, "um link só para o pacote/caixa");
  return tags[0];
}
const classes = () => linkDoPacote().match(/className="([^"]*)"/)[1].split(/\s+/);

test("G1344.1 o link pacote/caixa tem a folga de toque: relative, 8 px em cima e 18 embaixo", () => {
  const c = classes();
  for (const k of ["relative", "pt-2", "pb-[18px]"]) assert.ok(c.includes(k), `falta ${k}: ${c.join(" ")}`);
});

test("G1344.2 o desenho não muda: o link fica em linha, sem margem e sem folga em cima maior que 8", () => {
  const c = classes();
  for (const k of c) {
    assert.doesNotMatch(k, /^(inline-block|block|flex|inline-flex)$/, `${k} tira o link da linha`);
    assert.doesNotMatch(k, /^-?m[ytb]?-/, `${k} mexe na margem`);
    assert.doesNotMatch(k, /^p[yt]-(?!2$)/, `${k}: em cima, mais de 8 px cobre o link da devolução`);
  }
  for (const k of ["text-white", "underline", "underline-offset-2"]) assert.ok(c.includes(k), `falta ${k}`);
});

test("G1344.3 o destino e o texto do link não mudam", () => {
  assert.match(linkDoPacote(), /^<Link href=\{otherPack\.href\} /);
  assert.match(
    semComentario,
    /<Link href=\{otherPack\.href\}[^>]*>\s*\{otherPack\.name\}, <strong>\{brl\(otherPack\.price\)\}<\/strong> no Pix ›\s*<\/Link>/,
  );
});
