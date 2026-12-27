import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1356 (review/design.md, "G1356, linhas pequenas do carrinho com letra grande"). Com letra 200%
// a 320, "Pokémon · Inglês" (meta) e o vendedor ("COLLECTA OFICIAL") cortavam com "…". No mesmo
// container de 12em da G1355, as 2 linhas quebram em vez de cortar. A 100% a linha passa de 12em
// e o truncate segue valendo. A pré-venda (shipsFrom) já quebrava e não muda.

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const tela = ler("components/cart/CartView.tsx");
const ini = tela.indexOf("<div\n              key={lineKey(l)}");
const fim = tela.indexOf("<BoosterLineNote", ini);
const linha = tela.slice(ini, fim);
const QUEBRA = "@max-[12em]:whitespace-normal @max-[12em]:break-words";

/** A classe do div logo antes de `abre` (o conteúdo da linha). */
const classeDe = (abre) => {
  const m = linha.match(new RegExp(`<div className="([^"]*)">\\s*${abre}`));
  assert.ok(m, `achei a linha de ${abre}`);
  return m[1];
};

test("G1356: o meta e o vendedor quebram com letra grande e cortam a 100% como na #704", () => {
  assert.ok(ini > 0 && fim > ini);
  // A linha do item é o container da G1355.
  assert.match(linha, /sm:gap-\[18px\] @container"/);
  const meta = classeDe("\\{l\\.meta\\}");
  const vendedor = classeDe("\\{l\\.seller\\.toUpperCase\\(\\)\\}");
  assert.equal(meta, `truncate text-xs text-muted ${QUEBRA}`);
  assert.equal(vendedor, `mt-1 truncate font-pixel text-[8px] text-brand-soft ${QUEBRA}`);
});

test("G1356: a quebra só vale com letra grande; a 100% nada muda", () => {
  // Nenhum whitespace-normal ou break-words sem a variante de 12em nas 2 linhas pequenas.
  for (const c of [classeDe("\\{l\\.meta\\}"), classeDe("\\{l\\.seller\\.toUpperCase\\(\\)\\}")]) {
    const semVariante = c.split(/\s+/).filter((k) => !k.startsWith("@max-[12em]:"));
    assert.ok(semVariante.includes("truncate"), c);
    assert.ok(!semVariante.includes("whitespace-normal"), `${c}: whitespace-normal sem variante muda a 100%`);
    assert.ok(!semVariante.includes("break-words"), `${c}: break-words sem variante`);
  }
  // A pré-venda segue sem truncate e sem as classes da G1356.
  assert.match(linha, /<div className="mt-1 text-xs font-bold text-brand">\s*\{preorderLine\(/);
});
