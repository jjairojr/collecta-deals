import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Lote 293 (G873 + G885): recarregar o checkout volta de onde a pessoa parou, pelo sessionStorage
// da aba, e o rascunho só entra com o carrinho pronto. Condições (a)-(e) do CEO e ACEITE.md do QA.

const resume = await import("../lib/checkout-resume.ts");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const lib = read("lib/checkout-resume.ts");
// O código sem os comentários: o comentário do topo cita o que não pode ser usado.
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const libCode = code(lib);

const NOW = 1_800_000_000_000;
const MIN = 60 * 1000;

// Dados de mentira, só para o teste.
const draft = {
  v: 1,
  lines: [
    { sku: "carta-a", qty: 2 },
    { sku: "carta-b", qty: 1 },
  ],
  buyer: { name: "Pessoa Teste", email: "teste@exemplo.invalid", phone: "(11) 90000-0000", cpf: "000.000.000-00" },
  mode: "ship",
  address: {
    cep: "01001000",
    street: "Rua Teste",
    number: "1",
    complement: "",
    district: "Centro",
    city: "Cidade",
    state: "SP",
    recipient: "",
  },
  serviceID: 3,
  joinOrder: "",
};

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  const log = [];
  return {
    data,
    log,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => {
      log.push(["set", k]);
      data.set(k, String(v));
    },
    removeItem: (k) => {
      log.push(["remove", k]);
      data.delete(k);
    },
  };
}

