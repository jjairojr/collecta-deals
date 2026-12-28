import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import "./hooks.mjs";

// G1199: no celular, o estoque do selado vai em cima da foto ("RESTAM 580"), na 1ª tela,
// sem custo de altura. A linha de baixo continua. Esgotado e pré-venda já têm o selo deles
// no mesmo canto; acessório não ganha selo. No computador (lg) o selo some.
// A página é chamada como função, com os ganchos do React trocados (o mesmo jeito da G1129).

const g = (globalThis.__g1199 = {
  estado: {},
  i: 0,
  observado: null,
  push: [],
  postos: [],
  eventos: [],
});

const REACT_FALSO =
  "data:text/javascript," +
  encodeURIComponent(
    "const g=globalThis.__g1199;" +
      "export const useState=(v)=>{const i=g.i++;return [i in g.estado?g.estado[i]:v,()=>{}]};" +
      "export const useRef=(v)=>({current:v});" +
      "export const useEffect=()=>{};" +
      "export default {};",
  );

registerHooks({
  resolve(spec, ctx, next) {
    const daPagina = (ctx.parentURL ?? "").endsWith("/components/product/SealedDetailView.tsx");
    if (daPagina && spec === "react") {
      return { url: REACT_FALSO, shortCircuit: true };
    }
    if (spec === "next/navigation") {
      return {
        url:
          "data:text/javascript," +
          encodeURIComponent("export const useRouter=()=>({push(u){globalThis.__g1199.push.push(u)}});"),
        shortCircuit: true,
      };
    }
    if (spec === "next/image") {
      return {
        url: "data:text/javascript," + encodeURIComponent("export const getImageProps=(p)=>({props:{src:p.src}});export default function Image(){return null}"),
        shortCircuit: true,
      };
    }
    if (/^next\/[a-z-]+$/.test(spec) && spec !== "next/server") {
      return next(`${spec}.js`, ctx);
    }
    if (spec === "@/lib/cart") {
      return {
        url:
          "data:text/javascript," +
          encodeURIComponent(
            "const g=globalThis.__g1199;" +
              "export const useCart=()=>({lines:[]," +
              "add(l,q){g.postos.push({jeito:'add',sku:l.sku,qty:q});return q}," +
              "ensure(l,q){g.postos.push({jeito:'ensure',sku:l.sku,qty:q});return q}});",
          ),
        shortCircuit: true,
      };
    }
    if (spec === "@/lib/analytics") {
      return {
        url:
          "data:text/javascript," +
          encodeURIComponent(
            "const g=globalThis.__g1199;" +
              "export const sealedItem=(item,q)=>({item_id:item.sku,quantity:q});" +
              "export const trackAddToCart=(it,lista)=>{g.eventos.push({it,lista})};" +
              "export const trackViewItem=()=>{};export const trackWhatsAppContact=()=>{};",
          ),
        shortCircuit: true,
      };
    }
    if (spec === "@/lib/use-out-of-view") {
      return {
        url:
          "data:text/javascript," +
          encodeURIComponent("export const useOutOfView=(ref)=>{globalThis.__g1199.observado=ref;return true};"),
        shortCircuit: true,
      };
    }
    return next(spec, ctx);
  },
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

const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const { default: SealedDetailView } = await import("../components/product/SealedDetailView.tsx");
const { photoStockLabel, stockLine } = await import("../lib/stock.ts");

const selado = (extra = {}) => ({
  kind: "sealed",
  slug: "booster-teste-30th",
  sku: "TST-30TH",
  game: "pokemon",
  gameLabel: "Pokémon",
  name: "Booster Teste 30th",
  set: "TST",
  meta: "Booster",
  price: 59990,
  cardPrice: 62990,
  qty: 580,
  stockLeft: 580,
  stockTotal: 580,
  specs: [],
  ...extra,
});
const abre = (item) => {
  g.i = 0;
  g.estado = {};
  return SealedDetailView({ item });
};
const filhos = (n) => {
  if (n == null || typeof n !== "object") return [];
  if (Array.isArray(n)) return n.flatMap(filhos);
  return [n];
};
const todos = (n, achados = []) => {
  for (const el of filhos(n)) {
    achados.push(el);
    todos(el.props?.children, achados);
  }
  return achados;
};
const texto = (n) => {
  if (n == null || typeof n === "boolean") return "";
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(texto).join("");
  return texto(n.props?.children);
};
// os selos em cima da foto: span absolute no canto de cima, só no celular
const selosDaFoto = (arvore) =>
  todos(arvore).filter(
    (el) => el.type === "span" && /\babsolute\b/.test(el.props?.className ?? "") && /\btop-2\b/.test(el.props?.className ?? ""),
  );
const seloDoEstoque = (arvore) => selosDaFoto(arvore).filter((el) => /^RESTAM? \d+$/.test(texto(el)));

test("o texto do selo: só o número que existe, RESTA no singular, nada sem estoque", () => {
  assert.equal(photoStockLabel(580), "RESTAM 580");
  assert.equal(photoStockLabel(2), "RESTAM 2");
  assert.equal(photoStockLabel(1), "RESTA 1");
  assert.equal(photoStockLabel(0), "");
  assert.equal(photoStockLabel(-3), "");
});

test("selado com estoque: um selo RESTAM em cima da foto, só no celular, e a linha de baixo continua", () => {
  for (const [left, rotulo] of [
    [580, "RESTAM 580"],
    [1, "RESTA 1"],
  ]) {
    const arvore = abre(selado({ stockLeft: left, qty: left }));
    const selos = seloDoEstoque(arvore);
    assert.equal(selos.length, 1, rotulo);
    assert.equal(texto(selos[0]), rotulo);
    const cls = selos[0].props.className.split(/\s+/);
    for (const c of ["lg:hidden", "absolute", "left-2", "top-2", "pointer-events-none", "border-brand", "bg-outline", "text-brand"]) {
      assert.ok(cls.includes(c), `${rotulo}: ${c}`);
    }
    // só um selo no canto: o de esgotado/pré-venda não aparece junto
    assert.equal(selosDaFoto(arvore).length, 1, rotulo);
    // a linha de estoque de baixo não sai
    const linha = stockLine("Booster Teste 30th", true, left, 580, left < 580);
    assert.ok(todos(arvore).some((el) => el.type === "div" && texto(el) === linha), `${rotulo}: linha de baixo`);
  }
});

test("esgotado, pré-venda, sem estoque e acessório: sem selo de estoque na foto", () => {
  const casos = [
    ["esgotado", selado({ soldOut: true, stockLeft: 0, qty: 0 }), "ESGOTADO"],
    ["esgotado com resto no número", selado({ soldOut: true }), "ESGOTADO"],
    ["pré-venda", selado({ badge: "PRE-VENDA" }), "PRE-VENDA"],
    ["sem estoque sem marca", selado({ stockLeft: 0, qty: 0 }), null],
    ["acessório", selado({ kind: "accessory", slug: "deck-box-teste" }), null],
  ];
  for (const [nome, item, outro] of casos) {
    const arvore = abre(item);
    assert.equal(seloDoEstoque(arvore).length, 0, nome);
    const selos = selosDaFoto(arvore).map(texto);
    assert.deepEqual(selos, outro ? [outro] : [], nome);
  }
});

test("o selo fica dentro da caixa da foto, logo depois do selo de esgotado/pré-venda", () => {
  const v = code(ler("components/product/SealedDetailView.tsx"));
  const esgotado = v.indexOf('{item.soldOut ? "ESGOTADO" : "PRE-VENDA"}');
  const selo = v.indexOf("{photoStockLabel(item.stockLeft)}");
  // a coluna da direita (a compra) começa depois da foto
  const fim = v.indexOf("max-lg:order-1 max-lg:mt-6");
  assert.ok(esgotado > 0 && selo > esgotado && selo < fim, "ordem na foto");
  assert.match(v, /\{sealed && !item\.soldOut && !preorder && item\.stockLeft > 0 && \(/);
});
