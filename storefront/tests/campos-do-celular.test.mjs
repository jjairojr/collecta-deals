import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

// O Safari do iPhone amplia a página ao tocar num campo com letra menor que 16px.
test("todo campo de digitar tem letra de 16px no celular", () => {
  const dir = new URL("../components/", import.meta.url);
  const fields = [];
  for (const file of readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(".tsx"))) {
    for (const [tag] of readFileSync(new URL(file, dir), "utf8").matchAll(/<(input|textarea)\b[^]*?\/>/g)) {
      if (!/type="(hidden|range|checkbox|radio)"/.test(tag)) {
        fields.push(file);
        assert.match(tag, /[" ]text-base[" ]/, file);
      }
    }
  }
  // Eram 5 até o lote 104, que tirou o CEP do carrinho.
  assert.ok(fields.length >= 4, fields.join(", "));
});
