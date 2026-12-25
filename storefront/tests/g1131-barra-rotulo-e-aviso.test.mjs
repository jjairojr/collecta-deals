import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import "./hooks.mjs";

// G1131: o COMPRAR AGORA da barra fixa do selado (G1129) conta o add_to_cart com a lista
// própria (barra_comprar_agora), e o da página segue com comprar_agora. Os dois COMPRAR AGORA
// apontam o aviso do selado (aria-describedby), como o ADICIONAR já faz. Catálogo inventado;
// a montagem da página sem navegador é a mesma do teste da G1129.
//
// A página é chamada como função, com os ganchos do React trocados por estes de teste,
// e a árvore devolvida é lida sem navegador: a barra aberta, os botões e os toques.

const g = (globalThis.__g1131 = {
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
    "const g=globalThis.__g1131;" +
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
          encodeURIComponent("export const useRouter=()=>({push(u){globalThis.__g1131.push.push(u)}});"),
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
            "const g=globalThis.__g1131;" +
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
            "const g=globalThis.__g1131;" +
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
          encodeURIComponent("export const useOutOfView=(ref)=>{globalThis.__g1131.observado=ref;return true};"),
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
const { default: SealedDetailView } = await import("../components/product/SealedDetailView.tsx");
const { default: BuyBar, BUY_BAR_BUTTON } = await import("../components/product/BuyBar.tsx");
const { BUY_NOW_LIST } = await import("../components/product/BuyNow.ts");
const { SEALED_NOTICE_ID } = await import("../lib/sealed-notice.ts");
const { brl } = await import("../lib/format.ts");

const KITS = [
  { sku: "TST-30TH-K3", units: 3, price: 171000 },
  { sku: "TST-30TH-K10", units: 10, price: 539000 },
];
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
  qty: 40,
  stockLeft: 40,
  stockTotal: 40,
  specs: [],
  kits: KITS,
  ...extra,
});

// estado da página: 0 = quantidade, 1 = kit escolhido (ordem dos useState)
const abre = (item, { qty, kit } = {}) => {
  g.i = 0;
  g.estado = {};
  if (qty !== undefined) g.estado[0] = qty;
  if (kit !== undefined) g.estado[1] = kit;
  g.observado = null;
  g.push = [];
  g.postos = [];
  g.eventos = [];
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
const barraDe = (arvore) => {
  const barras = todos(arvore).filter((el) => el.type === BuyBar);
  assert.equal(barras.length, 1, "uma barra aberta");
  return barras[0];
};
const botaoDaBarra = (arvore) => {
  const b = todos(barraDe(arvore).props.children).filter((el) => el.type === "button" || el.type === "a");
  assert.equal(b.length, 1, "um botão na barra");
  return b[0];
};
const observado = (arvore) => {
  const els = todos(arvore).filter((el) => el.props && el.props.ref === g.observado);
  assert.equal(els.length, 1, "a barra observa um só botão");
  return els[0];
};


const AVISO = { type: "p", props: { id: "aviso-do-produto", children: "Booster japonês. As cartas vêm em japonês." } };
const COMPRAR = "Comprar agora e ir para o checkout";
const daPagina = (arvore) => {
  const naBarra = botaoDaBarra(arvore);
  const b = todos(arvore).filter((el) => el.type === "button" && el.props["aria-label"] === COMPRAR && el !== naBarra);
  assert.equal(b.length, 1, "um COMPRAR AGORA na página");
  return b[0];
};

test("o COMPRAR AGORA da barra conta o add_to_cart com a lista barra_comprar_agora", () => {
  const arvore = abre(selado(), { kit: "TST-30TH-K10", qty: 1 });
  const botao = botaoDaBarra(arvore);
  assert.equal(texto(botao).trim(), "COMPRAR AGORA");
  botao.props.onClick();
  botao.props.onClick();
  assert.deepEqual(g.eventos.map((e) => e.lista), ["barra_comprar_agora"]);
  assert.notEqual(g.eventos[0].lista, BUY_NOW_LIST);
  assert.equal(g.eventos[0].it.price, 5390);
  // compra igual à de antes: sem somar ao carrinho e direto ao checkout, uma vez
  assert.deepEqual(g.postos, [{ jeito: "ensure", sku: "TST-30TH-K10", qty: 1 }]);
  assert.deepEqual(g.push, ["/checkout"]);
});

test("o COMPRAR AGORA da página segue com comprar_agora, com e sem kits", () => {
  for (const [nome, item, sku] of [
    ["com kits", selado(), "TST-30TH"],
    ["sem kits", selado({ kits: undefined }), "TST-30TH"],
  ]) {
    const botao = daPagina(abre(item, { qty: 2 }));
    botao.props.onClick();
    assert.deepEqual(g.eventos.map((e) => e.lista), [BUY_NOW_LIST], nome);
    assert.equal(BUY_NOW_LIST, "comprar_agora", nome);
    assert.deepEqual(g.postos, [{ jeito: "ensure", sku, qty: 2 }], nome);
    assert.deepEqual(g.push, ["/checkout"], nome);
  }
});

test("o ADICIONAR da barra (sem kits) segue com barra_selado e somando", () => {
  const botao = botaoDaBarra(abre(selado({ kits: undefined })));
  assert.equal(texto(botao).trim(), "ADICIONAR");
  botao.props.onClick();
  assert.deepEqual(g.eventos.map((e) => e.lista), ["barra_selado"]);
  assert.deepEqual(g.postos, [{ jeito: "add", sku: "TST-30TH", qty: 1 }]);
  assert.deepEqual(g.push, []);
});

test("com aviso, os dois COMPRAR AGORA apontam o aviso do selado, como o ADICIONAR", () => {
  assert.equal(SEALED_NOTICE_ID, "aviso-do-produto");
  const arvore = SealedDetailView({ item: selado(), notice: AVISO });
  const barra = botaoDaBarra(arvore);
  const pagina = daPagina(arvore);
  assert.equal(barra.props["aria-describedby"], SEALED_NOTICE_ID);
  assert.equal(pagina.props["aria-describedby"], SEALED_NOTICE_ID);
  const adicionar = todos(arvore).filter((el) => el.type === "button" && el.props["aria-label"] === "Adicionar ao carrinho");
  assert.equal(adicionar.length, 1);
  assert.equal(adicionar[0].props["aria-describedby"], SEALED_NOTICE_ID);
  // sem kits: o COMPRAR AGORA da página também aponta o aviso
  const semKits = SealedDetailView({ item: selado({ kits: undefined }), notice: AVISO });
  assert.equal(daPagina(semKits).props["aria-describedby"], SEALED_NOTICE_ID);
});

test("sem aviso, nenhum botão aponta um id que não existe na página", () => {
  for (const item of [selado(), selado({ kits: undefined })]) {
    const arvore = abre(item);
    const comprar = todos(arvore).filter((el) => el.type === "button" && /^(Comprar|Adicionar|Garantir)/.test(el.props["aria-label"] ?? ""));
    assert.ok(comprar.length >= 2);
    for (const b of comprar) assert.equal(b.props["aria-describedby"], undefined, b.props["aria-label"]);
  }
});
