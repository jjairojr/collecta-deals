import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

process.env.STOREFRONT_API = "http://servidor.teste";
process.env.STOREFRONT_TOKEN = "teste";

const fake = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });

// A página de verdade, com a sessão de uma conta de exemplo no lugar do cookie.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "@/lib/session") {
      return fake(
        'export const sessionUser = async () => ({ token: "t", user: { id: "conta-1", name: "Ana", email: "ana@example.com" } })',
      );
    }
    if (spec === "next/navigation" || spec === "next/link") {
      return next(`${spec}.js`, ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) {
      return next(url, ctx);
    }
    const { outputText } = ts.transpileModule(readFileSync(fileURLToPath(url), "utf8"), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { default: PedidosPage } = await import("../app/conta/pedidos/page.tsx");
const { renderToStaticMarkup } = await import("react-dom/server");

async function abrir(pedidos) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return Response.json(pedidos);
  };
  const html = renderToStaticMarkup(await PedidosPage());
  return { calls, html };
}

test("meus pedidos: a busca leva só o id da conta", async () => {
  const { calls } = await abrir([]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://servidor.teste/api/orders?collectaUserId=conta-1");
  assert.equal(calls[0].init.body, undefined);
  assert.doesNotMatch(JSON.stringify([calls[0].url, [...calls[0].init.headers]]), /mail|ana|@|%40/i);
});

test("meus pedidos: a lista vazia diz onde achar a compra feita sem entrar", async () => {
  const { html } = await abrir([]);
  const text = html.replace(/<[^>]+>/g, "");
  assert.ok(
    text.includes(
      "Aqui aparecem os pedidos feitos com você dentro da conta. Comprou sem entrar? Abra o pedido pelo link dele ou fale com a gente no WhatsApp.",
    ),
  );
  assert.match(html, /<a href="https:\/\/wa\.me\/\d+\?text=[^"]+"[^>]*>WhatsApp<\/a>/);
});

test("meus pedidos: pedido da conta aparece com o link dele", async () => {
  const { html } = await abrir([
    {
      id: "p1",
      number: 7,
      status: "paid",
      createdAt: "2026-12-01T12:00:00Z",
      lines: [{ name: "Carta", qty: 1, meta: "" }],
      totals: { totalBRL: 10, discountBRL: 0 },
    },
  ]);
  assert.match(html, /PEDIDO #7/);
  assert.match(html, /href="\/pedido\/p1"/);
  assert.doesNotMatch(html, /Aqui aparecem/);
});
