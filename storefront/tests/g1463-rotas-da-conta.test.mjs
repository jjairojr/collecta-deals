// G1463: as rotas da conta (entrar, criar, sair, me, cupons, indicação) e a troca do carrinho
// do app gravam ou apagam o cookie da sessão e não tinham teste. Aqui elas rodam como no Next,
// com o servidor da conta simulado (tRPC) e um pote de cookies falso. Só teste: o código não muda.
import "./hooks.mjs";
import { registerHooks } from "node:module";
import test from "node:test";
import assert from "node:assert/strict";

const COOKIES = `data:text/javascript,export async function cookies(){return globalThis.__jar}`;
const NAVIGATION = `data:text/javascript,export function redirect(url){const e=new Error("NEXT_REDIRECT");e.redirectTo=url;throw e}`;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "next/headers") {
      return { url: COOKIES, shortCircuit: true };
    }
    if (spec === "next/navigation") {
      return { url: NAVIGATION, shortCircuit: true };
    }
    return next(spec, ctx);
  },
});

process.env.COLLECTA_API = "http://conta/";
const entrar = await import("../app/api/conta/entrar/route.ts");
const criar = await import("../app/api/conta/criar/route.ts");
const sair = await import("../app/api/conta/sair/route.ts");
const me = await import("../app/api/conta/me/route.ts");
const cupons = await import("../app/api/conta/cupons/route.ts");
const indicacao = await import("../app/api/conta/indicacao/route.ts");
const doApp = await import("../app/api/carrinho/app/route.ts");
const { decodeCart } = await import("../lib/inapp.ts");

const SESSAO = "collecta_session";
const HANDOFF = "collecta_handoff";

/** O pote de cookies da requisição: o que chegou e o que a rota gravou. */
function pote(chegou = {}) {
  const valores = new Map(Object.entries(chegou));
  const gravados = [];
  globalThis.__jar = {
    get: (nome) => (valores.has(nome) ? { name: nome, value: valores.get(nome) } : undefined),
    set: (nome, valor, opcoes) => {
      gravados.push({ nome, valor, opcoes });
      valores.set(nome, valor);
    },
  };
  return gravados;
}

const USUARIO = {
  id: "u1",
  username: "ana",
  displayName: "Ana",
  isGuest: false,
  email: "ana@exemplo.com",
  city: "Goiânia",
  state: "GO",
  whatsapp: null,
  mainGameId: 3,
};
const ok = (json) => Response.json({ result: { data: { json } } });
const erro = (message, httpStatus) => Response.json({ error: { json: { message, data: { httpStatus } } } }, { status: httpStatus });

/** O servidor da conta simulado. `respostas` diz o que cada procedimento devolve. */
function servidor(respostas) {
  const chamadas = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const proc = u.pathname.replace(/^\/(trpc\/)?/, "");
    const auth = new Headers(init.headers).get("Authorization");
    const body = init.body ? JSON.parse(init.body) : undefined;
    const input = u.searchParams.get("input");
    chamadas.push({ proc, auth, body, input: input ? JSON.parse(input).json : undefined });
    const r = respostas[proc];
    if (r === undefined) {
      throw new Error(`procedimento inesperado: ${proc}`);
    }
    return typeof r === "function" ? r(chamadas.at(-1)) : r();
  };
  return chamadas;
}

const post = (url, body) =>
  new Request(url, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });

const cookieDaSessao = (gravados) => gravados.filter((g) => g.nome === SESSAO);

