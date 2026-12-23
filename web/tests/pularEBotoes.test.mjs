import assert from "node:assert/strict";
import { after, test } from "node:test";
import { readFileSync } from "node:fs";
import { createServer } from "vite";

const vite = await createServer({ server: { middlewareMode: true, hmr: false }, appType: "custom", logLevel: "error", optimizeDeps: { noDiscovery: true } });
after(() => vite.close());

const { buttonVariants } = await vite.ssrLoadModule("/src/components/ui/button.tsx");
const { cn } = await vite.ssrLoadModule("/src/lib/utils.ts");

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), "utf8");

test("ao pular para o próximo pedido, a linha aberta para abaixo da barra do topo (G978)", () => {
  const bar = read("components/TopBar.tsx");
  const height = Number(bar.match(/flex h-\[(\d+)px\] items-center/)?.[1]);
  const border = Number(bar.match(/<header className="sticky top-0 z-30 border-b-(\d+) /)?.[1]);
  assert.equal(height + border, 64, "a barra tem 64 px");

  const page = read("components/PedidosPage.tsx");
  const margin = Number(page.match(/rowRef && "scroll-mt-\[(\d+)px\]"/)?.[1]);
  assert.ok(margin >= height + border + 8, `a linha para 8 px abaixo da barra, margem ${margin}`);
  // Só a linha aberta recebe o ref, e é ela que rola até o topo.
  assert.match(page, /rowRef=\{open === o\.id \? openRow : undefined\}/);
  assert.match(page, /<TableRow\n\s*ref=\{rowRef\}\n\s*className=\{cn\("cursor-pointer", rowRef && "scroll-mt-\[72px\]"/);
  assert.match(page, /openRow\.current\?\.scrollIntoView\(\{ block: "start" \}\);/);
});

test("os botões da janela de confirmação têm 44 px no celular e 36 px acima (G979)", () => {
  const dialog = read("components/ui/confirm.tsx");
  assert.match(dialog, /const TAP = "max-md:h-11";/);
  assert.equal(dialog.match(/<Button /g)?.length, 3, "três botões");
  assert.equal(dialog.match(/<Button [^>]*className=\{TAP\}/g)?.length, 3, "os três com 44 px");

  const classes = cn(buttonVariants({ className: "max-md:h-11" })).split(" ");
  assert.ok(classes.includes("max-md:h-11"), "44 px abaixo de 768 px");
  assert.ok(classes.includes("h-9"), "36 px acima");
  assert.ok(!classes.includes("h-8") && !classes.includes("h-10"));
});
