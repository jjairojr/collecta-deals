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

test("2: Complete com: do jogo, com estoque, fora do carrinho, primeiro a mais barata que libera o frete", () => {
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
    carta("graduada", "pokemon", 18100, { grade: "PSA 10" }),
    carta("op175", "onepiece", 18050),
  ];
  const linhas = [linha("noCarrinho", 12000)];
  const picks = nudge.completeWith(cartas, linhas, jogos, 18000).map((c) => c.slug);
  // G798: as que liberam o frete (>= falta), da mais barata; só 2, então completa até 4 com as
  // que custam menos que a falta, da mais perto para baixo.
  assert.deepEqual(picks, ["p180", "p190", "p170", "p050"]);
  // Nunca o que esgotou, o que já está no carrinho, graduada ou de outro jogo.
  for (const fora of ["noCarrinho", "esgotada", "marcada", "graduada", "op175"]) {
    assert.ok(!picks.includes(fora), fora);
  }
});

test("2: com muitas que liberam, até 6, da mais barata; sem jogo, todos os jogos", () => {
  const jogos = { "sku-x": "pokemon" };
  const cartas = [carta("a", "pokemon", 900), carta("b", "pokemon", 800), carta("c", "pokemon", 50), carta("d", "pokemon", 700), carta("e", "pokemon", 600)];
  assert.deepEqual(
    nudge.completeWith(cartas, [linha("x", 29999)], jogos, 1).map((c) => c.slug),
    ["c", "e", "d", "b", "a"],
  );
  assert.deepEqual(
    nudge.completeWith(cartas, [linha("x", 29350)], jogos, 650).map((c) => c.slug),
    ["d", "b", "a", "e"],
  );
  const muitas = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => carta(`m${n}`, "pokemon", 1000 + n));
  assert.deepEqual(
    nudge.completeWith(muitas, [linha("x", 29000)], jogos, 1000).map((c) => c.slug),
    ["m1", "m2", "m3", "m4", "m5", "m6"],
  );
  // Carrinho só de acessório, nada libera: as que custam menos, da mais perto para baixo.
  const misto = [carta("p", "pokemon", 4000), carta("o", "onepiece", 5000), carta("r", "riftbound", 3000)];
  assert.deepEqual(nudge.completeWith(misto, [linha("capa", 2000)], {}, 10000).map((c) => c.slug), ["o", "p", "r"]);
  // Nada falta: nada a sugerir.
  assert.deepEqual(nudge.completeWith(misto, [], {}, 0), []);
});

test("G798: um toque na 1ª carta libera o frete (R$ 20,50 e R$ 10,10 faltando)", () => {
  const jogos = { "sku-booster": "pokemon", "sku-kit": "pokemon" };
  // O caso do Designer: faltam R$ 20,50; a de R$ 20,49 não fecha, a de R$ 20,60 fecha.
  const perto = [carta("c2049", "pokemon", 2049), carta("c2100", "pokemon", 2100), carta("c2060", "pokemon", 2060)];
  const a = nudge.completeWith(perto, [linha("booster", 27950)], jogos, 2050).map((c) => c.slug);
  assert.deepEqual(a, ["c2060", "c2100", "c2049"]);
  // Como no ar (19/12): com R$ 10,10 faltando as 6 iam de R$ 4,75 a R$ 9,90, e nenhuma fechava.
  const kit = [475, 500, 690, 790, 850, 990, 1010, 1200, 1500].map((p) => carta(`k${p}`, "pokemon", p));
  const b = nudge.completeWith(kit, [linha("kit", 28990)], jogos, 1010);
  assert.equal(b[0].slug, "k1010");
  assert.ok(b[0].price >= 1010);
  assert.deepEqual(b.map((c) => c.slug), ["k1010", "k1200", "k1500", "k990"]);
  for (const [falta, total, picks] of [[2050, 27950, a.map((s) => perto.find((c) => c.slug === s))], [1010, 28990, b]]) {
    assert.equal(nudge.nudgeBar(MIN, total + picks[0].price, false).kind, "free");
  }
});

