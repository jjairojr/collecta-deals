import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// G906: o link de complemento leva ao checkout em "juntar" sem o número do pedido no
// endereço (o GA4 e o Pixel mandam o endereço inteiro em cada evento). O código do
// link também sai do endereço: ele leva ao número pela API pública.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const view = read("components/checkout/CheckoutView.tsx");
const complement = read("components/checkout/ComplementView.tsx");
const checkoutPage = read("app/checkout/page.tsx");
const cart = read("lib/cart.tsx");
const {
  JOIN_KEY,
  JOIN_TTL_MS,
  TAB_CHECKOUT_KEY,
  COMPLEMENT_COOKIE,
  COMPLEMENT_COOKIE_MAX_AGE,
  saveJoinOrder,
  readJoinOrder,
  clearJoinOrder,
  checkoutWithoutJoin,
  isComplementToken,
} = await import("../lib/join-handoff.ts");

function storage() {
  const m = new Map();
  return {
    keys: () => [...m.keys()],
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

const T0 = 1_766_300_000_000;
const MIN = 60 * 1000;

test("o número fica numa chave só do sessionStorage, com a hora, e sai quando o pedido é criado", () => {
  const s = storage();
  saveJoinOrder(48213, T0, s);
  assert.deepEqual(s.keys(), [JOIN_KEY]);
  assert.deepEqual(JSON.parse(s.getItem(JOIN_KEY)), { order: "48213", savedAt: T0 });
  assert.equal(readJoinOrder(T0, s), "48213");
  // Ler não apaga: recarregar o checkout continua em "juntar".
  assert.equal(readJoinOrder(T0 + MIN, s), "48213");
  clearJoinOrder(s);
  assert.deepEqual(s.keys(), []);
  assert.equal(readJoinOrder(T0, s), null);
});

test("a chave vale 30 min, o mesmo do cookie; vencida, é apagada na leitura", () => {
  assert.equal(JOIN_TTL_MS, 30 * MIN);
  assert.equal(COMPLEMENT_COOKIE_MAX_AGE * 1000, JOIN_TTL_MS);
  const s = storage();
  saveJoinOrder(48213, T0, s);
  assert.equal(readJoinOrder(T0 + 30 * MIN, s), "48213", "no limite ainda vale");
  assert.equal(readJoinOrder(T0 + 30 * MIN + 1, s), null, "passou de 30 min");
  assert.deepEqual(s.keys(), [], "vencida sai da aba");
  // Hora no futuro (relógio mexido) também não vale.
  saveJoinOrder(48213, T0 + MIN, s);
  assert.equal(readJoinOrder(T0, s), null);
  assert.deepEqual(s.keys(), []);
  // O formato antigo (só o número) e JSON quebrado são apagados sem erro.
  for (const old of ["48213", "{", "null", "[]", '{"order":48213,"savedAt":1}', `{"order":"48213"}`]) {
    s.setItem(JOIN_KEY, old);
    assert.equal(readJoinOrder(T0, s), null, old);
    assert.deepEqual(s.keys(), [], old);
  }
});

test("só número de pedido entra e sai da chave", () => {
  for (const bad of ["", "12a", "-3", "1.5", " 12", "1234567890123", "<script>"]) {
    const s = storage();
    saveJoinOrder(bad, T0, s);
    assert.deepEqual(s.keys(), [], `não guarda ${JSON.stringify(bad)}`);
    s.setItem(JOIN_KEY, JSON.stringify({ order: bad, savedAt: T0 }));
    assert.equal(readJoinOrder(T0, s), null, `não lê ${JSON.stringify(bad)}`);
  }
  // Sem armazenamento (navegador fechado para isso), nada quebra.
  saveJoinOrder(7, T0, null);
  assert.equal(readJoinOrder(T0, null), null);
  clearJoinOrder(null);
  const broken = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
  saveJoinOrder(7, T0, broken);
  assert.equal(readJoinOrder(T0, broken), null);
  clearJoinOrder(broken);
});

test("o ?join= antigo volta para /checkout sem ele, com o resto do endereço", () => {
  assert.equal(checkoutWithoutJoin({}), null);
  assert.equal(checkoutWithoutJoin({ origem: "link" }), null);
  assert.equal(checkoutWithoutJoin({ join: "48213" }), "/checkout");
  assert.equal(checkoutWithoutJoin({ join: "" }), "/checkout");
  assert.equal(checkoutWithoutJoin({ join: ["1", "2"] }), "/checkout");
  const out = checkoutWithoutJoin({ join: "48213", "nao-medir": "1", utm_source: ["a", "b"], vazio: undefined });
  assert.equal(out, "/checkout?nao-medir=1&utm_source=a&utm_source=b");
  assert.ok(!out.includes("48213"));
  // Na página, antes de tudo (antes até do carrinho do link).
  assert.match(checkoutPage, /const sp = await searchParams;\s*(\/\/[^\n]*\n\s*)*const clean = checkoutWithoutJoin\(sp\);\s*if \(clean\) \{\s*redirect\(clean\);/);
  assert.ok(!/sp\.join|joinOrder=/.test(checkoutPage), "a página não lê nem passa o número");
});

test("o complemento guarda o número e abre /checkout sem ?join=", () => {
  assert.match(complement, /saveJoinOrder\(orderNumber\);\s*router\.replace\("\/checkout"\);/);
  assert.ok(!complement.includes("join="), "nenhum ?join= no complemento");
  // Sem código (cookie expirou, página aberta direto): tela de link expirado, sem buscar nada.
  assert.match(complement, /if \(!token\) \{[^}]*setState\(\{ kind: "expired" \}\);\s*return;\s*\}\s*fetch\(/);
  // Nenhum outro lugar monta o ?join=.
  const files = ["app", "components", "lib"].flatMap((dir) =>
    readdirSync(path.join(root, dir), { recursive: true })
      .filter((f) => /\.tsx?$/.test(f))
      .map((f) => path.join(dir, f)),
  );
  assert.ok(files.length > 100);
  // (Em texto entre aspas; os comentários que explicam a troca citam o ?join= antigo.)
  assert.deepEqual(files.filter((f) => /["'`][^"'`\n]*[?&]join=/.test(read(f))), []);
  // A chave só é escrita por join-handoff.
  assert.deepEqual(files.filter((f) => read(f).includes("collecta.juntar")), ["lib/join-handoff.ts"]);
});

test("o checkout lê a chave ao abrir e apaga quando o pedido é criado", () => {
  assert.ok(!/initialJoin|joinOrder\?: string/.test(view), "o número não vem mais pelo endereço");
  assert.match(view, /useState<Mode>\("ship"\)/);
  assert.match(view, /const \[joinOrder, setJoinOrder\] = useState\(""\);/);
  assert.match(
    view,
    /useEffect\(\(\) => \{\s*const order = readJoinOrder\(\);\s*if \(order\) \{\s*setMode\("join"\);\s*setJoinOrder\(order\);\s*\}\s*\}, \[\]\);/,
  );
  // Apaga no pedido criado, antes do cartão no site e antes de sair para o Mercado Pago.
  const created = view.slice(view.indexOf("if (res.ok && data.initPoint) {"));
  const clear = created.indexOf("clearJoinOrder();");
  assert.ok(clear > 0, "apaga no pedido criado");
  assert.ok(clear < created.indexOf("if (data.cardForm)"), "antes do cartão no site");
  assert.ok(clear < created.indexOf("window.location.assign(data.initPoint)"), "antes do Mercado Pago");
  // Fora o pedido criado, só a troca de entrega pela pessoa apaga (recarregar não volta ao "juntar").
  assert.equal(view.split("clearJoinOrder()").length - 1, 2);
  assert.match(
    view,
    /const pickMode = \(m: Mode\) => \{\s*setMode\(m\);\s*setNotice\(null\);\s*if \(m !== "join"\) \{\s*(\/\/[^\n]*\n\s*)*clearJoinOrder\(\);\s*\}\s*\};/,
  );
  // Um só lugar põe o checkout em "juntar" pela chave.
  assert.equal(view.split("readJoinOrder(").length - 1, 1);
});

test("carrinho vazio apaga a chave, depois de o carrinho guardado carregar", () => {
  const clear = cart.indexOf("clearJoinOrder();");
  const loaded = cart.indexOf("hydrated.current = true;");
  assert.ok(clear > 0 && loaded > 0);
  assert.match(cart, /useEffect\(\(\) => \{\s*if \(hydrated\.current && all\.length === 0\) \{\s*clearJoinOrder\(\);\s*\}\s*\}, \[all\]\);/);
  // Antes do efeito que marca o carrinho como carregado: no 1º desenho (vazio) ainda não apaga.
  assert.ok(clear < loaded, "o 1º desenho, ainda vazio, não apaga");
  assert.equal(cart.split("clearJoinOrder()").length - 1, 1);
});

test("aba com o checkout guardado (#409) e o link de complemento: ganha o link, o mais novo", async () => {
  const s = storage();
  // O que a #409 deixa na aba: o checkout guardado, em "frete", 5 min antes.
  s.setItem(TAB_CHECKOUT_KEY, JSON.stringify({ mode: "ship", joinOrder: "", reached: 3, payment: "pix", savedAt: T0 - 5 * MIN }));
  saveJoinOrder(48213, T0, s);
  // Só o "juntar" fica: a volta da aba não tem o que aplicar e não chama setMode depois.
  assert.deepEqual(s.keys(), [JOIN_KEY]);
  assert.equal(readJoinOrder(T0 + MIN, s), "48213");
  // A ordem importa: o guardado sai antes de o número entrar.
  assert.match(read("lib/join-handoff.ts"), /store\.removeItem\(TAB_CHECKOUT_KEY\);\s*store\.setItem\(JOIN_KEY,/);
  // Número inválido não mexe no guardado.
  const t = storage();
  t.setItem(TAB_CHECKOUT_KEY, "x");
  saveJoinOrder("abc", T0, t);
  assert.deepEqual(t.keys(), [TAB_CHECKOUT_KEY]);
  // Com a #409 na main, a chave é a mesma e a volta da aba não acha nada.
  if (existsSync(path.join(root, "lib/checkout-resume.ts"))) {
    const { RESUME_KEY, loadResume } = await import("../lib/checkout-resume.ts");
    assert.equal(RESUME_KEY, TAB_CHECKOUT_KEY);
    assert.equal(loadResume(T0 + MIN, s), null);
  } else {
    assert.equal(TAB_CHECKOUT_KEY, "collecta.checkout.v1");
  }
});

test("o código do link não fica no endereço da página que mede", () => {
  const dir = "app/complemento/[token]";
  assert.ok(!existsSync(path.join(root, dir, "page.tsx")), "/complemento/<código> não é página (o GA e o Pixel não carregam)");
  const page = read("app/complemento/page.tsx");
  assert.match(page, /\(await cookies\(\)\)\.get\(COMPLEMENT_COOKIE\)\?\.value/);
  assert.match(page, /token=\{isComplementToken\(token\) \? token : ""\}/);
  assert.ok(!/params/.test(page), "a página não lê o endereço");
  assert.equal(COMPLEMENT_COOKIE, "collecta_complemento");
  // O mesmo formato da rota /api/complemento/[token].
  for (const ok of ["abc", "A-b_9", "x".repeat(200)]) assert.ok(isComplementToken(ok), ok);
  for (const bad of ["", "x".repeat(201), "a/b", "a b", "a.b", undefined, 3]) assert.ok(!isComplementToken(bad), String(bad));
  assert.match(read("app/api/complemento/[token]/route.ts"), /\^\[A-Za-z0-9_-\]\{1,200\}\$/);
});

test("o 307 do link leva o cookie (httpOnly, só /complemento, 30 min) e não leva o código", async () => {
  const { GET } = await import("../app/complemento/[token]/route.ts");
  const call = (url, token) => GET(new Request(url), { params: Promise.resolve({ token }) });
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const res = await call("https://collectatcg.com.br/complemento/Ab-9_x?nao-medir=1", "Ab-9_x");
    assert.equal(res.status, 307);
    assert.equal(res.headers.get("location"), "https://collectatcg.com.br/complemento?nao-medir=1");
    const cookies = res.headers.getSetCookie();
    assert.equal(cookies.length, 1);
    const parts = cookies[0].split(/;\s*/);
    assert.equal(parts[0], `${COMPLEMENT_COOKIE}=Ab-9_x`);
    const attrs = new Map(parts.slice(1).map((p) => { const [k, ...v] = p.split("="); return [k.toLowerCase(), v.join("=")]; }));
    assert.ok(attrs.has("httponly"), "httpOnly");
    assert.equal(attrs.get("path"), "/complemento");
    assert.equal(attrs.get("max-age"), "1800");
    assert.equal(attrs.get("samesite")?.toLowerCase(), "lax");
    assert.ok(attrs.has("secure"), "secure no ar");

    // Sem query, o destino é /complemento puro.
    const plain = await call("https://collectatcg.com.br/complemento/abc", "abc");
    assert.equal(plain.headers.get("location"), "https://collectatcg.com.br/complemento");

    // Código fora do formato: vai para /complemento (link expirado), sem cookie.
    const bad = await call("https://collectatcg.com.br/complemento/a.b", "a.b");
    assert.equal(bad.status, 307);
    assert.equal(bad.headers.get("location"), "https://collectatcg.com.br/complemento");
    assert.deepEqual(bad.headers.getSetCookie(), []);
  } finally {
    process.env.NODE_ENV = env;
  }
  const route = read("app/complemento/[token]/route.ts");
  assert.ok(!/next\/navigation|cookies\(\)/.test(route), "o cookie vai na própria resposta");
});
