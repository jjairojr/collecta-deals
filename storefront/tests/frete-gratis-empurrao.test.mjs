import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import "./hooks.mjs";

// Lote 256 (pedido do Jairo, 18/12): a barra do frete grátis no aviso de adicionado, a faixa
// "Complete com" no carrinho, a barra no resumo do checkout e os 3 eventos. O mínimo vem
// sempre do servidor (freeShippingMinBRL); aqui ele vale 300 só como no laboratório.
const nudge = await import("../lib/free-shipping-nudge.ts");
const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const MIN = 300;

test("1: a barra faz a conta do carrinho, no Pix, com >= como o servidor", () => {
  assert.deepEqual(nudge.nudgeBar(MIN, 12000, false), { kind: "missing", amount: "R$ 180,00", missingCents: 18000, pct: 40 });
  const quase = nudge.nudgeBar(MIN, 29999, false);
  assert.equal(quase.kind, "missing");
  assert.equal(quase.amount, "R$ 0,01");
  assert.equal(quase.missingCents, 1);
  assert.deepEqual(nudge.nudgeBar(MIN, 30000, false), { kind: "free" });
  assert.deepEqual(nudge.nudgeBar(MIN, 45000, false), { kind: "free" });
  // Sem mínimo no servidor: sem barra. Com o aviso do envelope no carrinho: a barra também some.
  assert.equal(nudge.nudgeBar(0, 12000, false), null);
  assert.equal(nudge.nudgeBar(0, 45000, false), null);
  assert.equal(nudge.nudgeBar(MIN, 5000, true), null);
  // Outro mínimo do servidor, outra conta: nada fixo.
  assert.equal(nudge.nudgeBar(250, 12000, false).amount, "R$ 130,00");
});

