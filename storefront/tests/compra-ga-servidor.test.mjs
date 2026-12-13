import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";

const { gaIds, gaClientId, gaSessionId, gaSessionCookieName, cookieValue } = await import("../lib/ga-cookie.ts");

test("client_id sai do cookie _ga", () => {
  assert.equal(gaClientId("GA1.1.1234567890.1765400000"), "1234567890.1765400000");
  assert.equal(gaClientId("GA1.2.987.654"), "987.654");
  assert.equal(gaClientId(""), "");
  assert.equal(gaClientId("fb.1.1700000000.123"), "");
  assert.equal(gaClientId("GA1.1.abc.123"), "");
});

test("session_id sai do cookie da sessão, nos dois formatos", () => {
  assert.equal(gaSessionId("GS1.1.1765480000.3.1.1765480100.0.0.0"), "1765480000");
  assert.equal(gaSessionId("GS2.1.s1765480000$o3$g1$t1765480100$j0$l0$h0"), "1765480000");
  assert.equal(gaSessionId("GS2.1.o3$g1"), "");
  assert.equal(gaSessionId("XX.1.1765480000"), "");
  assert.equal(gaSessionId(""), "");
});

test("o cookie da sessão tem o nome do id de medição", () => {
  assert.equal(gaSessionCookieName("G-ABC123"), "_ga_ABC123");
  assert.equal(gaSessionCookieName(undefined), "");
  assert.equal(gaSessionCookieName("UA-1"), "");
});

test("o pedido leva os dois ids, e nada quebra sem cookie", () => {
  const header = "_fbp=fb.1.1.2; _ga=GA1.1.111.222; _ga_ABC123=GS2.1.s333$o1$g0; outro=%E0%A4%A";
  assert.deepEqual(gaIds(header, "G-ABC123"), { gaClientId: "111.222", gaSessionId: "333" });
  assert.deepEqual(gaIds("", "G-ABC123"), { gaClientId: "", gaSessionId: "" });
  assert.deepEqual(gaIds(header, undefined), { gaClientId: "111.222", gaSessionId: "" });
  // cookie com codificação quebrada não derruba o pedido
  assert.equal(cookieValue(header, "outro"), "");
  assert.equal(cookieValue(header, "_fbp"), "fb.1.1.2");
});

test("navegador da equipe grava o cookie que tira a compra do GA pelo servidor", async () => {
  const vm = await import("node:vm");
  const { measureBootScript, OPT_OUT_COOKIE } = await import("../lib/measure.ts");
  const run = (url, stored) => {
    const store = new Map(stored ? [["collecta.nao-medir", "1"]] : []);
    const w = {
      location: new URL(url),
      localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) },
      document: { cookie: "" },
    };
    vm.runInNewContext(measureBootScript(["www.collectatcg.com.br", "collectatcg.com.br"], "G-TESTE"), { window: w, URLSearchParams });
    return w.document.cookie;
  };
  assert.match(run("https://www.collectatcg.com.br/?nao-medir=1"), new RegExp(`^${OPT_OUT_COOKIE}=1;`));
  assert.match(run("https://www.collectatcg.com.br/", true), new RegExp(`^${OPT_OUT_COOKIE}=1;`));
  assert.match(run("https://www.collectatcg.com.br/"), new RegExp(`^${OPT_OUT_COOKIE}=;max-age=0`));
  assert.match(run("https://www.collectatcg.com.br/?nao-medir=0", true), new RegExp(`^${OPT_OUT_COOKIE}=;max-age=0`));
  // sem document (teste antigo, navegador estranho): a decisão continua valendo
  const w = { location: new URL("https://www.collectatcg.com.br/?nao-medir=1"), localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  vm.runInNewContext(measureBootScript(["www.collectatcg.com.br"], "G-TESTE"), { window: w, URLSearchParams });
  assert.equal(w.__collectaMedir, false);
});
