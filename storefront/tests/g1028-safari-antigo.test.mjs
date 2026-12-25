import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// G1028: o Safari antes do 16.4 não lê lookbehind em regex, e a página inteira cai na
// hidratação. Nenhum código que vai ao navegador pode ter um: os componentes "use client"
// e tudo o que eles importam. Os nomes de carta daqui são inventados.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const LOOKBEHIND = /\(\?<[=!]/;
const EXTS = [".ts", ".tsx", ".js", ".mjs"];

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(tsx?|mjs|js)$/.test(e.name)) out.push(p);
  }
  return out;
}

const isClient = (src) => /^\s*(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(src);

function resolve(from, spec) {
  const base = spec.startsWith("@/") ? path.join(ROOT, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  const tries = [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => path.join(base, `index${e}`))];
  return tries.find((c) => existsSync(c) && statSync(c).isFile()) ?? null;
}

/** Os imports que vão junto ao navegador: "import type" e "export type" ficam de fora. */
function importsOf(file, src) {
  const specs = [];
  for (const m of src.matchAll(/^\s*(?:import|export)\s+(type\s+)?[^;]*?\bfrom\s+["']([^"']+)["']/gm)) {
    if (!m[1]) specs.push(m[2]);
  }
  for (const m of src.matchAll(/^\s*import\s+["']([^"']+)["']/gm)) specs.push(m[1]);
  for (const m of src.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)) specs.push(m[1]);
  return specs.map((s) => resolve(file, s)).filter(Boolean);
}

/** Os arquivos do navegador: os "use client" e o que eles importam, até o fim. */
function browserFiles() {
  const all = ["app", "components", "lib"].flatMap((d) => walk(path.join(ROOT, d)));
  const stack = all.filter((f) => isClient(readFileSync(f, "utf8")));
  const seen = new Set();
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    stack.push(...importsOf(f, readFileSync(f, "utf8")));
  }
  return [...seen].map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
}

test("G1028.S1: nenhum código do navegador tem lookbehind", () => {
  const files = browserFiles();
  // A conta chega até onde o h1 da carta é montado.
  assert.ok(files.includes("components/product/SingleDetailView.tsx"), "o h1 da carta é do navegador");
  assert.ok(files.includes("lib/grade.ts"), "o grade.ts vai ao navegador pelo cardHeading");
  assert.ok(files.length >= 50, `${files.length} arquivos`);
  const achados = [];
  for (const f of files) {
    readFileSync(path.join(ROOT, f), "utf8")
      .split("\n")
      .forEach((line, i) => LOOKBEHIND.test(line) && achados.push(`${f}:${i + 1}`));
  }
  assert.deepEqual(achados, []);
});

test("G1028.S2: a conta lê o \"use client\" e os imports como o Next", () => {
  assert.ok(isClient('"use client";\n'));
  assert.ok(isClient('// nota\n"use client";\n'));
  assert.ok(!isClient('const x = "use client";\n'));
  assert.deepEqual(importsOf(path.join(ROOT, "x.tsx"), 'import type { A } from "@/lib/search";\nexport type { B } from "@/lib/search";'), []);
  assert.deepEqual(importsOf(path.join(ROOT, "x.tsx"), 'import { cardHeading,\n  graderOf } from "@/lib/grade";'), [path.join(ROOT, "lib/grade.ts")]);
});

const { cardHeading, withoutGrade } = await import("../lib/grade.ts");
const { cardTitle } = await import("../lib/titles.ts");
const { singleProductJsonLd } = await import("../lib/seo.ts");

/** Como o Safari antigo: o new RegExp com lookbehind lança SyntaxError. */
function safariAntigo(fn) {
  const Real = globalThis.RegExp;
  const recusa = (args) => {
    const src = args[0] instanceof Real ? args[0].source : String(args[0]);
    if (LOOKBEHIND.test(src)) throw new SyntaxError("Invalid regular expression: invalid group specifier name");
  };
  globalThis.RegExp = new Proxy(Real, {
    construct(t, args) {
      recusa(args);
      return Reflect.construct(t, args);
    },
    apply(t, self, args) {
      recusa(args);
      return Reflect.apply(t, self, args);
    },
  });
  try {
    return fn();
  } finally {
    globalThis.RegExp = Real;
  }
}

const slab = (over = {}) => ({
  slug: "pokemon-carta-inventada-199-psa-10",
  game: "pokemon",
  gameLabel: "Pokémon",
  name: "Charizard ex",
  number: "199",
  set: "Coleção Inventada",
  variant: "",
  condition: "PSA 10",
  grade: "PSA 10",
  language: "",
  price: 100,
  qty: 1,
  soldOut: false,
  ...over,
});

