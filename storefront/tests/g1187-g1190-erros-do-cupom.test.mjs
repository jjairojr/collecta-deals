import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G1187: a caixa "Tem um código?" não mostra "Unexpected token…" quando o servidor falha.
// G1190: as recusas do carrinho e dos cupons têm texto próprio, e a tela trava em 20 cupons
// como o servidor. Textos do Designer (design.md, 13ª volta).
const { checkPromo, couponErrorReason, couponsApplicable, MAX_COUPONS, PROMO_UNCHECKED, PROMO_UNCHECKED_GA } =
  await import("../lib/coupons.ts");
const { orderErrorText } = await import("../lib/checkout.ts");

const ler = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const GENERICO = "Não foi possível criar o pedido. Tente de novo em instantes.";
const LINHAS = [{ sku: "OP01-015", qty: 1 }];

const responder = (res) => {
  globalThis.fetch = async () => res;
};

test("G1187: corpo que não é JSON vira a frase fixa, e não o erro cru", async () => {
  const railway =
    '<!DOCTYPE html><html><head><title>Server Error</title></head><body><h1>Application failed to respond</h1></body></html>';
  const casos = [
    new Response(railway, { status: 502, headers: { "Content-Type": "text/html" } }),
    new Response("<html>504 Gateway Timeout</html>", { status: 504, headers: { "Content-Type": "text/html" } }),
    new Response("Bad Gateway\n", { status: 502 }),
    new Response("", { status: 500 }),
    new Response("", { status: 200 }),
    new Response("null", { status: 200 }),
    new Response('"texto"', { status: 500 }),
  ];
  for (const res of casos) {
    responder(res);
    await assert.rejects(checkPromo("NATAL", LINHAS), (err) => {
      assert.equal(err.message, PROMO_UNCHECKED);
      assert.doesNotMatch(err.message, /Unexpected|JSON|token/);
      return true;
    });
  }
  assert.equal(PROMO_UNCHECKED, "Não conseguimos conferir o código agora. Nada foi cobrado. Toque em APLICAR de novo ou siga sem ele.");
});

test("G1187: respostas JSON seguem como antes", async () => {
  responder(Response.json({ code: "NATAL", kind: "fixed", valueCents: 500 }));
  assert.equal((await checkPromo("NATAL", LINHAS)).code, "NATAL");
  responder(Response.json({ error: "coupon_invalid", message: "Cupom não encontrado" }, { status: 409 }));
  await assert.rejects(checkPromo("X", LINHAS), { message: "Cupom não encontrado" });
  responder(Response.json({ error: "login_required" }, { status: 401 }));
  await assert.rejects(checkPromo("X", LINHAS), { message: "Sua sessão expirou. Entre de novo para usar cupons." });
  responder(Response.json({ error: "backend indisponível" }, { status: 502 }));
  await assert.rejects(checkPromo("X", LINHAS), { message: "Esse cupom não pôde ser aplicado." });
  // As linhas vão só com SKU e quantidade, como no lote 177.
  let enviado;
  globalThis.fetch = async (_url, init) => {
    enviado = JSON.parse(init.body);
    return Response.json({ code: "NATAL", kind: "fixed", valueCents: 500 });
  };
  await checkPromo("NATAL", [{ sku: "A", qty: 2, price: 10 }]);
  assert.deepEqual(enviado, { code: "NATAL", lines: [{ sku: "A", qty: 2 }] });
});

test("G1187: o GA recebe o rótulo fixo, nos dois caminhos da tela", () => {
  assert.equal(couponErrorReason(PROMO_UNCHECKED), PROMO_UNCHECKED_GA);
  assert.equal(PROMO_UNCHECKED_GA, "código não conferido no momento");
  assert.equal(couponErrorReason("Cupom não encontrado"), "Cupom não encontrado");
  const tela = ler("components/checkout/CheckoutView.tsx");
  // APLICAR (applyPromo) e a nova conferência quando o carrinho muda.
  assert.equal(tela.match(/trackCouponError\(couponErrorReason\(message\)\)/g)?.length, 2);
  assert.doesNotMatch(tela, /trackCouponError\(message\)/);
  assert.doesNotMatch(tela, /function checkPromo/);
  assert.doesNotMatch(tela.slice(tela.indexOf("const applyPromo"), tela.indexOf("const removePromo")), /res\.json\(\)/);
});

