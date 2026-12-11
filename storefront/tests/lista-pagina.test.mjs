import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("trocar de página na lista sobe ao começo só no toque, sem rolagem suave", () => {
  const list = read("components/singles/SinglesBrowse.tsx");
  assert.match(list, /useLayoutEffect\(\(\) => \{[^]*?scrollIntoView\(\{ block: "start", behavior: "instant" \}\);[^]*?\}, \[pageTaps\]\);/);
  assert.equal(list.match(/setPageTaps\(\(/g).length, 1);
  assert.match(list, /const goPage = \(n: number\) => \{[^}]*\}, true\);\s*setPageTaps/);
});
