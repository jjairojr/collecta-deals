import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import "./hooks.mjs";
import { a100 } from "./letra-grande.mjs";

// G1129: no selado com kits, o botão da barra fixa é o COMPRAR AGORA, com o mesmo buyNow
// da página, e a barra observa o COMPRAR AGORA da página. Sem kits, pré-venda e esgotado
// ficam como antes. Desenho: design.md, "## G1129". Catálogo inventado.
//
// A página é chamada como função, com os ganchos do React trocados por estes de teste,
// e a árvore devolvida é lida sem navegador: a barra aberta, os botões e os toques.

const g = (globalThis.__g1129 = {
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
    "const g=globalThis.__g1129;" +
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
          encodeURIComponent("export const useRouter=()=>({push(u){globalThis.__g1129.push.push(u)}});"),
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
            "const g=globalThis.__g1129;" +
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
            "const g=globalThis.__g1129;" +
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
          encodeURIComponent("export const useOutOfView=(ref)=>{globalThis.__g1129.observado=ref;return true};"),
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

test("selado com kits: a barra tem COMPRAR AGORA, sem ADICIONAR, e leva ao checkout com o kit escolhido", () => {
  for (const [nome, kit, qty, sku, preco] of [
    ["1 unidade", null, 2, "TST-30TH", 59990],
    ["Kit 10", "TST-30TH-K10", 1, "TST-30TH-K10", 539000],
  ]) {
    const arvore = abre(selado(), { kit, qty });
    const botao = botaoDaBarra(arvore);
    assert.equal(texto(botao).trim(), "COMPRAR AGORA", nome);
    assert.doesNotMatch(texto(barraDe(arvore)), /ADICIONAR|GARANTIR/, nome);
    assert.equal(botao.props["aria-label"], "Comprar agora e ir para o checkout", nome);
    // título e preço da barra não mudam (com 1 no seletor, o nome ou o kit e o preço de um)
    const barra = barraDe(abre(selado(), { kit, qty: 1 }));
    assert.equal(barra.props.title, kit ? "Kit 10 unidades" : "Booster Teste 30th", nome);
    assert.equal(barra.props.price, brl(preco), nome);
    botao.props.onClick();
    assert.deepEqual(g.postos, [{ jeito: "ensure", sku, qty }], nome);
    assert.deepEqual(g.push, ["/checkout"], nome);
  }
});

test("sem kits, pré-venda e esgotado: a barra é a de antes", () => {
  // sem kits: ADICIONAR soma ao carrinho com a marca da barra e não abre o checkout
  let arvore = abre(selado({ kits: undefined }));
  let botao = botaoDaBarra(arvore);
  assert.equal(texto(botao).trim(), "ADICIONAR");
  assert.equal(botao.props["aria-label"], "Adicionar ao carrinho");
  assert.equal(botao.props.className, BUY_BAR_BUTTON);
  botao.props.onClick();
  assert.deepEqual(g.postos, [{ jeito: "add", sku: "TST-30TH", qty: 1 }]);
  assert.deepEqual(g.eventos.map((e) => e.lista), ["barra_selado"]);
  assert.deepEqual(g.push, []);
  // pré-venda com kits: GARANTIR
  arvore = abre(selado({ badge: "PRE-VENDA", shipsFrom: "2027-03-01" }));
  botao = botaoDaBarra(arvore);
  assert.equal(texto(botao).trim(), "GARANTIR");
  assert.equal(botao.props["aria-label"], "Garantir pré-venda");
  botao.props.onClick();
  assert.deepEqual(g.push, []);
  // esgotado com kits: PERGUNTAR no WhatsApp
  arvore = abre(selado({ soldOut: true }));
  botao = botaoDaBarra(arvore);
  assert.equal(botao.type, "a");
  assert.equal(texto(botao).trim(), "PERGUNTAR");
  assert.equal(barraDe(arvore).props.price, "Esgotado");
});

test("com kits, a barra observa o COMPRAR AGORA da página; sem kits, o ADICIONAR", () => {
  assert.match(ler("lib/use-out-of-view.ts"), /const SEEN = 0\.8;/);
  let arvore = abre(selado());
  let alvo = observado(arvore);
  assert.notEqual(alvo, botaoDaBarra(arvore));
  assert.equal(texto(alvo).trim(), "COMPRAR AGORA");
  assert.match(alvo.props.className, /mt-3 w-full/);
  arvore = abre(selado({ kits: undefined }));
  alvo = observado(arvore);
  assert.match(texto(alvo), /^ADICIONAR/);
  arvore = abre(selado({ badge: "PRE-VENDA", shipsFrom: "2027-03-01" }));
  assert.match(texto(observado(arvore)), /^GARANTIR/);
});

test("abaixo de 360 px o COMPRAR AGORA da barra encolhe, e o preço nunca quebra", () => {
  const botao = botaoDaBarra(abre(selado()));
  assert.equal(botao.props.className, `${BUY_BAR_BUTTON} max-[359.98px]:px-3 max-[359.98px]:text-[9px]`);
  assert.match(BUY_BAR_BUTTON, /\bshrink-0\b/);
  assert.match(BUY_BAR_BUTTON, /\bpx-4\b/);
  assert.match(BUY_BAR_BUTTON, /\btext-\[10px\]/);
  // o preço da barra continua em uma linha, com o "no Pix"
  assert.match(a100(ler("components/product/BuyBar.tsx")), /<div className="mt-0\.5 whitespace-nowrap text-white">/);
  assert.equal(barraDe(abre(selado())).props.priceNote, "no Pix");
});

// G1131: a barra passou a contar com a lista própria (g1131-barra-rotulo-e-aviso.test.mjs).
test("o COMPRAR AGORA da barra conta 1 add_to_cart com a lista barra_comprar_agora, e compra como o da página", () => {
  const arvore = abre(selado(), { kit: "TST-30TH-K3", qty: 2 });
  const botao = botaoDaBarra(arvore);
  botao.props.onClick();
  botao.props.onClick();
  assert.equal(g.eventos.length, 1);
  assert.equal(g.eventos[0].lista, "barra_comprar_agora");
  assert.notEqual(g.eventos[0].lista, BUY_NOW_LIST);
  assert.equal(g.eventos[0].it.price, 1710);
  assert.deepEqual(g.postos, [{ jeito: "ensure", sku: "TST-30TH-K3", qty: 2 }]);
  assert.deepEqual(g.push, ["/checkout"]);
  // o botão da página compra o mesmo, com a lista comprar_agora
  const pagina = observado(abre(selado(), { kit: "TST-30TH-K3", qty: 2 }));
  pagina.props.onClick();
  assert.equal(g.eventos.length, 1);
  assert.equal(g.eventos[0].lista, BUY_NOW_LIST);
  assert.equal(g.eventos[0].it.price, 1710);
  assert.deepEqual(g.postos, [{ jeito: "ensure", sku: "TST-30TH-K3", qty: 2 }]);
  assert.deepEqual(g.push, ["/checkout"]);
});
