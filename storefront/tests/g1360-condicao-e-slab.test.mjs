import "./hooks.mjs";
import assert from "node:assert/strict";
import test from "node:test";

// G1242 + G1360 (design.md, seção "G1360", Designer 27/12): na página da carta, a pergunta da
// condição dá a frase de cada condição (NM, SP, LP, MP, HP), e a carta graduada (slab) fala da
// nota, com a empresa certa. No envio da graduada sai "sleeve e toploader, embalagem rígida", e não
// se fala da embalagem do slab (sem texto confirmado pelo Jairo).

const MIN = 600;
process.env.STOREFRONT_API = "https://api.exemplo.test";
globalThis.fetch = async () =>
  new Response(JSON.stringify({ fxRate: 5, count: 0, soldOut: [], kits: [], freeShippingMinBRL: MIN, items: [] }), {
    headers: { "content-type": "application/json" },
  });

const { singleFaq } = await import("../lib/single-faq.ts");
const { freeShippingRule } = await import("../lib/free-shipping.ts");
const completo = await import("../app/llms-full.txt/route.ts");

// O texto da main (e24134cf), letra por letra.
const NM = "Near Mint: carta sem marcas de uso visíveis, bordas e superfície íntegras, como saiu do booster.";
const ENVIO = "Carta em sleeve e toploader, embalagem rígida e envio para todo o Brasil com código de rastreio. Em Goiânia você pode retirar na loja sem frete.";
const ORIGINAL = "Sim. Só vendemos cartas oficiais de Pokémon. Cada uma é conferida à mão antes de entrar no estoque e de novo antes do envio.";

const FRASES = {
  SP: "Slightly Played: carta levemente jogada, com marcas leves de uso nas bordas ou na superfície.",
  LP: "Lightly Played: carta pouco jogada, com marcas leves de uso nas bordas ou na superfície.",
  MP: "Moderately Played: carta moderadamente jogada, com marcas de uso visíveis, como bordas gastas e riscos na superfície.",
  HP: "Heavily Played: carta muito jogada, com desgaste forte, como bordas bem gastas, riscos e marcas fortes.",
};

const condicao = (c, min = 0) => singleFaq("Pokémon", c, min)[1];
const envio = (c, min = 0) => singleFaq("Pokémon", c, min)[2].a;

test("G1360.1 NM: as 3 respostas iguais às da main", () => {
  assert.deepEqual(singleFaq("Pokémon", "NM", 0), [
    { q: "A carta é original?", a: ORIGINAL },
    { q: "O que significa condição NM?", a: NM },
    { q: "Como é o envio?", a: ENVIO },
  ]);
});

test("G1360.2 SP, LP, MP e HP: cada uma com a frase dela, sem \"dobra\"", () => {
  for (const [c, frase] of Object.entries(FRASES)) {
    assert.deepEqual(condicao(c), { q: `O que significa condição ${c}?`, a: frase }, c);
    assert.ok(!/dobra/i.test(frase), c);
  }
  // As 5 são diferentes entre si.
  assert.equal(new Set(["NM", ...Object.keys(FRASES)].map((c) => condicao(c).a)).size, 5);
});

test("G1360.3 código fora da tabela: texto de reserva com SP na lista", () => {
  assert.deepEqual(condicao("XX"), {
    q: "O que significa condição XX?",
    a: "A condição descreve o estado de conservação da carta (NM, SP, LP, MP, HP).",
  });
});

test("G1360.4 PSA 10: pergunta da nota, sem \"condição\", e a resposta explica a PSA", () => {
  const { q, a } = condicao("PSA 10");
  assert.equal(q, "O que significa PSA 10?");
  assert.ok(!q.includes("condição"));
  for (const parte of ["PSA", "1 a 10", "certificado", "site da PSA"]) assert.ok(a.includes(parte), parte);
  assert.ok(!a.includes("(NM, LP"));
  assert.equal(
    a,
    "É a nota que a PSA, empresa que avalia cartas, deu a esta carta, numa escala de 1 a 10. Quanto maior a nota, melhor o estado, e 10 é a máxima. A carta vem lacrada no slab da PSA, com a nota e o número do certificado na etiqueta. Esse número pode ser conferido no site da PSA. As siglas NM, SP, LP, MP e HP não valem para carta graduada.",
  );
  // A nota como no título: sem "GEM MT".
  assert.equal(condicao("PSA 10 GEM MT").q, "O que significa PSA 10?");
});

test("G1360.5 CGC 9.5 e BGS 10: a empresa certa na resposta", () => {
  const cgc = condicao("CGC 9.5");
  assert.equal(cgc.q, "O que significa CGC 9.5?");
  assert.ok(cgc.a.includes("da CGC") && cgc.a.includes("site da CGC"));
  assert.ok(!cgc.a.includes("PSA"));
  const bgs = condicao("BGS 10");
  assert.equal(bgs.q, "O que significa BGS 10?");
  assert.ok(bgs.a.includes("da BGS") && !bgs.a.includes("PSA"));
  for (const c of ["SGC 9", "TAG 10"]) assert.ok(condicao(c).a.includes(`site da ${c.split(" ")[0]}`), c);
});

test("G1360.6 envio da graduada: sem sleeve, toploader nem embalagem; com rastreio, retirada e frete grátis", () => {
  for (const c of ["PSA 10", "CGC 9.5", "BGS 10"]) {
    const a = envio(c);
    for (const fora of ["sleeve", "toploader", "embalagem"]) assert.ok(!a.toLowerCase().includes(fora), `${c}: ${fora}`);
    assert.equal(a, "Envio para todo o Brasil com código de rastreio. Em Goiânia você pode retirar na loja sem frete.");
    assert.ok(a.includes("código de rastreio") && a.includes("retirar na loja"));
    assert.equal(envio(c, MIN), `${a} ${freeShippingRule(MIN)}`);
    assert.ok(envio(c, MIN).endsWith(freeShippingRule(MIN)));
  }
  // A resposta da nota também não fala de embalagem.
  assert.ok(!/embalagem|toploader|sleeve/i.test(condicao("PSA 10").a));
});

test("G1360.7 envio da carta solta (NM e MP): igual ao da main, com sleeve e toploader", () => {
  for (const c of ["NM", "MP", "XX"]) {
    assert.equal(envio(c), ENVIO, c);
    assert.equal(envio(c, MIN), `${ENVIO} ${freeShippingRule(MIN)}`, c);
    assert.ok(envio(c).includes("sleeve e toploader"));
  }
});

test("G1360.8 llms-full: as perguntas da carta seguem as de antes (condição NM)", async () => {
  const txt = await (await completo.GET()).text();
  const bloco = [
    "### A carta é original?",
    "Sim. Só vendemos cartas oficiais de Pokémon, One Piece Card Game e Riftbound. Cada uma é conferida à mão antes de entrar no estoque e de novo antes do envio.",
    "",
    "### O que significa condição NM?",
    NM,
    "",
    "### Como é o envio?",
    `${ENVIO} ${freeShippingRule(MIN)}`,
    "",
  ].join("\n");
  assert.ok(txt.includes(bloco));
  for (const fora of ["carta graduada", "Slightly Played", "Heavily Played"]) assert.ok(!txt.includes(fora), fora);
});
