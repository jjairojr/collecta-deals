import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// G928: a 320 o "Pagamento seguro" do topo do checkout passava do recuo da página (no WebKit,
// por baixo da barra de rolagem). Só layout: o texto fica igual e de 360 px para cima nada muda.
const topo = readFileSync(new URL("../components/chrome/CheckoutHeader.tsx", import.meta.url), "utf8");
const jsx = topo.slice(topo.indexOf("<header")).replace(/\s+/g, " ");
const classes = (trecho) => jsx.match(new RegExp(`className="([^"]*${trecho}[^"]*)"`))[1].split(" ");

test("G928: o texto do selo segue \"Pagamento\" e \"seguro\" em duas linhas, com o cadeado", () => {
  assert.match(jsx, /<Lock size=\{18\} strokeWidth=\{2\.6\} aria-hidden \/> <span className="text-\[13px\] font-bold leading-\[1\.15\]"> Pagamento <br \/> seguro <\/span>/);
});

test("G928: abaixo de 360 px a marca e os vãos encolhem; o selo não encolhe", () => {
  const linha = classes("pb-2\\.5");
  assert.ok(linha.includes("gap-3") && linha.includes("max-[359px]:gap-2"));
  const marca = classes("min-w-0");
  assert.ok(marca.includes("gap-3") && marca.includes("max-[359px]:gap-2"));
  const nome = classes("font-display");
  assert.ok(nome.includes("text-[28px]") && nome.includes("max-[359px]:text-[24px]"));
  const selo = classes("ml-auto");
  assert.ok(selo.includes("shrink-0") && selo.includes("gap-2") && selo.includes("max-[359px]:gap-1.5"));
});

test("G928: toda troca de tamanho do topo vale só abaixo de 360 px", () => {
  const telas = [...jsx.matchAll(/\b(max|min)-\[(\d+)px\]:/g)].map((m) => m[0]);
  assert.ok(telas.length >= 4);
  assert.ok(telas.every((t) => t === "max-[359px]:"), telas.join(", "));
  assert.doesNotMatch(jsx, /\b(sm|md|lg|xl):/);
});