test("G800: a faixa some quando falta mais que o próprio carrinho no Pix", () => {
  const jogos = { "sku-booster": "pokemon" };
  const cartas = [carta("a", "pokemon", 22941), carta("b", "pokemon", 2100), carta("c", "pokemon", 990)];
  // 1 booster de R$ 55,90: faltam R$ 244,10, mais que o carrinho. Sem faixa.
  assert.deepEqual(nudge.cartCompleteWith(cartas, [linha("booster", 5590)], jogos, 24410, 5590), []);
  // Falta igual ao carrinho ainda mostra; 1 centavo a mais, não.
  assert.equal(nudge.cartCompleteWith(cartas, [linha("booster", 15000)], jogos, 15000, 15000).length, 3);
  assert.deepEqual(nudge.cartCompleteWith(cartas, [linha("booster", 14999)], jogos, 15001, 14999), []);
  // 5 boosters (faltam R$ 20,50) e Kit Sylveon (faltam R$ 10,10): a faixa fica, a mesma de completeWith.
  assert.deepEqual(
    nudge.cartCompleteWith(cartas, [linha("booster", 27950)], jogos, 2050, 27950).map((c) => c.slug),
    nudge.completeWith(cartas, [linha("booster", 27950)], jogos, 2050).map((c) => c.slug),
  );
  assert.equal(nudge.cartCompleteWith(cartas, [linha("booster", 28990)], jogos, 1010, 28990)[0].slug, "b");
  // Frete grátis ou sem mínimo (null) e nada faltando: sem faixa.
  assert.deepEqual(nudge.cartCompleteWith(cartas, [linha("booster", 30000)], jogos, null, 30000), []);
  assert.deepEqual(nudge.cartCompleteWith(cartas, [linha("booster", 30000)], jogos, 0, 30000), []);
  // A faixa usa essa conta, com o total do carrinho no Pix.
  const faixa = ler("components/cart/CompleteWith.tsx");
  assert.match(faixa, /const picks = cartCompleteWith\(cards, lines, gameBySku, missingCents, cartPixCents\);/);
  assert.match(faixa, /if \(missingCents === null \|\| picks\.length === 0\) \{\s*return null;/);
  assert.match(ler("components/cart/CartView.tsx"), /<CompleteWith missingCents=\{stripMissing\} cartPixCents=\{total\} /);
});

test("G799: a linha da barra fixa leva à faixa só quando a faixa tem carta", () => {
  const tela = ler("components/cart/CartView.tsx");
  // A mesma conta da faixa, com o mesmo que falta e o mesmo total.
  assert.match(tela, /const stripHasCards = cartCompleteWith\(suggestions, lines, gameBySku, stripMissing, total\)\.length > 0;/);
  const linha = tela.slice(tela.indexOf("<p data-linha-frete-barra"), tela.indexOf("</p>", tela.indexOf("<p data-linha-frete-barra")));
  assert.match(
    linha,
    /para o frete grátis\s*\{stripHasCards && \(\s*<>\s*\{" · "\}[\s\S]*<a href="#complete-com" className="-my-3 inline-block py-3 text-brand underline">\s*Ver cartas ›\s*<\/a>/,
  );
  // O link vai ao título da faixa.
  assert.match(ler("components/cart/CompleteWith.tsx"), /<h3 id="complete-com" /);
  // Só no "Faltam": o "Frete grátis liberado" segue sem link.
  assert.equal(linha.match(/Ver cartas/g)?.length, 1);
  assert.ok(linha.indexOf("Ver cartas") > linha.indexOf("Faltam"));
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

test("G805: uma candidata por real inteiro em cada jogo, a mais cara daquele real", () => {
  const cartas = [
    carta("p2049", "pokemon", 2049),
    carta("p2060", "pokemon", 2060),
    carta("p2099", "pokemon", 2099),
    carta("p2100", "pokemon", 2100),
    carta("p1010", "pokemon", 1010),
    carta("p1050b", "pokemon", 1050),
    carta("p1050a", "pokemon", 1050),
    carta("o2010", "onepiece", 2010),
    ...[1, 2, 3, 4, 5].map((n) => carta(`acima${n}`, "pokemon", 30000 + n * 150)),
  ];
  assert.deepEqual(
    nudge.suggestPool(cartas, MIN).map((c) => c.slug),
    ["p1050a", "o2010", "p2099", "p2100", "acima1", "acima2", "acima3", "acima4"],
  );
});

test("G805: com a lista enxuta, a 1ª carta segue liberando o frete e custa menos de R$ 1 a mais", () => {
  // Catálogo inventado, denso nos preços baixos e ralo nos altos, como o do ar.
  let x = 7;
  const rnd = () => (x = (x * 48271) % 2147483647) / 2147483647;
  const cartas = [];
  for (const game of ["pokemon", "onepiece"]) {
    for (let i = 0; i < 400; i++) {
      cartas.push(carta(`${game}${i}`, game, 50 + Math.floor(rnd() ** 2.5 * 32000)));
    }
  }
  const enxuta = nudge.suggestPool(cartas, MIN);
  assert.ok(enxuta.length < cartas.length / 2, `${enxuta.length}`);
  for (const game of ["pokemon", "onepiece"]) {
    const jogos = { "sku-x": game };
    for (let falta = 1; falta < MIN * 100; falta += 7) {
      const cheia = nudge.completeWith(cartas, [linha("x", 100)], jogos, falta)[0];
      const curta = nudge.completeWith(enxuta, [linha("x", 100)], jogos, falta)[0];
      if (cheia.price >= falta) {
        assert.ok(curta.price >= falta, `${game} falta ${falta}`);
        assert.ok(curta.price - cheia.price < 100, `${game} falta ${falta}: ${cheia.price} -> ${curta.price}`);
      }
    }
  }
  // Os casos do G798 pela lista enxuta: R$ 20,50 e R$ 10,10 faltando.
  const perto = nudge.suggestPool([carta("c2049", "pokemon", 2049), carta("c2060", "pokemon", 2060), carta("c2100", "pokemon", 2100)], MIN);
  assert.equal(nudge.completeWith(perto, [linha("booster", 27950)], { "sku-booster": "pokemon" }, 2050)[0].slug, "c2060");
  const kit = nudge.suggestPool([475, 500, 690, 790, 850, 990, 1010, 1200, 1500].map((p) => carta(`k${p}`, "pokemon", p)), MIN);
  assert.ok(nudge.completeWith(kit, [linha("kit", 28990)], { "sku-kit": "pokemon" }, 1010)[0].price >= 1010);
});

test("2: a faixa fica logo abaixo da barra do carrinho e põe 1 unidade", () => {
  const view = ler("components/cart/CartView.tsx");
  const barra = view.indexOf("<FreeShippingProgress minBRL={freeShippingMinBRL}");
  const faixa = view.indexOf("<CompleteWith");
  assert.ok(barra > 0 && faixa > barra && faixa - barra < 600);
  const faixaSrc = ler("components/cart/CompleteWith.tsx");
  assert.match(faixaSrc, /if \(add\(singleToCartLine\(item\), 1\) > 0\) \{\s*trackAddToCart\(/);
  assert.match(faixaSrc, /\+ ADICIONAR/);
  assert.match(faixaSrc, /missingCents === null \|\| picks\.length === 0/);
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
  assert.match(ler("components/cart/CartView.tsx"), /const stripMissing = cartFreeShipping\(freeShippingMinBRL, total\) === "missing" \?/);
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
