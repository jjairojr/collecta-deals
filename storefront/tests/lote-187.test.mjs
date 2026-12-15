// Lote 187 (G599): a sombra pedida por classe [--sh:Npx] passa a valer.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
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

test("ícone da conta: 4px no computador e 3px no celular, igual à marca, à busca e ao carrinho", () => {
  const topo = ler("components/chrome/Header.tsx").split("\n");
  const conta = topo.find((l) => l.includes("h-10 w-10 place-items-center rounded-[10px] bg-white"));
  assert.ok(conta);
  assert.match(conta, /\[--sh:4px\] max-sm:\[--sh:3px\]!/);
  // Os vizinhos usam 4px pelo style e 3px no celular pela classe com "!".
  const vizinhos = topo.filter((l) => l.includes('["--sh" as string]: "4px"'));
  assert.equal(vizinhos.length, 3);
});

test("imagem do banner com 8px, igual à moldura do carrossel", () => {
  const carrossel = ler("components/home/HeroCarousel.tsx");
  assert.doesNotMatch(carrossel, /\[--sh:7px\]/);
  assert.match(carrossel, /sticker aspect-square w-full rounded-\[16px\] object-cover \[--sh:8px\]/);
});

test("toda classe [--sh:N] do site usa a escala 0, 2, 3, 4, 5, 6 ou 8 px", () => {
  const escala = new Set(["0px", "2px", "3px", "4px", "5px", "6px", "8px"]);
  const fora = [];
  const andar = (pasta) => {
    for (const nome of readdirSync(join(raiz, pasta))) {
      const caminho = join(pasta, nome);
      if (statSync(join(raiz, caminho)).isDirectory()) andar(caminho);
      else if (/\.tsx?$/.test(nome)) {
        for (const [, valor] of ler(caminho).matchAll(/\[--sh:([^\]]+)\]/g)) {
          if (!escala.has(valor)) fora.push(`${caminho}: ${valor}`);
        }
      }
    }
  };
  andar("app");
  andar("components");
  assert.deepEqual(fora, []);
});
