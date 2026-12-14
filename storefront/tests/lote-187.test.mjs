// Lote 187 (G599): a sombra pedida por classe [--sh:Npx] passa a valer.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const raiz = fileURLToPath(new URL("../", import.meta.url));
const ler = (arquivo) => readFileSync(join(raiz, arquivo), "utf8");
const arcade = ler("../shared/arcade.css");

// Tira os comentários e as camadas, para achar a regra solta do .sticker.
const semComentario = arcade.replace(/\/\*[\s\S]*?\*\//g, "");
const camadas = [...semComentario.matchAll(/@layer\s+(\w+)\s*\{((?:[^{}]|\{[^{}]*\})*)\}/g)];
const solto = semComentario.replace(/@layer\s+\w+\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, "");

test("o 6px padrão do .sticker fica em @layer components, fora da regra solta", () => {
  const regraSolta = solto.match(/(^|\n)\.sticker\s*\{([^}]*)\}/);
  assert.ok(regraSolta, "a regra solta do .sticker continua existindo");
  assert.doesNotMatch(regraSolta[2], /--sh\s*:/, "a regra solta não define --sh");
  // A borda e a sombra continuam fora de camada: nenhuma borda muda.
  assert.match(regraSolta[2], /border:\s*4px solid var\(--color-outline\)/);
  assert.match(regraSolta[2], /box-shadow:\s*var\(--sh\) var\(--sh\) 0/);

  const components = camadas.filter(([, nome]) => nome === "components").map(([, , corpo]) => corpo).join("\n");
  assert.match(components, /\.sticker\s*\{\s*--sh:\s*6px;\s*\}/);
  // Só o --sh entra na camada; borda e sombra não.
  assert.doesNotMatch(components, /border|box-shadow/);
});
