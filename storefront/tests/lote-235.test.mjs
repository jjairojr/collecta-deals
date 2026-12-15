import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Lote 235 (G738, G732): o início no celular. A página roda de verdade com o recorte público do
// catálogo (lote 168a), e o teste lê a ordem dos blocos. Sem rede e sem dado de cliente.
process.env.STOREFRONT_API = "https://collecta-deals-production.up.railway.app";
process.env.STOREFRONT_TOKEN = "teste";

const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));
let catalogo = base;
globalThis.fetch = async (url) =>
  new URL(String(url)).pathname === "/api/storefront"
    ? new Response(JSON.stringify(catalogo), { headers: { "content-type": "application/json" } })
    : new Response("", { status: 404 });

const VAZIO = "data:text/javascript,export default () => null; export const getImageProps = (props) => ({ props });";
const NAVIGATION = "data:text/javascript,export const useRouter = () => ({}); export const usePathname = () => '/';";
const TROCA = { "next/navigation": NAVIGATION, "next/link": VAZIO, "next/image": VAZIO };
registerHooks({
  resolve: (spec, ctx, next) => (TROCA[spec] ? { url: TROCA[spec], shortCircuit: true } : next(spec, ctx)),
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { default: HomePage } = await import("../app/page.tsx");
const { default: SectionHead } = await import("../components/ui/SectionHead.tsx");

const todos = (no, lista = []) => {
  for (const filho of [no].flat(Infinity)) {
    if (filho?.props) {
      lista.push(filho);
      todos(filho.props.children, lista);
    }
  }
  return lista;
};
const titulos = async (itens) => {
  catalogo = { ...base, items: itens };
  const pagina = await HomePage();
  return todos(pagina).filter((n) => n.type === SectionHead).map((n) => n.props.title);
};
const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("235 C: com selado Pokémon, os guias continuam logo depois dele, uma vez só", async () => {
  assert.deepEqual((await titulos(base.items)).slice(0, 3), ["Selados Pokémon", "Antes de comprar", "Outros selados"]);
  assert.equal((await titulos(base.items)).filter((t) => t === "Antes de comprar").length, 1);
});

test("235 C: sem selado Pokémon, os guias descem para depois dos outros selados", async () => {
  const sem = base.items.filter((i) => !(i.kind === "sealed" && i.game === "pokemon"));
  const lista = await titulos(sem);
  assert.deepEqual(lista.slice(0, 2), ["Produtos selados", "Antes de comprar"]);
  assert.equal(lista.filter((t) => t === "Antes de comprar").length, 1);
});

test("235 C: sem nenhum selado, os guias não somem", async () => {
  const lista = await titulos(base.items.filter((i) => i.kind !== "sealed"));
  assert.equal(lista[0], "Antes de comprar");
});

test("235 B: título menor e sem linha rosa só no celular, e só nos blocos do início", () => {
  const classes = (props) => todos(SectionHead({ title: "T", eyebrow: "E", ...props })).map((n) => n.props.className ?? "").join(" | ");
  const inicio = classes({});
  assert.match(inicio, /text-2xl sm:text-\[44px\]/);
  assert.match(inicio, /text-brand max-sm:hidden/);
  assert.match(inicio, /mb-4 sm:mb-6/);
  for (const size of ["md", "sm"]) {
    assert.doesNotMatch(classes({ size }), /max-sm:|text-2xl/, size);
  }
  assert.match(classes({ size: "md" }), /^mb-6 /);
});
