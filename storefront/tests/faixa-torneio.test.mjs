import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { eventLines, homeTournamentAnswer, nextDated, EVENTS } = await import("../lib/events.ts");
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

test("lote 138: dois torneios no mesmo dia vão juntos na faixa, e somem juntos no dia seguinte", () => {
  const domingo = EVENTS.filter((e) => e.date === "2026-12-13");
  assert.deepEqual(domingo.map((e) => e.name), ["One Piece", "Pokémon"]);
  for (const hoje of ["2026-12-12", "2026-12-13"]) {
    const faixaDoDia = nextDated(eventLines(hoje));
    assert.equal(faixaDoDia.when, "Domingo, 13/12");
    assert.equal(faixaDoDia.name, "One Piece e Pokémon");
    assert.equal(faixaDoDia.count, 2);
  }
  assert.equal(nextDated(eventLines("2026-12-14")), null);
  // Um só no dia: a faixa fica como era.
  const um = nextDated(eventLines("2026-12-12", [domingo[1]]));
  assert.equal(um.name, "Pokémon");
  assert.equal(um.count, 1);
  // Só junta os do mesmo dia; o de outro dia e o de toda semana ficam fora da faixa.
  const lista = [
    { date: "2027-01-10", name: "A", detail: "x" },
    { weekday: 0, name: "B", detail: "y" },
    { date: "2027-01-17", name: "C", detail: "z" },
    { date: "2027-01-10", name: "D", detail: "w" },
  ];
  assert.equal(nextDated(eventLines("2027-01-01", lista)).name, "A e D");
});

test("lote 138: com dois jogos, a faixa só fica numa linha a partir de 640 px", () => {
  assert.match(faixa, /const two = \(event\.count \?\? 1\) > 1;/);
  assert.match(faixa, /\$\{two \? "sm:whitespace-nowrap" : "min-\[380px\]:whitespace-nowrap"\}/);
});

test("G425: a faixa leva a /torneios, com dia, jogo e o chip VER HORARIO, sem acento na fonte de pixel", () => {
  assert.match(faixa, /<Link href="\/torneios"/);
  assert.match(
    faixa,
    /\{event\.when\}\s*<span className=\{two \? "hidden sm:inline" : "hidden min-\[380px\]:inline"\}> · <\/span>\s*<br className=\{two \? "sm:hidden" : "min-\[380px\]:hidden"\} \/>\s*\{event\.name\}/,
  );
  assert.match(faixa, /pixelText\("Próximo torneio"\)/);
  assert.match(faixa, /pixelText\("Ver horário"\)\} ›/);
  assert.match(faixa, /min-h-11/);
  assert.match(faixa, /min-h-14/);
});

test("G431: o FAQ do início só manda para a página Torneios com torneio marcado no quadro", () => {
  const torneio = [EVENTS.find((e) => e.date === "2026-12-13")];
  const ig = "@loja";
  const com = homeTournamentAnswer(nextDated(eventLines("2026-12-13", torneio)), ig);
  assert.match(com, /Os próximos, com dia e hora, ficam na página Torneios do site e no Instagram @loja\.$/);
  // Lista vazia, data passada ou só evento de toda semana: volta ao texto de antes, só Instagram.
  const semana = [{ weekday: 3, name: "Jogo A", detail: "18h" }];
  for (const [hoje, lista] of [["2026-12-12", []], ["2026-12-14", torneio], ["2026-12-12", semana]]) {
    const sem = homeTournamentAnswer(nextDated(eventLines(hoje, lista)), ig);
    assert.doesNotMatch(sem, /página Torneios/);
    assert.match(sem, /para jogar por diversão\. A agenda sai no Instagram e pelo WhatsApp\.$/);
  }
});

test("G431: tela e dados estruturados do FAQ saem da mesma lista, montada com o torneio do quadro", () => {
  assert.match(inicio, /a: homeTournamentAnswer\(next, STORE\.instagramHandle\)/);
  assert.match(inicio, /<FaqSection title="Perguntas sobre a loja" items=\{homeFaq\(nextEvent, catalog\.freeShippingMinBRL\)\} \/>/);
  assert.doesNotMatch(inicio, /página Torneios/);
  const secao = readFileSync(new URL("../components/ui/FaqSection.tsx", import.meta.url), "utf8");
  assert.match(secao, /faqJsonLd\(items\)/);
  assert.match(secao, /items\.map\(/);
});