test("G1028.S3: no Safari antigo o h1 da slab sai certo, sem erro", () => {
  const casos = [
    [slab(), "Charizard ex 199 PSA 10"],
    [slab({ name: "Charizard ex (PSA 10)", variant: "Special Illustration Rare" }), "Charizard ex 199 PSA 10 Special Illustration Rare"],
    [slab({ name: "Mew BGS 9.5", grade: "BGS 9.5", condition: "BGS 9.5" }), "Mew 199 BGS 9.5"],
  ];
  for (const [s, h1] of casos) {
    assert.equal(safariAntigo(() => cardHeading(s)), h1);
    assert.equal(safariAntigo(() => withoutGrade(s.name, s.grade)), withoutGrade(s.name, s.grade));
  }
});

test("G1028.S4: \"(PSA 10 GEM MT)\" e \"[PSA 10]\" saem inteiros do nome", () => {
  const casos = [
    ["Charizard ex (PSA 10 GEM MT)", "PSA 10"],
    ["Charizard ex (PSA 10 GEM MT)", "PSA 10 GEM MT"],
    ["Charizard ex (psa 10 gem mint)", "PSA 10"],
    ["Charizard ex [PSA 10]", "PSA 10"],
    ["Charizard ex [ PSA 10 ]", "PSA 10 GEM MT"],
    ["Charizard ex PSA 10 GEM MT", "PSA 10"],
    ["Charizard ex (PSA 10 - GEM MT)", "PSA 10"],
    ["Charizard ex (PSA 10 GEM-MT)", "PSA 10"],
  ];
  // Sem coleção o título não corta a variante, e nada pode sobrar nela.
  for (const [name, grade, set] of casos.flatMap((c) => [[...c, "Coleção Inventada"], [...c, ""]])) {
    const s = slab({ name, grade, condition: grade, set });
    assert.equal(withoutGrade(name, grade), "Charizard ex", name);
    assert.equal(cardHeading(s), "Charizard ex 199 PSA 10", name);
    // G1110: o Product.name é o h1 com a coleção e o jogo.
    assert.equal(singleProductJsonLd(s).name, `Charizard ex 199 PSA 10 – ${set ? `${set} – ` : ""}Carta Pokémon`, name);
    assert.ok(cardTitle(s).startsWith("Charizard ex 199 PSA 10 – "), cardTitle(s));
    for (const t of [cardHeading(s), cardTitle(s), singleProductJsonLd(s).name]) {
      assert.ok(!/[()[\]]|GEM/i.test(t.replace(" | Collecta", "")), t);
    }
  }
  // Depois da nota, o que não é GEM MT fica na variante do título.
  for (const name of ["Charizard ex (PSA 10 Promo)", "Charizard ex (PSA 10 GEM)", "Charizard ex (PSA 10 - Promo MT)"]) {
    const t = cardTitle(slab({ name, set: "" }));
    assert.equal(t, `Charizard ex 199 PSA 10 ${name.slice(name.indexOf("10 ") + 3, -1)} – Pokémon | Collecta`, name);
  }
  assert.equal(cardTitle(slab({ name: "Charizard ex (PSA 10 GEM-MT Promo)", set: "" })), "Charizard ex 199 PSA 10 Promo – Pokémon | Collecta");
  // Com variante, a ordem segue: nome, número, nota e variante.
  const comVariante = slab({ name: "Charizard ex [PSA 10]", variant: "Special Illustration Rare" });
  assert.equal(cardHeading(comVariante), "Charizard ex 199 PSA 10 Special Illustration Rare");
});

test("G1028.S5: o que não é a nota fica no nome", () => {
  // GEM grudado, outra nota e "GEM MT" sem a nota: nada além da nota sai.
  assert.equal(withoutGrade("Charizard ex PSA 10 GEM MTX", "PSA 10"), "Charizard ex GEM MTX");
  assert.equal(withoutGrade("Charizard ex [PSA 10.5]", "PSA 10"), "Charizard ex [PSA 10.5]");
  assert.equal(withoutGrade("Charizard ex XPSA 10", "PSA 10"), "Charizard ex XPSA 10");
  assert.equal(withoutGrade("Charizard ex GEM MT", "PSA 10"), "Charizard ex GEM MT");
  // O que vem antes da nota volta no lugar.
  assert.equal(withoutGrade("Charizard ex,PSA 10 Promo", "PSA 10"), "Charizard ex, Promo");
  assert.equal(withoutGrade("PSA 10 Charizard ex", "PSA 10"), "Charizard ex");
});
