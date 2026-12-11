import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { parsePage, pagePath } = await import("../lib/paging.ts");

const ROUTES = [
  "app/singles/pagina/[n]/page.tsx",
  "app/singles/[jogo]/pagina/[n]/page.tsx",
  "app/singles/[jogo]/colecao/[set]/pagina/[n]/page.tsx",
  "app/graduadas/[jogo]/pagina/[n]/page.tsx",
];

test("parsePage: /pagina/1 e zeros à esquerda vão para o endereço certo (G392)", () => {
  assert.deepEqual(parsePage("2"), { page: 2, redirect: false });
  assert.deepEqual(parsePage("17"), { page: 17, redirect: false });
  assert.deepEqual(parsePage("1"), { page: 1, redirect: true });
  assert.deepEqual(parsePage("02"), { page: 2, redirect: true });
  assert.deepEqual(parsePage("01"), { page: 1, redirect: true });
  for (const bad of ["0", "00", "-1", "2.0", " 2", "1e1", "abc", "", "1234567"]) {
    assert.equal(parsePage(bad), null, bad);
  }
});

test("pagePath: a página 1 é a base", () => {
  assert.equal(pagePath("/singles", 1), "/singles");
  assert.equal(pagePath("/singles", 2), "/singles/pagina/2");
  assert.equal(pagePath("/singles/pokemon/colecao/sv8", 3), "/singles/pokemon/colecao/sv8/pagina/3");
});

test("as 4 rotas de /pagina/[n] usam o parsePage comum e redirecionam permanente", () => {
  for (const file of ROUTES) {
    const src = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(src, /function parsePage/, file);
    assert.match(src, /from "@\/lib\/paging"/, file);
    assert.match(src, /if \(parsed\.redirect\) \{\s*permanentRedirect\(pagePath\(/, file);
  }
});