test("(a) uma chave só, no sessionStorage, com validade de 30 minutos", () => {
  assert.equal(resume.RESUME_KEY, "collecta.checkout.v1");
  assert.equal(resume.RESUME_TTL_MS, 30 * MIN);
  const s = fakeStorage();
  resume.saveResume(draft, 3, "pix", NOW, s);
  assert.deepEqual([...s.data.keys()], ["collecta.checkout.v1"]);
  // Só sessionStorage no arquivo, e uma chave escrita só.
  assert.match(lib, /window\.sessionStorage/);
  assert.equal((lib.match(/setItem\(/g) ?? []).length, 1);
  assert.match(lib, /storage\.setItem\(RESUME_KEY, value\)/);
});

test("(a) a validade é conferida na leitura e o vencido é apagado", () => {
  const s = fakeStorage();
  resume.saveResume(draft, 2, "card", NOW, s);
  // 29 min: ainda volta.
  assert.equal(resume.loadResume(NOW + 29 * MIN, s)?.reached, 2);
  assert.ok(s.data.has(resume.RESUME_KEY));
  // 31 min: vencido, some.
  assert.equal(resume.loadResume(NOW + 31 * MIN, s), null);
  assert.equal(s.data.has(resume.RESUME_KEY), false);
  assert.deepEqual(s.log.at(-1), ["remove", "collecta.checkout.v1"]);
  // Hora no futuro (relógio mexido) também não vale.
  assert.equal(resume.parseResume(resume.encodeResume(draft, 2, "pix", NOW + MIN), NOW), null);
  assert.equal(resume.parseResume(resume.encodeResume(draft, 2, "pix", NOW - 31 * MIN), NOW), null);
  assert.equal(resume.parseResume(resume.encodeResume(draft, 2, "pix", NOW - 30 * MIN), NOW)?.reached, 2);
});

test("(a) apagado quando o pedido é criado, antes do Pix ou do cartão", () => {
  const ok = view.slice(view.indexOf("if (res.ok && data.initPoint) {"));
  const branch = ok.slice(0, ok.indexOf("window.location.assign(data.initPoint);"));
  assert.match(branch, /orderMade\.current = true;\s*forgetResume\(\);/);
  assert.ok(branch.indexOf("forgetResume();") < branch.indexOf("setCardPay("));
  // Depois do pedido, nada é gravado de novo nesta página.
  assert.match(view, /if \(!snap \|\| !resumeSettled\.current \|\| orderMade\.current\) \{\s*return;/);
});

test("(a) apagado quando o carrinho fica vazio", () => {
  const cart = read("lib/cart.tsx");
  assert.match(cart, /import \{ forgetResume \} from "@\/lib\/checkout-resume";/);
  assert.match(code(cart), /if \(!hydrated\.current\) \{\s*hydrated\.current = true;\s*return;\s*\}\s*if \(all\.length === 0\) \{\s*resetBeginCheckout\(\);\s*forgetResume\(\);\s*\}/);
});

test("(b) nada do rascunho vai para evento, console, URL ou log; o evento leva só o passo", () => {
  const analytics = read("lib/analytics.ts");
  assert.match(
    analytics,
    /export function trackCheckoutResume\(step: 1 \| 2 \| 3\): void \{\s*send\("checkout_resume", \{ step \}\);\s*\}/,
  );
  // Fora do Meta: o evento não está na lista do Pixel.
  const pixel = analytics.slice(analytics.indexOf("PIXEL_EVENTS"), analytics.indexOf("PIXEL_EVENTS") + 2000);
  assert.doesNotMatch(pixel.slice(0, pixel.indexOf("]") + 1), /checkout_resume/);
  // Na tela, só o número do passo.
  assert.match(view, /trackCheckoutResume\(Math\.min\(end\.opens, 3\) as 1 \| 2 \| 3\);/);
  assert.equal((view.match(/trackCheckoutResume\(/g) ?? []).length, 1);
  assert.doesNotMatch(libCode, /console\.|Sentry|location|history\.|router|gtag|dataLayer|fbq|fetch\(/);
});

test("(c) nada em localStorage, cookie ou IndexedDB", () => {
  assert.doesNotMatch(libCode, /localStorage|document\.cookie|indexedDB|cookieStore/);
  const added = view.slice(view.indexOf("const [pendingRestore"), view.indexOf("const pickupOption ="));
  assert.doesNotMatch(added, /localStorage|document\.cookie|indexedDB/);
});

test("(d) JSON quebrado ou de outra versão é apagado sem erro", () => {
  for (const raw of [
    "{",
    "null",
    "[]",
    "42",
    '"texto"',
    JSON.stringify({ ...JSON.parse(resume.encodeResume(draft, 2, "pix", NOW)), v: 0 }),
    JSON.stringify({ ...JSON.parse(resume.encodeResume(draft, 2, "pix", NOW)), v: 2 }),
    JSON.stringify({ ...JSON.parse(resume.encodeResume(draft, 2, "pix", NOW)), reached: 5 }),
    JSON.stringify({ ...JSON.parse(resume.encodeResume(draft, 2, "pix", NOW)), reached: "3" }),
    JSON.stringify({ ...JSON.parse(resume.encodeResume(draft, 2, "pix", NOW)), payment: "boleto" }),
    JSON.stringify({ ...JSON.parse(resume.encodeResume(draft, 2, "pix", NOW)), savedAt: "agora" }),
    JSON.stringify({ ...JSON.parse(resume.encodeResume(draft, 2, "pix", NOW)), lines: [] }),
  ]) {
    const s = fakeStorage({ [resume.RESUME_KEY]: raw });
    assert.doesNotThrow(() => resume.loadResume(NOW, s));
    assert.equal(resume.loadResume(NOW, s), null, raw);
    assert.equal(s.data.has(resume.RESUME_KEY), false, raw);
  }
  assert.match(lib, /try \{\s*data = JSON\.parse\(raw\);\s*\} catch \{\s*return null;/);
  // Armazenamento que lança erro (aba anônima, bloqueio): segue sem quebrar.
  const broken = {
    getItem: () => {
      throw new Error("bloqueado");
    },
    setItem: () => {
      throw new Error("cheio");
    },
    removeItem: () => {
      throw new Error("bloqueado");
    },
  };
  assert.doesNotThrow(() => resume.saveResume(draft, 2, "pix", NOW, broken));
  assert.equal(resume.loadResume(NOW, broken), null);
  assert.doesNotThrow(() => resume.forgetResume(broken));
  assert.equal(resume.loadResume(NOW, null), null);
});

test("(e) só os campos da lista entram e saem; nenhum preço, total, cupom ou id", () => {
  const dirty = {
    ...draft,
    lines: [{ sku: "carta-a", qty: 2, unitCents: 999, priceBRL: 9.99 }],
    buyer: { ...draft.buyer, card: "4111111111111111", cvv: "123" },
    address: { ...draft.address, lat: 1 },
    priceBRL: 23,
    shippingCents: 2300,
    totalCents: 9999,
    pixDiscount: 500,
    couponIds: ["x"],
    promoCode: "OFF",
    orderId: "pedido-1",
    initPoint: "https://exemplo.invalid",
    deviceId: "mp",
    token: "tok",
    qr: "pix",
  };
  const raw = resume.encodeResume(dirty, 3, "card", NOW);
  const saved = JSON.parse(raw);
  assert.deepEqual(Object.keys(saved).sort(), ["address", "buyer", "joinOrder", "lines", "mode", "payment", "reached", "savedAt", "serviceID", "v"]);
  assert.deepEqual(Object.keys(saved.buyer).sort(), ["cpf", "email", "name", "phone"]);
  assert.deepEqual(saved.lines, [{ sku: "carta-a", qty: 2 }]);
  assert.doesNotMatch(raw, /priceBRL|unitCents|shippingCents|totalCents|pixDiscount|coupon|promo|orderId|initPoint|deviceId|token|4111|cvv|qr/);
  // Lido com sujeira injetada: a sujeira não volta.
  const injected = JSON.stringify({ ...saved, totalCents: 1, priceBRL: 1, orderId: "x", couponIds: ["y"] });
  const back = resume.parseResume(injected, NOW + MIN);
  assert.deepEqual(Object.keys(back).sort(), ["draft", "payment", "reached", "savedAt"]);
  assert.equal(JSON.stringify(back).match(/totalCents|priceBRL|orderId|couponIds/), null);
  // Pagamento só "pix" ou "card".
  assert.equal(JSON.parse(resume.encodeResume(draft, 2, "boleto", NOW)).payment, "pix");
});

test("(e) o frete é sempre cotado de novo; o preço do aviso vem da cotação nova", () => {
  // A aplicação zera o frete, força uma cotação e guarda o serviço desejado à parte.
  const apply = view.slice(view.indexOf("// Aplica o rascunho (do app ou da aba)"), view.indexOf("const pickupOption ="));
  assert.match(apply, /setCarrierID\(null\);/);
  assert.match(apply, /setQuoteTries\(\(n\) => n \+ 1\);/);
  assert.match(apply, /wanted: mode === "ship" && r\.draft\.serviceID > 0 \? r\.draft\.serviceID : 0,/);
  assert.doesNotMatch(apply, /priceBRL/);
  const decide = view.slice(view.indexOf("// Lote 293 (G885 itens 3 e 4)"), view.indexOf("// O aviso da volta some"));
  assert.match(decide, /const found = carriers\.find\(\(s\) => s\.serviceID === r\.wanted\);/);
  assert.match(decide, /price = c > 0 \? brl\(c\) : null;/);
  assert.equal(resume.resumeShippingNote("R$ 23,00"), "Voltamos de onde você parou. Frete cotado de novo: R$ 23,00.");
  assert.equal(resume.resumeShippingNote(null), "Voltamos de onde você parou. Frete cotado de novo: grátis.");
});

test("G885: o rascunho só entra com o carrinho pronto e o passo só sai com a cotação nova", () => {
  const apply = view.slice(view.indexOf("// Aplica o rascunho (do app ou da aba)"), view.indexOf("const pickupOption ="));
  assert.match(apply, /if \(importing \|\| lines\.length === 0 \|\| restoreTaken\.current\) \{\s*return;/);
  assert.match(apply, /\}, \[importing, lines\.length, pendingRestore, appTick\]\);/);
  // O código do app chega antes do carrinho: espera na fila, nada é aplicado na hora.
  const exit = view.slice(view.indexOf("void redeemDraft(code).then"), view.indexOf("// Aplica o rascunho (do app ou da aba)"));
  assert.doesNotMatch(exit, /setBuyer|setAddress|setCarrierID|setStep\(/);
  assert.match(exit, /setPendingRestore\(\{/);
  // Decide só com uma cotação que começou depois da aplicação e já terminou.
  const decide = view.slice(view.indexOf("// Lote 293 (G885 itens 3 e 4)"), view.indexOf("// O aviso da volta some"));
  assert.match(
    decide,
    /if \(quoting \|\| carriers === null \|\| carrierRun\.current <= r\.carrierAfter \|\| carrierDone !== carrierRun\.current\) \{\s*return;/,
  );
  assert.match(decide, /if \(!freshQuote\(localRun\.current, r\.localAfter, localDone\)\) \{\s*return;/);
  // O CEP lembrado não entra por cima do rascunho.
  assert.match(view, /if \(restoredSome\.current \|\| appDraft\.current\) \{\s*return;\s*\}\s*const saved = rememberedCEP\(\);/);
});

test("abre no passo mais longe, no máximo o Pagamento; a Revisão volta no Pagamento", () => {
  assert.equal(resume.resumeStep(1), 1);
  assert.equal(resume.resumeStep(2), 2);
  assert.equal(resume.resumeStep(3), 3);
  assert.equal(resume.resumeStep(4), 3);
  assert.equal(resume.RESUME_MAX_STEP, 3);
  // G1170: a volta da aba passa por resumeOpens, que não passa dos Dados sem CPF.
  assert.match(view, /const opens = resumeOpens\(saved\);/);
});

test("checkout em branco no passo 1 não ganha aviso", () => {
  const blank = {
    draft: { ...draft, buyer: { name: "", email: "", phone: "", cpf: "" }, address: { ...draft.address, cep: "" } },
    reached: 1,
    payment: "pix",
    savedAt: NOW,
  };
  assert.equal(resume.resumeWorthIt(blank), false);
  assert.equal(resume.resumeWorthIt({ ...blank, reached: 2 }), true);
  assert.equal(resume.resumeWorthIt({ ...blank, draft: { ...blank.draft, address: { ...blank.draft.address, cep: "01001000" } } }), true);
});

test("carrinho igual em qualquer ordem; quantidade ou item diferente é carrinho mudado", () => {
  const a = [
    { sku: "x", qty: 1 },
    { sku: "y", qty: 2 },
  ];
  assert.equal(resume.sameCart(a, [...a].reverse()), true);
  assert.equal(resume.sameCart(a, [{ sku: "x", qty: 1 }]), false);
  assert.equal(resume.sameCart(a, [{ sku: "x", qty: 1 }, { sku: "y", qty: 3 }]), false);
  assert.match(view, /const cartChanged = r\.source === "local" && !sameCart\(r\.draft\.lines, cartRefs\);/);
});

test("a forma de envio volta, sumiu ou a cotação falhou", () => {
  const list = [{ serviceID: 3 }, { serviceID: 4 }];
  assert.equal(resume.shippingOutcome(3, false, list), "same");
  assert.equal(resume.shippingOutcome(9, false, list), "gone");
  assert.equal(resume.shippingOutcome(0, false, list), "gone");
  assert.equal(resume.shippingOutcome(3, true, []), "failed");
});

test("os textos são os da spec, num aviso role=status que some ao mudar de passo", () => {
  assert.equal(resume.RESUME_BACK, "Voltamos de onde você parou.");
  assert.equal(resume.RESUME_SHIPPING_CHANGED, "O valor do frete mudou. Escolha de novo a forma de envio.");
  assert.equal(resume.RESUME_QUOTE_FAILED, "Não conseguimos cotar o frete agora. Tente de novo em instantes.");
  assert.equal(resume.RESUME_CART_CHANGED, "Seu carrinho mudou. Escolha de novo a forma de envio.");
  assert.match(view, /\{resumeNote && resumeNote\.step === step && \(\s*<p\s*role="status"/);
  assert.match(view, /setResumeNote\(\(n\) => \(n && n\.step !== step \? null : n\)\);/);
  // A volta da aba não usa o aviso do rascunho do app.
  const decide = view.slice(view.indexOf("// Lote 293 (G885 itens 3 e 4)"), view.indexOf("// O aviso da volta some"));
  const local = decide.slice(decide.indexOf("} else {\n      setResumeNote"));
  assert.doesNotMatch(local, /DRAFT_LOADED_NOTE/);
});

test("grava ao mudar de passo ou escolha e ao sair do campo, não a cada tecla", () => {
  assert.match(view, /onBlurCapture=\{persistResume\}/);
  assert.match(view, /\}, \[persistResume, step, reached, payment, mode, carrierID\]\);/);
  assert.match(view, /window\.addEventListener\("pagehide", persistResume\);/);
  // Nada de gravar no onChange dos campos.
  assert.doesNotMatch(view, /onChange=\{[^}]*persistResume/);
  assert.equal((view.match(/saveResume\(/g) ?? []).length, 1);
});

// #409, QA (11213): o rascunho guarda o SKU cortado em 80 caracteres (checkout-draft.ts). Com o
// SKU inteiro do outro lado, todo recarregar dizia "Seu carrinho mudou" e voltava ao passo 1.
const LONG = "sealed|pokemon|(jp) caixa de booster - megaevolucao 4 e 5 escuridao absoluta|||x";
const SHORT = "carta-a";

for (const [name, sku] of [
  ["SKU de 86 caracteres", LONG.padEnd(86, "z")],
  ["SKU curto", SHORT],
]) {
  test(`#409: ${name}, recarregar em cada passo volta ao passo, sem "Seu carrinho mudou"`, () => {
    assert.ok(name !== "SKU curto" || sku.length < 80);
    assert.ok(name === "SKU curto" || sku.length === 86);
    const cart = [
      { sku, qty: 2 },
      { sku: "carta-b", qty: 1 },
    ];
    for (const step of [1, 2, 3]) {
      const s = fakeStorage();
      resume.saveResume({ ...draft, lines: cart }, step, "pix", NOW, s);
      const back = resume.loadResume(NOW + MIN, s);
      assert.ok(back, `passo ${step}: nada voltou`);
      assert.equal(back.draft.lines[0].sku, sku.slice(0, 80), "o rascunho guarda o SKU cortado");
      assert.equal(resume.resumeStep(back.reached), step);
      // O que o checkout confere (CheckoutView: cartChanged), com o carrinho inteiro de agora.
      assert.equal(resume.sameCart(back.draft.lines, cart), true, `passo ${step}: o carrinho "mudou"`);
      assert.equal(resume.sameCart(back.draft.lines, [...cart].reverse()), true);
    }
  });
}

test("#409: com o SKU longo, uma troca de verdade continua sendo troca", () => {
  const sku = LONG.padEnd(86, "z");
  const saved = [{ sku: sku.slice(0, 80), qty: 2 }];
  assert.equal(resume.sameCart(saved, [{ sku, qty: 2 }]), true);
  assert.equal(resume.sameCart(saved, [{ sku, qty: 3 }]), false);
  assert.equal(resume.sameCart(saved, [{ sku, qty: 2 }, { sku: SHORT, qty: 1 }]), false);
  assert.equal(resume.sameCart(saved, [{ sku: `x${sku}`, qty: 2 }]), false);
  assert.equal(resume.sameCart(saved, []), false);
  // O checkout compara o rascunho com o carrinho inteiro: o corte fica no sameCart.
  assert.match(code(view), /!sameCart\(r\.draft\.lines, cartRefs\)/);
});

test("#409 P5: o CONTINUAR fica travado até decidir a volta, desde o 1º desenho", () => {
  const v = code(view);
  assert.match(v, /const \[resumeReady, setResumeReady\] = useState\(false\);/);
  assert.match(v, /const actionDisabled = submitting \|\| !resumeReady \|\|/);
  // Só a decisão libera: sem volta, troca de CEP no meio, e o fim da cotação nova.
  assert.equal((v.match(/setResumeReady\(/g) ?? []).length, 1);
  assert.match(v, /const settleResume = \(\) => \{\s*resumeSettled\.current = true;\s*setResumeReady\(true\);\s*\};/);
  // #409: mais a saída de segurança de 5 s; a decisão da cotação nova sai pelo endRestore.
  assert.equal((v.match(/settleResume\(\);/g) ?? []).length, 4);
  assert.doesNotMatch(v, /resumeSettled\.current = true;(?![\s]*setResumeReady)/);
  // Os dois botões do passo (página e barra do celular) usam a mesma trava.
  assert.equal((v.match(/disabled=\{actionDisabled\}/g) ?? []).length, 2);
});

// #409, decisão do CEO (11224): o número do pedido de "juntar" fica no rascunho com 3 condições.
const draftLib = await import("../lib/checkout-draft.ts");
const joinDraft = (joinOrder) => ({ ...draft, mode: "join", joinOrder });

test("#409 joinOrder (a): só dígitos, de 1 a 12; o resto é descartado", () => {
  for (const ok of ["1", "123", "123456789012"]) {
    assert.equal(draftLib.cleanDraft(joinDraft(ok)).joinOrder, ok, `"${ok}" devia ficar`);
  }
  for (const bad of ["", "12a", "abc", "1234567890123", " 12", "12 ", "-1", "1.5", "#12", "١٢", 12, null, ["12"]]) {
    assert.equal(draftLib.cleanDraft(joinDraft(bad)).joinOrder, "", `${JSON.stringify(bad)} devia sair`);
  }
  // O mesmo corte vale ao gravar e ao ler a aba.
  const raw = JSON.stringify({ ...joinDraft("1234567890123"), reached: 2, payment: "pix", savedAt: NOW });
  assert.equal(resume.parseResume(raw, NOW).draft.joinOrder, "");
  const back = resume.parseResume(resume.encodeResume(joinDraft("4321"), 2, "pix", NOW), NOW);
  assert.equal(back.draft.joinOrder, "4321");
});

test("#409 joinOrder (b): o juntar só volta com o joinOption da cotação nova do servidor", () => {
  // Só a cotação que começou depois do rascunho e já terminou decide.
  assert.equal(resume.freshQuote(1, 0, 1), true);
  assert.equal(resume.freshQuote(1, 1, 1), false, "cotação de antes do rascunho");
  assert.equal(resume.freshQuote(2, 1, 1), false, "cotação nova ainda no ar");
  assert.equal(resume.freshQuote(0, 0, 0), false);
  // Sem a opção na cotação nova, a pessoa vai para a Entrega.
  assert.equal(resume.localOutcome(null, false), "gone");
  assert.equal(resume.localOutcome(null, true), "failed");
  assert.equal(resume.localOutcome({ serviceID: -2 }, false), "local");
  const v = code(view);
  assert.match(v, /if \(!freshQuote\(localRun\.current, r\.localAfter, localDone\)\) \{\s*return;\s*\}/);
  assert.match(v, /r\.mode === "join" \? joinOption :/);
  assert.match(v, /outcome = localOutcome\(option, localError\);/);
  assert.match(v, /endRestore\(r, outcome, price\);/);
  assert.match(v, /const end = resumeEnding\(r, outcome, price\);/);
  assert.match(v, /if \(end\.toShip\) \{\s*setMode\("ship"\);\s*\}/);
  assert.match(v, /setStep\(end\.opens\);\s*setReached\(end\.reached\);/);
  // Sumiu ou falhou: Entrega, e o juntar vira envio.
  const run = { source: "local", mode: "join", cep: "", wanted: 0, step: 3, reached: 3 };
  for (const o of ["gone", "failed", "cart"]) {
    const e = resume.resumeEnding(run, o, null);
    assert.equal(e.opens, 1, o);
    assert.equal(e.toShip, true, o);
    assert.equal(e.reached, 1, o);
  }
  const ok = resume.resumeEnding(run, "local", null);
  assert.equal(ok.opens, 3);
  assert.equal(ok.toShip, false);
  // O joinOption é só o da cotação da loja, que vai ao servidor pelo /api/frete com a conta da sessão.
  assert.match(v, /const joinOption = local\.find\(\(s\) => isJoin\(s\.serviceID\)\) \?\? null;/);
  assert.match(v, /quote\("", payloadLines, payment\)\s*\.then\(\(services\) => \{/);
  assert.match(v, /if \(!found\.some\(\(s\) => isJoin\(s\.serviceID\)\)\) \{\s*setMode\(\(m\) => \(m === "join" \? "ship" : m\)\);/);
  assert.match(read("lib/checkout.ts"), /export async function quoteShipping\([\s\S]{0,200}fetch\("\/api\/frete"/);
  const route = read("app/api/frete/route.ts");
  assert.match(route, /const session = await noLimite\(sessionUser\(\), LIMITE_CONTA_MS\);/);
  assert.match(route, /comContaDaSessao\(payload, session\?\.user\.id\)/);
});

test("#409 joinOrder (c): o número da volta não vai a evento, console, URL nem log", () => {
  // Só a aba guarda, na chave da volta.
  const s = fakeStorage();
  resume.saveResume(joinDraft("987654"), 2, "pix", NOW, s);
  assert.deepEqual(s.log, [["set", resume.RESUME_KEY]]);
  // Os dois trechos da volta: ler o rascunho e decidir o passo.
  const v = code(view);
  const take = v.slice(v.indexOf("let r = pendingRestore;"), v.indexOf("[importing, lines.length, pendingRestore, appTick]"));
  // #409: o fim da volta (endRestore) fica logo antes da decisão e entra no mesmo trecho.
  const decide = v.slice(v.indexOf("const endRestore ="), v.indexOf("[restoring, quoting, carriers"));
  assert.ok(take.length > 500 && decide.length > 500);
  for (const part of [take, decide]) {
    assert.doesNotMatch(part, /console\.|router\.|history\.|location|gtag|dataLayer|fbq|fetch\(|Sentry/);
    assert.doesNotMatch(part, /track\w*\([^;]*join/i);
  }
  // O evento da volta leva só o passo (teste "(b)" acima) e é o único evento desses trechos.
  assert.equal((decide.match(/track\w*\(/g) ?? []).length, 1);
  assert.equal((take.match(/track\w*\(/g) ?? []).length, 0);
});