const TEXTOS = {
  "carrinho vazio": "Seu carrinho está vazio. Nada foi cobrado. Volte ao carrinho e escolha os itens.",
  "item repetido ou sem sku": "Seu carrinho mudou. Nada foi cobrado. Volte ao carrinho, confira os itens ou feche pelo WhatsApp.",
  "cupom inválido": "Um cupom não veio certo. Nada foi cobrado. Em Pagamento, toque em Alterar, tire os cupons e escolha de novo.",
  "cupons demais": "Dá para usar até 20 cupons. Nada foi cobrado. Em Pagamento, toque em Alterar e tire alguns.",
};
const QTD = "Um item está com a quantidade errada. Nada foi cobrado. Volte ao carrinho e ajuste a quantidade.";

test("G1190: as recusas do carrinho e dos cupons têm texto próprio", () => {
  for (const [erro, texto] of Object.entries(TEXTOS)) {
    assert.equal(orderErrorText(erro), texto, erro);
  }
  for (const sku of ["OP01-015-NM", "onepiece-op05-119 sp", "x"]) {
    assert.equal(orderErrorText(`quantidade inválida para ${sku}`), QTD, sku);
  }
  // Só o começo exato vale; o resto segue no genérico.
  for (const cru of ["quantidade inválida", "Quantidade inválida para X", "a quantidade inválida para X", "cupons", undefined]) {
    assert.equal(orderErrorText(cru), GENERICO, String(cru));
  }
  for (const texto of [...Object.values(TEXTOS), QTD]) {
    assert.match(texto, /Nada foi cobrado\./);
    assert.doesNotMatch(texto, /conexão|instantes/);
  }
});

test("G1190: as chaves são as frases que o servidor manda hoje", () => {
  const pedidos = ler("../internal/api/orders.go");
  const cupons = ler("../internal/api/coupons.go");
  assert.match(pedidos, /errors\.New\("carrinho vazio"\)/);
  assert.match(pedidos, /errors\.New\("item repetido ou sem sku"\)/);
  assert.match(pedidos, /fmt\.Errorf\("quantidade inválida para %s", l\.SKU\)/);
  assert.match(cupons, /errors\.New\("cupom inválido"\)/);
  assert.match(cupons, /errors\.New\("cupons demais"\)/);
});

test("G1190: o Cofre não manda nenhuma das 5 frases (lá não há Pagamento nem Alterar)", () => {
  // CofreAccount.tsx também usa orderErrorText. Se o ENVIAR MEU COFRE passar a mandar uma
  // destas frases, o texto de cupom ou de carrinho apareceria numa tela sem esses botões.
  const cofre = ler("../internal/api/cofre.go");
  for (const frase of [...Object.keys(TEXTOS), "quantidade inválida para"]) {
    assert.ok(!cofre.includes(frase), frase);
  }
  // As frases saem destas duas funções; o Cofre não chama nenhuma.
  assert.doesNotMatch(cofre, /resolveLines\(|normalizeCouponIDs\(/);
});

test("G1190: a tela deixa usar no máximo 20 cupons, o mesmo maxCoupons do servidor", () => {
  const go = ler("../internal/api/coupons.go").match(/maxCoupons\s*=\s*(\d+)/);
  assert.ok(go, "maxCoupons em coupons.go");
  assert.equal(MAX_COUPONS, Number(go[1]));
  assert.equal(MAX_COUPONS, 20);
  const muito = 1_000_000_00;
  assert.equal(couponsApplicable(25, muito), 20);
  assert.equal(couponsApplicable(20, muito), 20);
  assert.equal(couponsApplicable(21, muito, 5000), 20);
  // Abaixo de 20, a regra de sempre (um cupom a cada pedido mínimo) não muda.
  assert.equal(couponsApplicable(19, muito), 19);
  assert.equal(couponsApplicable(25, 35000), 3);
  assert.equal(couponsApplicable(0, muito), 0);
  // A seleção e o pedido usam o mesmo número.
  const tela = ler("components/checkout/CheckoutView.tsx");
  assert.match(tela, /const applicable = couponsApplicable\(coupons\?\.length \?\? 0, itemsCents, minOrderCents\);/);
  assert.match(tela, /\.slice\(0, applicable\)/);
  assert.match(tela, /prev\.length >= applicable/);
});
