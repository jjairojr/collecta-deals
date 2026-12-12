import "./hooks.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { eventLines, EVENTS, eventWhatsAppText, fixedDaysSentence, nextDated } = await import("../lib/events.ts");
const { storeToday } = await import("../lib/preorder.ts");
const pagina = readFileSync(new URL("../app/torneios/page.tsx", import.meta.url), "utf8");

// Horários inventados, só para o teste: no site entra apenas o que o Jairo confirmou.
const SEMANAL = { weekday: 3, name: "Jogo A", detail: "18h" };
const MARCADO = { date: "2027-01-20", name: "Jogo B", detail: "Às 9h. R$ 1." };

test("o torneio de 13/12 aparece até o fim do dia 13 e some no dia 14", () => {
  const linha = { when: "Domingo, 13/12", name: "Pokémon", detail: "Inscrições às 14h, primeira rodada às 15h. R$ 15. Na loja, Galeria Badra, Setor Oeste.", weekly: false };
  const pokemon = (dia) => eventLines(dia).filter((l) => l.when === linha.when && l.name === "Pokémon");
  for (const dia of ["2026-12-11", "2026-12-12", "2026-12-13"]) {
    assert.deepEqual(pokemon(dia), [linha], dia);
  }
  assert.deepEqual(pokemon("2026-12-14"), []);
  // O dia é o de Goiânia: 23h59 de domingo ainda é 13/12, e 0h01 já é 14/12.
  assert.equal(storeToday(new Date("2026-12-14T02:59:00Z")), "2026-12-13");
  assert.equal(storeToday(new Date("2026-12-14T03:01:00Z")), "2026-12-14");
});

test("evento de toda semana continua, e o dia marcado vem primeiro, por data", () => {
  const lista = [SEMANAL, MARCADO, { ...MARCADO, date: "2027-01-06" }, { weekday: 6, name: "Jogo C", detail: "10h" }];
  assert.deepEqual(eventLines("2027-01-01", lista).map((l) => `${l.when} | ${l.name} | ${l.detail}`), [
    "Quarta, 06/01 | Jogo B | Às 9h. R$ 1.",
    "Quarta, 20/01 | Jogo B | Às 9h. R$ 1.",
    "Toda quarta | Jogo A | 18h",
    "Todo sábado | Jogo C | 10h",
  ]);
  assert.deepEqual(eventLines("2027-02-01", lista).map((l) => l.when), ["Toda quarta", "Todo sábado"]);
});

test("dia em que o evento da semana não acontece: avisa até passar, depois some", () => {
  const detalhe = (dia, except) => eventLines(dia, [{ ...SEMANAL, except }])[0].detail;
  assert.equal(detalhe("2027-01-01", ["2027-01-13"]), "18h. Não tem em 13/01.");
  assert.equal(detalhe("2027-01-13", ["2027-01-13"]), "18h. Não tem em 13/01.");
  assert.equal(detalhe("2027-01-14", ["2027-01-13"]), "18h");
  assert.equal(detalhe("2027-01-01", ["2027-01-27", "2027-01-13", "2027-01-20"]), "18h. Não tem em 13/01, 20/01 e 27/01.");
  assert.equal(eventLines("2027-01-01", [{ ...SEMANAL, detail: "A partir das 18h.", except: ["2027-01-13"] }])[0].detail, "A partir das 18h. Não tem em 13/01.");
});

test("a lista do site: datas que existem, e o dia pulado cai no dia da semana do evento", () => {
  const dia = (d) => new Date(`${d}T12:00:00Z`);
  for (const e of EVENTS) {
    assert.equal("date" in e, !("weekday" in e), e.name);
    for (const d of "date" in e ? [e.date] : (e.except ?? [])) {
      assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(dia(d).toISOString().slice(0, 10), d);
      if ("weekday" in e) {
        assert.equal(dia(d).getUTCDay(), e.weekday, `${e.name} ${d}`);
      }
    }
  }
});

test("sem evento a lista fica vazia, e a página não mostra o quadro", () => {
  assert.deepEqual(eventLines("2026-12-14", [EVENTS.find((e) => e.date === "2026-12-13")]), []);
  assert.deepEqual(eventLines("2026-12-14", []), []);
  assert.match(pagina, /\{events\.length > 0 && <EventList lines=\{events\} \/>\}/);
});

test("só promete dia fixo quando há evento de toda semana", () => {
  const frase = (lista) => fixedDaysSentence(eventLines("2027-01-01", lista), "@loja");
  assert.equal(frase([SEMANAL, MARCADO]), "Os dias fixos estão nesta página. Mudança e evento novo saem no Instagram @loja.");
  assert.equal(frase([MARCADO]), null);
  assert.equal(frase([]), null);
});

