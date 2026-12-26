import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1328 (Designer, G1319 adendo "390 e 200%"): na página do selado, com letra grande, o
// ADICIONAR passava da borda do botão azul. Com @max-[17em] o botão desce para uma linha só
// dele e cresce com a letra. A 100% o bloco é o da main f42f1941, sem as classes de letra grande.

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
/** O bloco sem o @container e sem as classes @max-[…]: o que vale a 100%. */
const a100 = (s) => s.replace(/ ?@container(?![\w-])| ?@max-\[[^\]]+\]:[^\s"'`]+/g, "");
const junta = (s) => s.replace(/\s+/g, " ").trim();

test("G1328: o ADICIONAR da página do selado a 100% é o da main; com letra grande desce e cresce", () => {
  const pagina = ler("components/product/SealedDetailView.tsx");
  const ini = pagina.indexOf("<div className={`mt-3.5 ");
  const fim = pagina.indexOf("<button\n                ref={barBuyNow ? pageButton");
  assert.ok(ini > 0 && fim > ini);
  const bloco = pagina.slice(ini, fim);
  // Bloco da main, com o flex passado para um div por dentro (o @container de fora não vale a 100%).
  const main = junta(`<div className={\`mt-3.5 flex items-stretch gap-3 lg:flex-wrap \${notice ? "" : "lg:mt-5"}\`}>
                <Stepper value={qty} onChange={setQty} max={lineCap(maxQty)} touch />
                <button
                  ref={barBuyNow ? undefined : pageButton}
                  type="button"
                  onClick={() => addToCart()}
                  aria-label={preorder ? "Garantir pré-venda" : "Adicionar ao carrinho"}
                  aria-describedby={notice ? SEALED_NOTICE_ID : undefined}
                  className="arcade-press sticker h-[52px] min-w-0 flex-1 rounded-[10px] bg-royal px-2 font-pixel text-[11px] text-white lg:h-auto lg:min-w-[220px] lg:px-6 lg:py-3.5"
                  style={{ ["--sh" as string]: "6px" }}
                >
                  {preorder ? "GARANTIR" : "ADICIONAR"}
                  <span className="max-lg:hidden">{preorder ? " PRE-VENDA" : " AO CARRINHO"}</span>
                </button>
              </div>`)
    .replace(
      'mt-3.5 flex items-stretch gap-3 lg:flex-wrap ${notice ? "" : "lg:mt-5"}`}>',
      'mt-3.5 ${notice ? "" : "lg:mt-5"}`}> <div className="flex items-stretch gap-3 lg:flex-wrap">',
    )
    .concat(" </div>");
  assert.equal(junta(a100(bloco)), main);
  assert.match(bloco, /<div className=\{`mt-3\.5 @container /);
  assert.match(bloco, /className="flex items-stretch gap-3 lg:flex-wrap @max-\[17em\]:flex-wrap"/);
  for (const c of ["h-auto", "min-h-[52px]", "basis-full", "py-3", "break-words"]) {
    assert.ok(bloco.includes(` @max-[17em]:${c}`), c);
  }
  // A 320 e 100%: Stepper 3×40+8, vão 12, botão 9×11+16+8 = 263 px < 17em (272) < bloco (320 − 2×20 = 280).
  assert.ok(3 * 40 + 8 + 12 + (9 * 11 + 16 + 8) < 17 * 16 && 17 * 16 < 320 - 40);
});
