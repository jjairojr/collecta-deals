import "./hooks.mjs";
import { a100 } from "./letra-grande.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// G1043 + G1044 (design.md, "horário da retirada e total com retirada grátis"): o horário da loja,
// só de STORE_HOURS, na caixa Entrega do produto, no Resumo do carrinho e no cartão "Retirar em
// Goiânia-GO" da etapa 1; a etapa 4 fica igual. No Resumo, uma frase diz que, retirando na loja,
// o total é o mesmo, sem frete; a barra fixa do celular não muda. As telas são desenhadas de verdade.
const de = (globalThis.g1043 = { lines: [] });
const faz = (fonte) => ({ url: `data:text/javascript,${encodeURIComponent(fonte)}`, shortCircuit: true });
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/link") {
      return faz(`import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export default ({ href, children, prefetch, ...p }) => createElement("a", { href, ...p }, children);`);
    }
    if (spec === "next/image") {
      return faz("export default () => null");
    }
    if (spec === "next/navigation") {
      return faz(`export const useSearchParams = () => new URLSearchParams("");
        export const useRouter = () => ({ replace() {}, push() {} }); export const usePathname = () => "/";`);
    }
    if (spec === "@/lib/cart") {
      return faz(`const n = () => {}; export const useCart = () => { const { lines } = globalThis.g1043;
        return { lines, soldOut: [], count: lines.length, total: lines.reduce((s, l) => s + l.price * l.qty, 0), lastAdded: null,
          add: n, ensure: n, setQty: n, remove: n, clear: n, settle: n, reprice: n, cap: n }; };`);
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

const React = await import("react");
const h = React.createElement;
const { renderToStaticMarkup } = await import("react-dom/server");
const { STORE_HOURS, STORE_HOURS_PARTS, STORE_HOURS_TEXT, STORE_ADDRESS_SHORT } = await import("../lib/store.ts");
const { CHRISTMAS_PICKUP_FIRST_LINE } = await import("../lib/christmas.ts");
const { NEW_YEAR_PICKUP_FIRST_LINE } = await import("../lib/new-year.ts");
const { default: StoreHoursInline } = await import("../components/chrome/StoreHoursInline.tsx");
const { default: ChristmasClosedNote } = await import("../components/chrome/ChristmasClosedNote.tsx");
const { default: FreeShippingNote } = await import("../components/product/FreeShippingNote.tsx");
const { default: CartView } = await import("../components/cart/CartView.tsx");
const { ChoiceCard } = await import("../components/checkout/steps.tsx");
const { AccountProvider } = await import("../lib/account.tsx");

const le = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const texto = (html) => html.replace(/<[^>]+>/g, "").replace(/&#x27;/g, "'").replace(/[ \t\r\n]+/g, " ").trim();
const checkout = le("components/checkout/CheckoutView.tsx");

/** Roda um trecho do CheckoutView como ele está no arquivo, com as peças que ele usa. */
function trecho(fonte, escopo) {
  const { outputText } = ts.transpileModule(fonte, {
    compilerOptions: { jsx: ts.JsxEmit.React, module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  });
  const nomes = Object.keys(escopo);
  return new Function("React", ...nomes, outputText)(React, ...nomes.map((n) => escopo[n]));
}

// O cartão da retirada: as linhas do arquivo, com a retirada na ordem de sempre e com a de Natal.
function cartaoRetirada({ pickupFirst = false, christmasLine = false, newYearFirst = false } = {}) {
  const m = checkout.match(/title="Retirar em Goiânia-GO"\s*lines=\{(\[[^\n]*\])\}/);
  assert.ok(m, "o cartão da retirada tem a lista de linhas numa linha só");
  const lines = trecho(`return ${m[1]};`, { pickupFirst, christmasLine, newYearFirst, CHRISTMAS_PICKUP_FIRST_LINE, NEW_YEAR_PICKUP_FIRST_LINE, StoreHoursInline });
  return renderToStaticMarkup(h(ChoiceCard, { title: "Retirar em Goiânia-GO", lines, price: "GRATIS", selected: false, onSelect() {} }));
}

// A etapa 4: o PickupPlace do arquivo.
function etapa4() {
  const ini = checkout.indexOf("function PickupPlace()");
  const fim = checkout.indexOf("\n}\n", ini);
  assert.ok(ini > 0 && fim > ini);
  const PickupPlace = trecho(`${checkout.slice(ini, fim + 2)}\nreturn PickupPlace;`, {
    STORE_ADDRESS_SHORT,
    ChristmasClosedNote,
    StoreHoursInline,
    STORE_HOURS_PARTS,
    Fragment: React.Fragment,
  });
  return renderToStaticMarkup(h(PickupPlace));
}

const item = { slug: "booster-inventado", sku: "sealed|pokemon|booster inventado|||", kind: "sealed", name: "Booster inventado", meta: "Pokémon", seller: "collecta", price: 1000, cardPrice: 1100, qty: 1, stock: 20 };
function carrinho() {
  de.lines = [item];
  return renderToStaticMarkup(h(AccountProvider, null, h(CartView, { freeShippingMinBRL: 300, boosterDeal: null })));
}
const produto = () => renderToStaticMarkup(h(FreeShippingNote, { minBRL: 300 }));

/** O bloco inteiro de um elemento, da abertura ao fechamento que casa com ela. */
function bloco(html, abre) {
  const ini = html.indexOf(abre);
  assert.ok(ini >= 0, abre);
  const tag = abre.match(/^<(\w+)/)[1];
  const re = new RegExp(`<${tag}[\\s>]|</${tag}>`, "g");
  re.lastIndex = ini;
  let nivel = 0;
  for (let m; (m = re.exec(html)); ) {
    nivel += m[0].startsWith("</") ? -1 : 1;
    if (nivel === 0) {
      return html.slice(ini, re.lastIndex);
    }
  }
  assert.fail(`${abre} sem fechamento`);
}

const MAIUSCULA = STORE_HOURS_TEXT[0].toUpperCase() + STORE_HOURS_TEXT.slice(1);
const FRASE = "Retirando na loja em Goiânia, o total é este: sem frete.";

test("G1043.1 as 3 telas mostram o horário de STORE_HOURS, igual ao da etapa 4", () => {
  // O texto vem de STORE_HOURS: 3 dias e o horário de cada um, sem horário escrito à mão.
  assert.equal(STORE_HOURS.length, 3);
  assert.equal(STORE_HOURS_TEXT, "seg a sex, 13h às 20h; sáb, 13h às 22h; dom, 10h às 22h");
  assert.ok(texto(produto()).includes(`. Em Goiânia, retire na loja sem frete: ${STORE_HOURS_TEXT}.`), texto(produto()));
  assert.ok(texto(carrinho()).includes(`. Em Goiânia, retire na loja sem frete: ${STORE_HOURS_TEXT}.`), texto(carrinho()));
  for (const caso of [{}, { pickupFirst: true, christmasLine: true }, { pickupFirst: true, newYearFirst: true }]) {
    const cartao = cartaoRetirada(caso);
    const linhas = [...cartao.matchAll(/<span class="block text-\[13px\][^"]*">([\s\S]*?)<\/span>(?=<span class="block text-\[13px\]|<\/span>)/g)].map((l) => texto(l[1]));
    assert.equal(linhas.at(-2), "Você busca. Dia combinado pelo WhatsApp.");
    assert.equal(linhas.at(-1), MAIUSCULA, "o horário é a linha depois de Você busca");
  }
  assert.equal(texto(cartaoRetirada({ pickupFirst: true, christmasLine: true })).match(/13h às 20h/g).length, 1);
  for (const f of ["components/product/FreeShippingNote.tsx", "components/cart/CartView.tsx", "components/checkout/CheckoutView.tsx", "components/chrome/StoreHoursInline.tsx"]) {
    assert.doesNotMatch(le(f), /\d{1,2}h às \d{1,2}h|\d{1,2}:\d{2}/, `${f}: horário só de STORE_HOURS`);
  }
});

// G1363: a parte ganhou @max-[12em]:whitespace-normal, que só quebra com letra grande (abaixo de
// 12em). Com letra 100% segue inteira numa linha, e o texto é o mesmo.
const NOWRAP = "whitespace-nowrap @max-[12em]:whitespace-normal";

test("G1043.2 cada parte do horário fica inteira numa linha, nas 3 telas", () => {
  // No carrinho, o parágrafo do frete do Resumo; a caixa da loja, mais abaixo, tem o horário dela.
  const resumo = bloco(carrinho(), '<p class="mt-3 text-sm text-[#c9c9d1]"><strong class="text-white">Frete:</strong>');
  const telas = { produto: produto(), carrinho: resumo, cartao: cartaoRetirada() };
  for (const [nome, html] of Object.entries(telas)) {
    STORE_HOURS_PARTS.forEach((part, i) => {
      const parte = nome === "cartao" && i === 0 ? part[0].toUpperCase() + part.slice(1) : part;
      const fim = i < STORE_HOURS_PARTS.length - 1 ? ";" : "";
      assert.ok(html.includes(`<span class="${NOWRAP}">${parte}${fim}</span>`), `${nome}: ${parte}`);
    });
    // Nenhum "13h às 20h" fora de um nowrap.
    const solto = html.split(`<span class="${NOWRAP}">`).map((t, i) => (i === 0 ? t : t.slice(t.indexOf("</span>")))).join("");
    assert.doesNotMatch(solto, /\d{1,2}h às \d{1,2}h/, nome);
  }
});

test("G1043.3 a etapa 4 mostra o mesmo texto de antes", () => {
  const nowrap = (s) => `<span class="${NOWRAP}">${s}</span>`;
  const [a, b, c] = STORE_HOURS_PARTS;
  // O que o laço do PickupPlace desenhava antes do G1043.
  const antes = `<p class="text-muted">${nowrap(`${a[0].toUpperCase()}${a.slice(1)};`)} ${nowrap(`${b};`)} ${nowrap(c)}</p>`;
  const html = etapa4();
  assert.ok(html.includes(antes), html);
  assert.ok(html.startsWith(`<p class="text-muted">${STORE_ADDRESS_SHORT}</p>`), html);
  assert.ok(texto(html).endsWith(MAIUSCULA));
});

test("G1043.4 o horário entra pelo mesmo componente nas 3 telas e na etapa 4", () => {
  assert.match(le("components/product/FreeShippingNote.tsx"), /\. Em Goiânia, retire na loja sem frete: <StoreHoursInline \/>\.\n/);
  assert.match(le("components/cart/CartView.tsx"), /\. Em Goiânia, retire na loja sem frete: <StoreHoursInline \/>\.\n/);
  assert.match(checkout, /"Você busca\. Dia combinado pelo WhatsApp\.", <StoreHoursInline key="horario" capital \/>\]\}/);
  assert.match(checkout, /function PickupPlace\(\) \{[\s\S]*?<p className="text-muted">\s*<StoreHoursInline capital \/>\s*<\/p>/);
  // A frase da etapa 1 sobre a retirada fica como está.
  assert.match(checkout, /"Você busca na loja em Goiânia-GO\. Não precisa de CEP\."/);
  // O cartão da etapa 1 não muda de preço, condição nem escolha.
  assert.match(checkout, /lines=\{[^\n]*\}\s*price="GRATIS"\s*note=\{christmasClosed \? christmasClosedNote\(\) : \(newYearClosed \?\? undefined\)\}\s*selected=\{mode === "pickup"\}/);
});