test("abertura: com dia fixo, a frase do desenho e o quadro; sem dia fixo, o quadro e o texto geral", () => {
  const [, comFixo, semFixo] = pagina.match(/\{fixedDays \? \(([\s\S]*?)\) : \(([\s\S]*?)\n        \)\}/);
  assert.match(comFixo, /Torneio e encontro toda semana[\s\S]*<EventList/);
  assert.match(semFixo, /<EventList[\s\S]*A Collecta é loja e ponto de encontro/);
  assert.doesNotMatch(semFixo, /Torneio e encontro toda semana/);
  // "Como participar" e a pergunta dos próximos torneios: sem dia fixo, o texto geral.
  assert.match(pagina, /\{fixedDays \?\?\s*\(next\s*\?\s*`O próximo torneio está no quadro[\s\S]*?:\s*`A agenda de cada semana/);
  assert.match(pagina, /fixedDays \?\?\s*`\$\{next \? "Os confirmados ficam no alto desta página\. " : ""\}A agenda da semana sai/);
});

test("a página se refaz de hora em hora, e a origem do toque no WhatsApp não muda", () => {
  assert.equal(Number(pagina.match(/export const revalidate = (\d+);/)[1]) <= 3600, true);
  assert.match(pagina, /whatsappURL\(eventWhatsAppText\(next\)\)\}\s*origin="torneios"/);
});

test("G426: com torneio marcado, os botões vêm logo abaixo do quadro; sem ele, depois do texto da loja", () => {
  const [, semFixo] = pagina.match(/\) : \(([\s\S]*?)\n        \)\}/);
  assert.match(semFixo, /<EventList lines=\{events\} \/>\}\s*\{next && buttons\}\s*<CategoryIntro>/);
  assert.match(pagina, /\n        \)\}\s*(\{\/\*[\s\S]*?\*\/\}\s*)?\{!next && buttons\}/);
  // Com dia fixo na lista, a página fica como era: os botões não sobem.
  assert.match(pagina, /const next = fixedDays \? null : nextDated\(events\);/);
  assert.equal(pagina.match(/PERGUNTAR NO WHATSAPP/g).length, 1);
});

test("G426: o próximo marcado é o primeiro do quadro, só se tiver data", () => {
  const SEMANAL2 = { weekday: 3, name: "Jogo A", detail: "18h" };
  assert.equal(nextDated(eventLines("2026-12-12")).when, "Domingo, 13/12");
  assert.equal(nextDated(eventLines("2026-12-14", [EVENTS.find((e) => e.date === "2026-12-13")])), null);
  assert.equal(nextDated([]), null);
  assert.equal(nextDated(eventLines("2027-01-01", [SEMANAL2])), null);
});

test("lote 138: domingo 13/12 tem One Piece às 10h e Pokémon às 14h, nessa ordem, e em 14/12 o quadro fica vazio", () => {
  const sabado = eventLines("2026-12-12");
  assert.deepEqual(
    sabado.map((l) => [l.when, l.name]),
    [["Domingo, 13/12", "One Piece"], ["Domingo, 13/12", "Pokémon"]],
  );
  assert.equal(sabado[0].detail, "10h. Grátis. Na loja, Galeria Badra, Setor Oeste.");
  // A linha do Pokémon não mudou.
  assert.equal(sabado[1].detail, "Inscrições às 14h, primeira rodada às 15h. R$ 15. Na loja, Galeria Badra, Setor Oeste.");
  assert.deepEqual(eventLines("2026-12-14"), []);
  assert.equal(fixedDaysSentence(eventLines("2026-12-14"), "@loja"), null);
  assert.equal(nextDated(eventLines("2026-12-14")), null);
});

test("lote 138: com dois no mesmo dia, a mensagem pronta fala dos dois torneios", () => {
  assert.equal(
    eventWhatsAppText(nextDated(eventLines("2026-12-12"))),
    "Olá! Vi no site os torneios de One Piece e Pokémon de domingo, 13/12. Tenho uma dúvida:",
  );
  assert.equal(
    eventWhatsAppText(nextDated(eventLines("2026-12-12", [EVENTS[1]]))),
    "Olá! Vi no site o torneio de Pokémon de domingo, 13/12. Tenho uma dúvida:",
  );
});

test("G427: a mensagem pronta diz de qual torneio é; sem torneio marcado, a de hoje", () => {
  const linha = { when: "Domingo, 13/12", name: "Pokémon", detail: "x", weekly: false };
  assert.equal(eventWhatsAppText(linha), "Olá! Vi no site o torneio de Pokémon de domingo, 13/12. Tenho uma dúvida:");
  assert.equal(eventWhatsAppText(null), "Olá! Quero saber do próximo torneio.");
});
