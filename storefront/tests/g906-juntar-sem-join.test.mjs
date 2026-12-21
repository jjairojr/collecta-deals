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
const {
  JOIN_KEY,
  COMPLEMENT_COOKIE,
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

test("o número fica numa chave só do sessionStorage e sai quando o pedido é criado", () => {
  const s = storage();
  saveJoinOrder(48213, s);
  assert.deepEqual(s.keys(), [JOIN_KEY]);
  assert.equal(readJoinOrder(s), "48213");
  // Ler não apaga: recarregar o checkout continua em "juntar".
  assert.equal(readJoinOrder(s), "48213");
  clearJoinOrder(s);
  assert.deepEqual(s.keys(), []);
  assert.equal(readJoinOrder(s), null);
});

test("só número de pedido entra e sai da chave", () => {
  for (const bad of ["", "12a", "-3", "1.5", " 12", "1234567890123", "<script>"]) {
    const s = storage();
    saveJoinOrder(bad, s);
    assert.deepEqual(s.keys(), [], `não guarda ${JSON.stringify(bad)}`);
    s.setItem(JOIN_KEY, bad);
    assert.equal(readJoinOrder(s), null, `não lê ${JSON.stringify(bad)}`);
  }
  // Sem armazenamento (navegador fechado para isso), nada quebra.
  saveJoinOrder(7, null);
  assert.equal(readJoinOrder(null), null);
  clearJoinOrder(null);
  const broken = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
  saveJoinOrder(7, broken);
  assert.equal(readJoinOrder(broken), null);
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
  assert.equal(view.split("clearJoinOrder()").length - 1, 1, "só no pedido criado");
});

test("o código do link não fica no endereço da página que mede", () => {
  const dir = "app/complemento/[token]";
  assert.ok(!existsSync(path.join(root, dir, "page.tsx")), "/complemento/<código> não é página (o GA e o Pixel não carregam)");
  const route = read(`${dir}/route.ts`);
  assert.match(route, /jar\.set\(COMPLEMENT_COOKIE, token, \{[^}]*httpOnly: true,[^}]*path: "\/complemento",/);
  assert.match(route, /if \(isComplementToken\(token\)\)/);
  // O destino é /complemento com o resto do endereço (?nao-medir=1), nunca o código.
  assert.match(route, /redirect\(`\/complemento\$\{new URL\(req\.url\)\.search\}`\);/);
  assert.equal(route.match(/redirect\(/g).length, 1);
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
