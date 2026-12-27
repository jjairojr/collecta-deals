import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1345 (review/gaps.md e review/design.md). No carrinho a 360 as duas ETB Pokémon Center
// cortavam no mesmo ponto e ficavam iguais. O nome curto (SEALED_RENAME.short) vale só no
// carrinho, na revisão do checkout, no aviso de adicionado e na barra do produto no celular.
// H1, feed, card e title seguem com o nome inteiro. CEO 27/12 aprovou os 6 textos: o teste
// os trava, e trava que preço, quantidade e total da linha não mudam.
process.env.STOREFRONT_API = "https://teste.invalid";
process.env.STOREFRONT_TOKEN = "teste";

const { SEALED_RENAME, sealedCartName } = await import("../lib/sealed-names.ts");
const { lineName, lineTitle } = await import("../lib/cart-links.ts");
const { kitName, kitToCartLine, sealedToCartLine } = await import("../lib/cart-lines.ts");
const { unitPriceFor } = await import("../lib/payment.ts");
const { loadCatalog } = await import("../lib/catalog.ts");

const ler = (arquivo) => readFileSync(new URL(`../${arquivo}`, import.meta.url), "utf8");
const base = JSON.parse(readFileSync(new URL("./catalogo-168a.json", import.meta.url), "utf8"));

const CURTOS = {
  "pokemon-etb-prismatic-evolution": "ETB Evoluções Prismáticas (Inglês)",
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-fogo-fantasmagorico-pokemon-center":
    "ETB Fogo Fantasmagórico Pokémon Center (Inglês)",
  "pokemon-ing-colecao-treinador-avancado-megaevolucao-2-5-herois-excelsos-pokemon-center":
    "ETB Heróis Excelsos Pokémon Center (Inglês)",
  "pokemon-etb-30-anos-ing": "ETB Celebração de 30 Anos (Inglês)",
  "pokemon-etb-30th-pokemon-center": "ETB Celebração de 30 Anos Pokémon Center (Inglês)",
  "pokemon-30th-booster-jp": "Booster 30 Anos Japonês avulso (1 pacote)",
};
const BOOSTER = "pokemon-30th-booster-jp";

test("G1345: os 6 nomes curtos são os aprovados, um por produto renomeado, e todos diferentes", () => {
  assert.deepEqual(
    Object.fromEntries(Object.entries(SEALED_RENAME).map(([slug, r]) => [slug, r.short])),
    CURTOS,
  );
  const curtos = Object.values(CURTOS);
  assert.equal(new Set(curtos).size, curtos.length, "nenhum curto igual a outro");
  for (const [slug, curto] of Object.entries(CURTOS)) {
    assert.ok(curto.length < SEALED_RENAME[slug].to.length, `${slug}: o curto é menor que o inteiro`);
    if (slug !== BOOSTER) {
      assert.match(curto, /^ETB .+ \(Inglês\)$/, slug);
    }
  }
  assert.ok(CURTOS[BOOSTER].endsWith("avulso (1 pacote)"));
  // As duas Pokémon Center de 30 Anos e as duas de Megaevolução diferem antes do fim.
  assert.notEqual(CURTOS["pokemon-etb-30-anos-ing"], CURTOS["pokemon-etb-30th-pokemon-center"]);
});

test("G1345: sealedCartName casa o nome novo e o antigo do mesmo slug, e só eles", () => {
  for (const [slug, r] of Object.entries(SEALED_RENAME)) {
    assert.equal(sealedCartName(slug, r.to), r.short, `${slug}: nome novo`);
    assert.equal(sealedCartName(slug, r.from), r.short, `${slug}: linha antiga, com o nome de antes`);
    assert.equal(sealedCartName(slug, `${r.to} 2`), undefined, `${slug}: outro nome`);
    assert.equal(sealedCartName(slug, kitName(r.to, 6)), undefined, `${slug}: o kit fica com o nome dele`);
    assert.equal(sealedCartName("outro-selado", r.to), undefined, `${slug}: outro slug`);
  }
  assert.equal(sealedCartName(undefined, SEALED_RENAME[BOOSTER].to), undefined);
});

test("G1345: no carrinho e na revisão o selado renomeado sai curto; carta, kit e outro selado não mudam", () => {
  for (const [slug, r] of Object.entries(SEALED_RENAME)) {
    const linha = { kind: "sealed", slug, name: r.to };
    assert.equal(lineTitle(linha), r.short, `${slug}: carrinho e aviso`);
    assert.equal(lineName(linha), r.short, `${slug}: revisão`);
    const kit = { kind: "sealed", slug, name: kitName(r.to, 6) };
    assert.equal(lineTitle(kit), kitName(r.to, 6), `${slug}: kit`);
  }
  const outro = { kind: "sealed", slug: "pokemon-outro", name: "Booster Box Qualquer" };
  assert.equal(lineTitle(outro), "Booster Box Qualquer");
  assert.equal(lineName(outro), "Booster Box Qualquer");
  // Carta avulsa (G1330): o nome é dado da loja. title ganha no carrinho; na revisão, o name.
  const carta = { kind: "single", slug: "pokemon-etb-30-anos-ing", name: "Pikachu", title: "Pikachu (Inglês)" };
  assert.equal(lineTitle(carta), "Pikachu (Inglês)");
  assert.equal(lineName(carta), "Pikachu");
  // Acessório com slug de selado renomeado não casa: só kind "sealed".
  const r = SEALED_RENAME[BOOSTER];
  assert.equal(lineName({ kind: "accessory", slug: BOOSTER, name: r.to }), r.to);
});

