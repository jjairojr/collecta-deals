import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1370 (Vitrine 27/12, na G1360): a loja vende carta SP (Slightly Played), mas a lista das
// condições da página da categoria e do llms-full ("A loja") pulava o SP. Agora é
// "(NM, SP, LP, MP, HP)", como na pergunta da condição da página da carta (G1360). Os termos
// (app/termos/page.tsx) são texto legal: só mudam com ok do Jairo, e ficam como estão.
const le = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const COM_SP = "(NM, SP, LP, MP, HP)";
const SEM_SP = "(NM, LP, MP, HP)";

test("G1370.1 a página da categoria lista o SP entre as condições", () => {
  const fonte = le("components/singles/CategoryExtras.tsx");
  assert.ok(fonte.includes(`Cada anúncio informa a condição ${COM_SP}. NM é Near Mint`), "frase com SP");
  assert.ok(!fonte.includes(SEM_SP), "sem a lista antiga");
});

test("G1370.2 o llms-full (A loja) lista o SP entre as condições", () => {
  const fonte = le("app/llms-full.txt/route.ts");
  assert.ok(fonte.includes(`anunciada com a condição ${COM_SP}; todas são originais.`), "frase com SP");
  assert.ok(!fonte.includes(SEM_SP), "sem a lista antiga");
});

test("G1370.3 os termos ficam como estão: texto legal, só com ok do Jairo", () => {
  const fonte = le("app/termos/page.tsx");
  assert.ok(fonte.includes(`anunciada com a condição ${SEM_SP}. Todas são originais.`));
});
