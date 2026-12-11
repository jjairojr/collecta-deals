import test from "node:test";
import assert from "node:assert/strict";
import config from "../next.config.mjs";

test("todas as páginas saem com nosniff e sem abrir dentro de outro site; pedido e complemento, com a origem curta", async () => {
  const rules = await config.headers();
  assert.deepEqual(rules, [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        // Só frame-ancestors: outra diretiva aqui poderia barrar pagamento, Google ou Meta.
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
      ],
    },
    // Endereço com código: a página seguinte vê só o domínio da loja.
    { source: "/pedido/:path*", headers: [{ key: "Referrer-Policy", value: "strict-origin" }] },
    { source: "/complemento/:path*", headers: [{ key: "Referrer-Policy", value: "strict-origin" }] },
  ]);
});