test("G1345: página, feed e card seguem com o nome inteiro; preço, quantidade e total da linha não mudam", async () => {
  globalThis.fetch = async () => Response.json(base);
  const { sealed } = await loadCatalog();
  let cents = 0;
  for (const [slug, r] of Object.entries(SEALED_RENAME)) {
    const item = sealed.find((s) => s.slug === slug);
    assert.ok(item, slug);
    assert.equal(item.name, r.to, `${slug}: H1, feed e card com o nome inteiro`);
    const linha = { ...sealedToCartLine(item, 5), qty: 2 };
    const antes = structuredClone(linha);
    assert.equal(lineTitle(linha), r.short);
    assert.equal(lineName(linha), r.short);
    assert.deepEqual(linha, antes, `${slug}: o nome curto não muda a linha`);
    assert.equal(linha.name, r.to, `${slug}: a linha guarda o nome inteiro, que vai ao pedido`);
    assert.equal(linha.price, item.price);
    assert.equal(linha.cardPrice, item.cardPrice);
    assert.equal(linha.sku, item.sku);
    assert.equal(linha.qty, 2);
    cents += unitPriceFor(linha, "pix") * linha.qty;
    for (const kit of item.kits ?? []) {
      const k = kitToCartLine(item, kit, 60);
      assert.equal(lineTitle(k), k.name, `${slug}: o kit não usa o curto`);
      assert.equal(k.price, kit.price);
    }
  }
  assert.equal(
    cents,
    Object.keys(SEALED_RENAME).reduce((s, slug) => s + sealed.find((i) => i.slug === slug).price * 2, 0),
    "total no Pix",
  );
  // O total do carrinho e do checkout soma price × qty, sem o nome.
  assert.match(ler("lib/cart.tsx"), /const total = lines\.reduce\(\(s, l\) => s \+ l\.price \* l\.qty, 0\);/);
  const tela = ler("components/checkout/CheckoutView.tsx");
  assert.match(tela, /const pixCents = lines\.reduce\(\(s, l\) => s \+ unitPriceFor\(l, "pix"\) \* l\.qty, 0\);/);
  assert.match(tela, /const cardCents = lines\.reduce\(\(s, l\) => s \+ unitPriceFor\(l, "card"\) \* l\.qty, 0\);/);
  // Só a linha da revisão usa o curto; o pedido segue com a linha como está.
  assert.equal((tela.match(/lineName\(/g) ?? []).length, 1, "lineName só na linha da revisão");
});

test("G1345: o carrinho vai a 3 linhas no celular e 2 no sm; a revisão mostra o nome inteiro", () => {
  const carrinho = ler("components/cart/CartView.tsx");
  assert.match(
    carrinho,
    /className="font-display line-clamp-3 break-words text-lg [^"]*\bsm:line-clamp-2\b[^"]*"\s*>\s*\{lineTitle\(l\)\}\s*<\/Link>/,
  );
  const tela = ler("components/checkout/CheckoutView.tsx");
  assert.match(tela, /<span className="break-words text-white">\s*\{l\.qty\}× \{lineName\(l\)\}/);
  // A revisão é o último passo antes de pagar: o nome não leva clamp nem truncate (Designer, msg 23569).
  const linha = tela.slice(tela.indexOf("const itemRows ="), tela.indexOf('<span className="block truncate text-xs text-muted">{l.meta}'));
  assert.ok(linha.includes("lineName(l)"), "o trecho tem a linha do nome");
  assert.doesNotMatch(linha, /line-clamp|truncate|text-ellipsis/);
});

test("G1345: a barra do celular diz o curto; o H1, o aviso de volta e o title seguem inteiros", () => {
  const pagina = ler("components/product/SealedDetailView.tsx");
  assert.match(pagina, /const barName = \(sealed && sealedCartName\(item\.slug, item\.name\)\) \|\| item\.name;/);
  const barras = pagina.match(/<BuyBar[\s\S]*?<\/BuyBar>/g);
  assert.equal(barras.length, 2);
  assert.match(barras[0], /^<BuyBar title=\{barName\} price="Esgotado">/);
  assert.match(barras[1], /preorder \? undefined : barName\)\)/);
  assert.doesNotMatch(barras.join("\n"), /title=\{item\.name\}|: item\.name\)/, "o título da barra não usa o nome inteiro");
  assert.match(barras[0], /restockURL\(item\.name, path\)/, "o WhatsApp do esgotado segue com o nome inteiro");
  assert.equal((pagina.match(/barName/g) ?? []).length, 3, "barName só nas duas barras");
  assert.match(pagina, /<h1[^>]*>[\s\S]*?\{item\.name\}/);
  // O aviso de adicionado (CartToast) usa lineTitle, que já dá o curto; o adicionado guarda o slug.
  assert.match(ler("components/cart/CartToast.tsx"), /\{lineTitle\(shown\)\}/);
  assert.match(ler("lib/cart.tsx"), /slug: line\.slug,/);
});