test("entrar: e-mail em minúsculas, cookie da sessão seguro e só os dados públicos", async () => {
  const gravados = pote();
  const chamadas = servidor({ "auth.login": () => ok({ token: "tok-1", user: USUARIO }) });
  const res = await entrar.POST(post("http://site/api/conta/entrar", { email: "  Ana@Exemplo.COM ", password: "segredo12" }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(chamadas[0].body, { json: { email: "ana@exemplo.com", password: "segredo12" } });
  const [cookie, ...outros] = cookieDaSessao(gravados);
  assert.equal(outros.length, 0);
  assert.equal(cookie.valor, "tok-1");
  assert.equal(cookie.opcoes.httpOnly, true);
  assert.equal(cookie.opcoes.sameSite, "lax");
  assert.equal(cookie.opcoes.path, "/");
  assert.ok(cookie.opcoes.maxAge > 0);
  assert.deepEqual((await res.json()).user, {
    id: "u1",
    username: "ana",
    displayName: "Ana",
    email: "ana@exemplo.com",
    whatsapp: null,
  });
});

test("entrar: conta convidada recebe 403 e não ganha cookie", async () => {
  const gravados = pote();
  servidor({ "auth.login": () => ok({ token: "tok-convidado", user: { ...USUARIO, isGuest: true } }) });
  const res = await entrar.POST(post("http://site/api/conta/entrar", { email: "a@b.com", password: "segredo12" }));
  assert.equal(res.status, 403);
  assert.deepEqual(gravados, []);
});

test("entrar: sem e-mail, sem senha ou corpo quebrado dá 400 sem chamar o servidor", async () => {
  for (const corpo of [{ email: "a@b.com" }, { password: "segredo12" }, "{quebrado", "[1]"]) {
    const gravados = pote();
    const chamadas = servidor({});
    const res = await entrar.POST(post("http://site/api/conta/entrar", corpo));
    assert.equal(res.status, 400, JSON.stringify(corpo));
    assert.deepEqual(chamadas, []);
    assert.deepEqual(gravados, []);
  }
});

test("entrar: senha errada e servidor fora do ar não gravam cookie", async () => {
  let gravados = pote();
  servidor({ "auth.login": () => erro("E-mail ou senha incorretos", 401) });
  let res = await entrar.POST(post("http://site/api/conta/entrar", { email: "a@b.com", password: "errada123" }));
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, "E-mail ou senha incorretos");
  assert.deepEqual(gravados, []);

  gravados = pote();
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  res = await entrar.POST(post("http://site/api/conta/entrar", { email: "a@b.com", password: "segredo12" }));
  assert.equal(res.status, 502);
  assert.equal((await res.json()).error, "conta indisponível no momento");
  assert.deepEqual(gravados, []);
});

test("criar: senha com menos de 8 dá 400 sem chamar o servidor", async () => {
  const gravados = pote();
  const chamadas = servidor({});
  const res = await criar.POST(post("http://site/api/conta/criar", { email: "a@b.com", password: "1234567" }));
  assert.equal(res.status, 400);
  assert.deepEqual(chamadas, []);
  assert.deepEqual(gravados, []);
});

test("criar: e-mail em minúsculas, nome até 40, código de indicação em maiúsculas e cookie", async () => {
  const gravados = pote();
  const chamadas = servidor({ "auth.register": () => ok({ token: "tok-novo", user: USUARIO }) });
  const res = await criar.POST(
    post("http://site/api/conta/criar", {
      email: " Novo@Exemplo.com",
      password: "12345678",
      displayName: "x".repeat(50),
      referralCode: " abc234 ",
    }),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(chamadas[0].body.json, {
    email: "novo@exemplo.com",
    password: "12345678",
    displayName: "x".repeat(40),
    referralCode: "ABC234",
  });
  assert.deepEqual(
    cookieDaSessao(gravados).map((g) => g.valor),
    ["tok-novo"],
  );
});

test("criar: sem nome e sem código, os campos não vão; erro do servidor não grava cookie", async () => {
  let gravados = pote();
  const chamadas = servidor({ "auth.register": () => ok({ token: "t", user: USUARIO }) });
  await criar.POST(post("http://site/api/conta/criar", { email: "a@b.com", password: "12345678" }));
  assert.deepEqual(Object.keys(chamadas[0].body.json).sort(), ["email", "password"]);

  gravados = pote();
  servidor({ "auth.register": () => erro("E-mail já cadastrado", 409) });
  const res = await criar.POST(post("http://site/api/conta/criar", { email: "a@b.com", password: "12345678" }));
  assert.equal(res.status, 409);
  assert.deepEqual(gravados, []);
});

test("sair: avisa o servidor com o token e apaga o cookie, mesmo se o servidor falhar", async () => {
  for (const resposta of [() => ok({ ok: true }), () => erro("falhou", 500)]) {
    const gravados = pote({ [SESSAO]: "tok-1" });
    const chamadas = servidor({ "auth.logout": resposta });
    const res = await sair.POST();
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ok: true });
    assert.equal(chamadas[0].auth, "Bearer tok-1");
    const [apagado] = cookieDaSessao(gravados);
    assert.equal(apagado.valor, "");
    assert.equal(apagado.opcoes.maxAge, 0);
  }
});

test("sair: sem sessão não chama o servidor e apaga o cookie do mesmo jeito", async () => {
  const gravados = pote();
  const chamadas = servidor({});
  await sair.POST();
  assert.deepEqual(chamadas, []);
  assert.equal(cookieDaSessao(gravados)[0].opcoes.maxAge, 0);
});

