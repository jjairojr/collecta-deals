import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../lib/use-site-search.ts", import.meta.url), "utf8");

test("buscar fecha o teclado do celular, e no computador o cursor fica no campo", () => {
  assert.match(source, /matchMedia\("\(pointer: coarse\)"\)\.matches\) \{\s*field\.blur\(\);/);
  assert.match(source, /closePhoneKeyboard\(\);\s*router\.push\(/);
});

test("a busca conta um evento só", () => {
  assert.equal(source.match(/trackSearch\(term\)/g).length, 1);
});