// A barra fixa do celular desenhada na main 56ecd5f4, com o item inventado acima.
const BARRA_ANTES =
  "<div class=\"barra-fixa fixed inset-x-0 bottom-0 z-40 border-t-4 border-brand bg-outline px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 lg:hidden\"><p data-linha-frete-barra=\"true\" class=\"barra-fixa-alta mb-2 text-[12px] font-bold leading-[18px] text-white\">Faltam <span class=\"text-brand\">R$ 290,00</span> para o frete gr\u00e1tis</p><div class=\"flex items-center gap-3\"><div class=\"min-w-0 flex-1\"><div class=\"text-xs text-[#c9c9d1]\">Total sem o frete</div><div class=\"mt-1 whitespace-nowrap font-pixel text-[13px] text-brand\">R$ 10,00</div><div class=\"text-[11px] text-muted\">no Pix \u00b7 R$ 11,00 no cart\u00e3o</div></div><a href=\"/checkout\" class=\"flex min-h-[48px] shrink-0 items-center rounded-[10px] bg-brand px-4 font-pixel text-[10px] text-white\">FINALIZAR</a></div></div>";
// Os R$ da tela do carrinho na main: itens, Resumo e barra.
const R$_ANTES = 9;

test("G1044.1 a frase vem logo depois da linha sem o frete, no Resumo", () => {
  const html = carrinho();
  const linha = html.match(/<p class="mt-2 text-xs text-muted">sem o frete · [^<]*<\/p>/);
  assert.ok(linha, "a linha sem o frete do Resumo");
  assert.ok(html.includes(`${linha[0]}<p class="mt-1 text-xs font-bold text-white">${FRASE}</p>`), html);
  assert.equal(html.split(FRASE).length - 1, 1, "só no Resumo");
  for (const f of ["components/product/FreeShippingNote.tsx", "components/checkout/CheckoutView.tsx"]) {
    assert.ok(!le(f).includes("o total é este"), f);
  }
});