test("me: sem cookie, convidado ou servidor fora dá user null; com conta, só os dados públicos", async () => {
  pote();
  let chamadas = servidor({});
  assert.deepEqual(await (await me.GET()).json(), { user: null });
  assert.deepEqual(chamadas, []);

  pote({ [SESSAO]: "tok-convidado" });
  servidor({ "auth.me": () => ok({ ...USUARIO, isGuest: true }) });
  assert.deepEqual(await (await me.GET()).json(), { user: null });

  pote({ [SESSAO]: "tok-1" });
  servidor({ "auth.me": () => erro("sessão expirada", 401) });
  assert.deepEqual(await (await me.GET()).json(), { user: null });

  pote({ [SESSAO]: "tok-1" });
  chamadas = servidor({ "auth.me": () => ok(USUARIO) });
  const res = await me.GET();
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(chamadas[0].auth, "Bearer tok-1");
  assert.equal((await res.json()).user.city, undefined);
});

test("cupons: sem conta dá 401; com conta, só os liberados e ainda não usados", async () => {
  pote();
  servidor({});
  assert.equal((await cupons.GET()).status, 401);

  pote({ [SESSAO]: "tok-1" });
  const cupom = (id, unlockedAt, usedAt) => ({
    id,
    code: `IND-${id}`,
    kind: "REFERRER",
    valueCents: 1000,
    minOrderCents: 10000,
    unlockedAt,
    usedAt,
    referredUsername: null,
  });
  servidor({
    "auth.me": () => ok(USUARIO),
    "referral.me": () =>
      ok({
        minOrderCents: 10000,
        coupons: [cupom("a", "2026-12-01", null), cupom("b", null, null), cupom("c", "2026-12-01", "2026-12-02")],
      }),
  });
  const res = await cupons.GET();
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    coupons: [{ id: "a", code: "IND-a", valueCents: 1000, minOrderCents: 10000 }],
    minOrderCents: 10000,
  });
});

test("indicação: código fora do formato não chama o servidor; o válido vai em maiúsculas", async () => {
  let chamadas = servidor({});
  for (const code of ["", "ABC12", "ABC2345", "ABC10I"]) {
    const res = await indicacao.GET(new Request(`http://site/api/conta/indicacao?code=${code}`));
    assert.deepEqual(await res.json(), { ok: false, reason: "Código inválido" }, code);
  }
  assert.deepEqual(chamadas, []);

  chamadas = servidor({ "referral.check": () => ok({ ok: true, ownerId: "u9", ownerUsername: "bia" }) });
  const res = await indicacao.GET(new Request("http://site/api/conta/indicacao?code=%20abc234%20"));
  assert.equal((await res.json()).ownerUsername, "bia");
  assert.deepEqual(chamadas[0].input, { code: "ABC234" });
});

const redirecionou = async (promessa) => {
  try {
    await promessa;
  } catch (e) {
    if (e.redirectTo) {
      return e.redirectTo;
    }
    throw e;
  }
  assert.fail("a rota devia redirecionar");
};

test("carrinho do app: troca que falha volta com erro=1 e não grava cookie nenhum", async () => {
  for (const resposta of [
    () => Response.json({ message: "link vencido" }, { status: 410 }),
    () => {
      throw new TypeError("fetch failed");
    },
  ]) {
    const gravados = pote();
    servidor({ "store/handoff/exchange": resposta });
    const destino = await redirecionou(doApp.GET(new Request("http://site/api/carrinho/app?code=XYZ")));
    assert.equal(destino, "/carrinho?origem=app&erro=1");
    assert.deepEqual(gravados, []);
  }
});

test("carrinho do app: a troca certa grava a sessão e as linhas, e o código vai no corpo", async () => {
  let gravados = pote();
  const chamadas = servidor({
    "store/handoff/exchange": () => Response.json({ token: "tok-app", lines: [{ sku: "s1", qty: 2 }] }),
  });
  const destino = await redirecionou(doApp.GET(new Request("http://site/api/carrinho/app?code=XYZ")));
  assert.equal(destino, "/carrinho?origem=app");
  assert.deepEqual(chamadas[0].body, { code: "XYZ" });
  assert.deepEqual(
    cookieDaSessao(gravados).map((g) => g.valor),
    ["tok-app"],
  );
  const handoff = gravados.find((g) => g.nome === HANDOFF);
  assert.deepEqual(decodeCart(handoff.valor), [{ sku: "s1", qty: 2 }]);
  assert.equal(handoff.opcoes.httpOnly, true);

  // Sem token (visitante no app): só as linhas, sem cookie de sessão.
  gravados = pote();
  servidor({ "store/handoff/exchange": () => Response.json({ token: null, lines: [{ sku: "s1", qty: 1 }] }) });
  await redirecionou(doApp.GET(new Request("http://site/api/carrinho/app?code=XYZ")));
  assert.deepEqual(cookieDaSessao(gravados), []);
  assert.equal(gravados.filter((g) => g.nome === HANDOFF).length, 1);
});
