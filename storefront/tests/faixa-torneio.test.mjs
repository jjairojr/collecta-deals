import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { eventLines, nextDated, EVENTS } = await import("../lib/events.ts");
const inicio = readFileSync(new URL("../app/page.tsx", import.meta.url), "utf8");
const faixa = readFileSync(new URL("../components/home/NextEventBar.tsx", import.meta.url), "utf8");

test("G425: a faixa vem no alto do início, antes do carrossel, só com torneio marcado", () => {
  const corpo = inicio.slice(inicio.indexOf("return (\n    <>"));
  const faixaEm = corpo.indexOf("{nextEvent && <NextEventBar event={nextEvent} />}");
  assert.ok(faixaEm > 0);
  assert.ok(faixaEm < corpo.indexOf("<HeroCarousel"));
  assert.ok(faixaEm < corpo.indexOf("<HomeHero"));
  assert.match(inicio, /const nextEvent = nextDated\(eventLines\(\)\);/);
  // O início se refaz a cada 60 s: em 14/12 a faixa some sozinha.
  assert.equal(Number(inicio.match(/export const revalidate = (\d+);/)[1]) <= 60, true);
});

test("G425: a faixa do 13/12 aparece até o dia 13 e some no dia 14; sem evento, nada", () => {
  const torneio = [EVENTS.find((e) => e.date === "2026-12-13")];
  assert.equal(nextDated(eventLines("2026-12-13", torneio)).when, "Domingo, 13/12");
  assert.equal(nextDated(eventLines("2026-12-14", torneio)), null);
  assert.equal(nextDated(eventLines("2026-12-12", [])), null);
  // Com torneio marcado e evento de toda semana, a faixa mostra o marcado.
  const lista = [{ weekday: 3, name: "Jogo A", detail: "18h" }, { date: "2027-01-20", name: "Jogo B", detail: "9h" }];
  assert.equal(nextDated(eventLines("2027-01-01", lista)).name, "Jogo B");
});

test("G425: a faixa leva a /torneios, com dia, jogo e o chip VER HORARIO, sem acento na fonte de pixel", () => {
  assert.match(faixa, /<Link href="\/torneios"/);
  assert.match(faixa, /\{event\.when\}\s*<span className="hidden min-\[380px\]:inline"> · <\/span>\s*<br className="min-\[380px\]:hidden" \/>\s*\{event\.name\}/);
  assert.match(faixa, /pixelText\("Próximo torneio"\)/);
  assert.match(faixa, /pixelText\("Ver horário"\)\} ›/);
  assert.match(faixa, /min-h-11/);
  assert.match(faixa, /min-h-14/);
});

test("G425: o FAQ do início manda para a página Torneios, e não mais só para o Instagram", () => {
  assert.match(inicio, /Os próximos, com dia e hora, ficam na página Torneios do site e no Instagram \$\{STORE\.instagramHandle\}\./);
  assert.doesNotMatch(inicio, /A agenda sai no Instagram e pelo WhatsApp/);
});