test("G1044.2 a barra fixa do celular tem o mesmo HTML de antes", () => {
  // G1061: a única troca é o valor no cartão num nowrap, para a linha só quebrar depois de "no Pix ·".
  const g1061 = BARRA_ANTES.replace("no Pix · R$ 11,00 no cartão<", 'no Pix · <span class="whitespace-nowrap">R$ 11,00 no cartão</span><');
  assert.notEqual(g1061, BARRA_ANTES);
  // G1288: a 100%, sem as classes de letra grande, o mesmo HTML.
  assert.equal(a100(bloco(carrinho(), '<div class="barra-fixa ')), g1061);
});

test("G1044.3 nenhum valor novo: a mesma contagem de R$ de antes", () => {
  const html = carrinho();
  assert.doesNotMatch(FRASE, /R\$|\d/);
  assert.equal(html.split("R$").length - 1, R$_ANTES);
});

test("G1044.4 a frase fica fora da barra fixa", () => {
  const barra = bloco(carrinho(), '<div class="barra-fixa ');
  assert.ok(!barra.includes("o total é este"));
  const fonte = le("components/cart/CartView.tsx");
  const frase = fonte.indexOf(FRASE);
  assert.ok(frase > 0 && frase < fonte.indexOf('className="barra-fixa '));
});