test("1: o aviso de adicionado mostra a barra com o mínimo do servidor", () => {
  const toast = ler("components/cart/CartToast.tsx");
  assert.match(toast, /freeShippingMinBRL = 0/);
  assert.match(toast, /nudgeBar\(\s*freeShippingMinBRL,\s*total,/);
  // No /carrinho o aviso vai sem a barra: a barra fixa do carrinho já diz o que falta.
  assert.match(toast, /const bar = toastShowsNudge\(pathname\)\s*\?\s*nudgeBar\(/);
  assert.match(toast, /<FreeShippingNudgeBar bar=\{bar\}/);
  assert.match(ler("app/layout.tsx"), /<CartToast accessory=\{pickCardAccessory\(accessories\)\} freeShippingMinBRL=\{catalog\.freeShippingMinBRL\} \/>/);
  const barra = ler("components/cart/FreeShippingNudge.tsx");
  assert.match(barra, /Frete grátis liberado \{FREE_OPTION\}/);
  assert.match(barra, /para o frete grátis\./);
});

test("1: no /carrinho o aviso não repete a frase da barra fixa; nas outras páginas, sim", () => {
  assert.equal(nudge.toastShowsNudge("/carrinho"), false);
  assert.equal(nudge.toastShowsNudge("/carrinho/"), false);
  for (const p of ["/", "/selado/pokemon-30th-booster-jp", "/carta/x", "/busca", "/carrinhos", "/conta/carrinho", null, undefined]) {
    assert.equal(nudge.toastShowsNudge(p), true, String(p));
  }
});

test("nenhum valor fixo de mínimo nem transportadora no código novo", () => {
  for (const f of ["lib/free-shipping-nudge.ts", "components/cart/FreeShippingNudge.tsx", "components/cart/CompleteWith.tsx"]) {
    let src;
    try {
      src = ler(f);
    } catch {
      continue;
    }
    assert.doesNotMatch(src, /300/, f);
    assert.doesNotMatch(src, /\b(Correios|SEDEX|PAC)\b/, f);
    assert.doesNotMatch(src, /booster/i, f);
    assert.doesNotMatch(src, /freeAboveBRL/, f);
  }
});

const carta = (slug, game, price, extra = {}) => ({
  slug,
  sku: `sku-${slug}`,
  game,
  gameLabel: game,
  name: slug,
  set: "S",
  number: "1",
  condition: "NM",
  price,
  qty: 1,
  ...extra,
});
const linha = (slug, price, qty = 1) => ({ slug, sku: `sku-${slug}`, price, qty });

test("2: o jogo do carrinho é o que soma mais valor no Pix", () => {
  const jogos = { "sku-a": "pokemon", "sku-b": "onepiece", "sku-kit": "onepiece" };
  assert.equal(nudge.cartGame([linha("a", 5000), linha("b", 3000, 2)], jogos), "onepiece");
  assert.equal(nudge.cartGame([linha("a", 5000)], jogos), "pokemon");
  // Acessório (sem jogo) não conta; carrinho só de acessório: sem jogo.
  assert.equal(nudge.cartGame([linha("capa", 9000)], jogos), null);
  assert.equal(nudge.cartGame([linha("a", 3000), linha("b", 3000)], jogos), "onepiece");
});

test("2: Complete com: do jogo, com estoque, fora do carrinho, o mais perto da falta", () => {
  const jogos = { "sku-noCarrinho": "pokemon" };
  const cartas = [
    carta("noCarrinho", "pokemon", 1000),
    carta("p170", "pokemon", 17000),
    carta("p180", "pokemon", 18000),
    carta("p190", "pokemon", 19000),
    carta("p050", "pokemon", 5000),
    carta("p020", "pokemon", 2000),
    carta("p010", "pokemon", 1000),
    carta("p005", "pokemon", 500),
    carta("esgotada", "pokemon", 17500, { qty: 0 }),
    carta("marcada", "pokemon", 17600, { soldOut: true }),
    carta("graduada", "pokemon", 17700, { grade: "PSA 10" }),
    carta("op175", "onepiece", 17500),
  ];
  const linhas = [linha("noCarrinho", 12000)];
  const picks = nudge.completeWith(cartas, linhas, jogos, 18000).map((c) => c.slug);
  assert.deepEqual(picks, ["p180", "p170", "p050", "p020", "p010", "p005"]);
  // Nunca o que esgotou, o que já está no carrinho, graduada ou de outro jogo.
  for (const fora of ["noCarrinho", "esgotada", "marcada", "graduada", "op175", "p190"]) {
    assert.ok(!picks.includes(fora), fora);
  }
});

test("2: sem carta que caiba, completa com as mais baratas acima; sem jogo, todos os jogos", () => {
  const jogos = { "sku-x": "pokemon" };
  const cartas = [carta("a", "pokemon", 900), carta("b", "pokemon", 800), carta("c", "pokemon", 50), carta("d", "pokemon", 700), carta("e", "pokemon", 600)];
  assert.deepEqual(
    nudge.completeWith(cartas, [linha("x", 29999)], jogos, 1).map((c) => c.slug),
    ["c", "e", "d", "b"],
  );
  assert.deepEqual(
    nudge.completeWith(cartas, [linha("x", 29350)], jogos, 650).map((c) => c.slug),
    ["e", "c", "d", "b"],
  );
  // Carrinho só de acessório: o critério da home (Singles em destaque, maior preço primeiro).
  const misto = [carta("p", "pokemon", 4000), carta("o", "onepiece", 5000), carta("r", "riftbound", 3000)];
  assert.deepEqual(nudge.completeWith(misto, [linha("capa", 2000)], {}, 10000).map((c) => c.slug), ["o", "p", "r"]);
  // Nada falta: nada a sugerir.
  assert.deepEqual(nudge.completeWith(misto, [], {}, 0), []);
});

test("2: a página manda poucas candidatas, e nenhuma sem mínimo no servidor", () => {
  const cartas = [
    carta("a", "pokemon", 1000),
    carta("a2", "pokemon", 1000),
    carta("b", "pokemon", 2000, { qty: 0 }),
    carta("c", "pokemon", 2500, { grade: "PSA 9" }),
    ...[1, 2, 3, 4, 5].map((n) => carta(`acima${n}`, "pokemon", 30000 + n)),
  ];
  assert.deepEqual(nudge.suggestPool(cartas, 0), []);
  assert.deepEqual(
    nudge.suggestPool(cartas, MIN).map((c) => c.slug),
    ["a", "acima1", "acima2", "acima3", "acima4"],
  );
  const jogos = nudge.gameIndex([{ sku: "s1", game: "pokemon" }], [{ sku: "b1", game: "onepiece", kits: [{ sku: "b1-6" }] }]);
  assert.deepEqual(jogos, { s1: "pokemon", b1: "onepiece", "b1-6": "onepiece" });
});

test("2: a faixa fica logo abaixo da barra do carrinho e põe 1 unidade", () => {
  const view = ler("components/cart/CartView.tsx");
  const barra = view.indexOf("<FreeShippingProgress minBRL={freeShippingMinBRL}");
  const faixa = view.indexOf("<CompleteWith");
  assert.ok(barra > 0 && faixa > barra && faixa - barra < 600);
  const faixaSrc = ler("components/cart/CompleteWith.tsx");
  assert.match(faixaSrc, /if \(add\(singleToCartLine\(item\), 1\) > 0\) \{\s*trackAddToCart\(/);
  assert.match(faixaSrc, /\+ ADICIONAR/);
  assert.match(faixaSrc, /missingCents === null \|\| missingCents <= 0/);
  const pagina = ler("app/carrinho/page.tsx");
  assert.match(pagina, /suggestions=\{suggestPool\(singles, freeShippingMinBRL\)\}/);
});

test("3: a barra no checkout conta o Pix, também no cartão, e só uma no celular", () => {
  const regra = ler("components/checkout/CheckoutView.tsx");
  // Pix em qualquer pagamento: nudgeBar recebe pixCents, nunca cardCents.
  assert.match(regra, /nudgeBar\(freeShippingMinBRL, pixCents, showsEnvelopeNote\(lines, Math\.round\(freeShippingMinBRL \* 100\) - pixCents\)\)/);
  assert.doesNotMatch(regra, /nudgeBar\([^)]*cardCents/);
  // No resumo (computador em toda etapa, celular na Revisão), antes da lista dos itens.
  const resumo = regra.indexOf('<div className="font-pixel text-[11px] text-brand-soft">RESUMO</div>');
  const barraResumo = regra.indexOf("<FreeShippingNudgeBar bar={freeBar} pix track", resumo);
  assert.ok(resumo > 0 && barraResumo > resumo && barraResumo < regra.indexOf("{itemRows}", resumo));
  // No celular, fora da Revisão: a barra do topo; a linha da Entrega fica só no computador,
  // para não dizer o mesmo duas vezes no 360.
  assert.match(regra, /freeBar && step !== STEP_REVIEW && \(\s*<FreeShippingNudgeBar\s+bar=\{freeBar\}\s+pix\s+track=/);
  // Um só "Voltar ao carrinho" no checkout: o do topo. A barra não traz outro (QA, lote 256).
  assert.equal(regra.match(/>\s*Voltar ao carrinho\s*</g)?.length, 2, "o do topo e o da linha da Entrega, que é só do computador");
  assert.doesNotMatch(regra, /<FreeShippingNudgeBar[^>]*\bback\b/);
  assert.match(regra, /className="mt-3 rounded-\[10px\] border-2 border-brand bg-surface p-3 lg:hidden"/);
  assert.match(regra, /data-linha-frete-entrega className="[^"]* max-lg:hidden"/);
  assert.match(regra, /<BarViewEvent place="checkout" bar=\{freeBar\} \/>/);
  // Retirada e juntar pedido não têm frete: sem barra.
  assert.match(regra, /const freeBar =\s+mode === "ship"/);
});

test("3: R$ 299,99 falta R$ 0,01 no Pix; R$ 300,00 libera, como o servidor", () => {
  const barra = ler("components/cart/FreeShippingNudge.tsx");
  assert.match(barra, /\{pix \? " no Pix" : ""\} para o frete grátis\./);
  assert.equal(nudge.nudgeBar(MIN, 29999, false).amount, "R$ 0,01");
  assert.equal(nudge.nudgeBar(MIN, 30000, false).kind, "free");
  // Kit conta o preço do kit no Pix, como qualquer linha (useCart().total soma price × qty).
  assert.equal(nudge.nudgeBar(MIN, 27990 + 2009, false).kind, "missing");
  assert.equal(nudge.nudgeBar(MIN, 27990 + 2010, false).kind, "free");
});

test("5: bordas: mínimo 0 sem barra e sem faixa; cartão e kit contam o Pix", async () => {
  const regra = await import("../lib/free-shipping.ts");
  // Mínimo 0: nenhuma barra (aviso, carrinho, checkout) e a faixa recebe null.
  assert.equal(nudge.nudgeBar(0, 29999, false), null);
  assert.equal(regra.cartFreeShipping(0, 29999), "off");
  assert.deepEqual(nudge.suggestPool([carta("a", "pokemon", 100)], 0), []);
  assert.match(ler("components/cart/CartView.tsx"), /missingCents=\{cartFreeShipping\(freeShippingMinBRL, total\) === "missing" \?/);
  // Cartão: o total do cartão passa do mínimo, o do Pix não; a barra segue o Pix.
  assert.equal(regra.cardMissesFreeShipping(MIN, 29999, 32998, { state: "none" }), true);
  assert.equal(nudge.nudgeBar(MIN, 29999, false).kind, "missing");
  // >= como o servidor (earnsFreeShipping): exatamente no mínimo já é grátis.
  assert.equal(nudge.nudgeBar(MIN, 30000, false).kind, "free");
  assert.equal(nudge.nudgeBar(299.99, 29999, false).kind, "free");
  // A faixa nunca sugere esgotada nem o que já está no carrinho, nem com várias unidades.
  const cartas = [carta("a", "pokemon", 1000), carta("b", "pokemon", 1000, { qty: 0 }), carta("c", "pokemon", 900)];
  const picks = nudge.completeWith(cartas, [linha("a", 1000, 3)], { "sku-a": "pokemon" }, 5000);
  assert.deepEqual(picks.map((c) => c.slug), ["c"]);
});
