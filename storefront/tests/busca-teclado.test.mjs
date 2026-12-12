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

test("G442: os 2 campos de busca pedem a tecla buscar e desligam o corretor do celular", () => {
  for (const file of ["../components/chrome/Header.tsx", "../components/ui/SearchBox.tsx"]) {
    const field = readFileSync(new URL(file, import.meta.url), "utf8").match(/<input\s+name="q"[\s\S]*?\n\s*\/>/)[0];
    assert.match(field, /enterKeyHint="search"/, file);
    assert.match(field, /autoCorrect="off"/, file);
    assert.match(field, /autoCapitalize="none"/, file);
    assert.match(field, /spellCheck=\{false\}/, file);
    assert.doesNotMatch(field, /type="search"/, file);
  }
});
