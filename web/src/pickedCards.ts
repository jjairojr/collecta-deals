import { brl0 } from "./format";

export interface PickedCard {
  set: string;
  number: string;
  name: string;
  priceBRL?: number;
  // Guardados na hora da escolha: a lista atravessa telas e jogos. A lista salva por uma
  // versão antiga não tem nenhum dos dois, e ninguém adivinha por ela.
  game?: string;
  lang?: string;
}

export const PIRATE_FLAG = "🏴‍☠️";

// OFFER_FACTOR is the fraction of the current lowest price we propose to pay
// (~20% below), stated as negotiable in the copy-paste message.
const OFFER_FACTOR = 0.8;

const gameNames: Record<string, string | undefined> = {
  onepiece: "One Piece",
  pokemon: "Pokémon",
  riftbound: "Riftbound",
  lorcana: "Lorcana",
  gundam: "Gundam",
};

// Jogos em que o piso da Liga conta só anúncio em inglês (FloorLangs em
// internal/game/game.go). Pokémon mistura inglês, japonês e português no mesmo preço:
// ali o idioma da carta não é conhecido.
const englishFloor = new Set(["onepiece", "riftbound", "lorcana", "gundam"]);

// ligaLanguage é o idioma de uma carta com preço vindo da Liga, quando dá para saber.
export function ligaLanguage(game: string): string | undefined {
  return englishFloor.has(game) ? "Inglês" : undefined;
}

type CardRef = Pick<PickedCard, "game" | "set" | "number">;

// isSamePick: coleção e número se repetem entre jogos. Carta antiga, sem jogo, vale pela
// coleção e número, para dar para tirar da lista.
export function isSamePick(item: CardRef, card: CardRef): boolean {
  return item.set === card.set && item.number === card.number && (item.game === undefined || item.game === card.game);
}

export function togglePick(items: PickedCard[], card: PickedCard): PickedCard[] {
  const rest = items.filter((i) => !isSamePick(i, card));
  return rest.length < items.length ? rest : [...items, card];
}

// refreshPrices atualiza o preço das cartas já escolhidas, com o idioma que esse preço
// tem. Carta sem jogo fica como está: o preço podia ser da carta de outro jogo. Sem
// nada para mudar, devolve a mesma lista.
export function refreshPrices(items: PickedCard[], seen: PickedCard[]): PickedCard[] {
  const key = (c: PickedCard) => `${c.game}|${c.set}|${c.number}`;
  const priced = new Map(seen.filter((c) => c.priceBRL && c.priceBRL > 0).map((c) => [key(c), c]));
  let changed = false;
  const next = items.map((it) => {
    const now = it.game === undefined ? undefined : priced.get(key(it));
    if (!now || (it.priceBRL === now.priceBRL && it.lang === now.lang)) {
      return it;
    }
    changed = true;
    return { ...it, priceBRL: now.priceBRL, lang: now.lang };
  });
  return changed ? next : items;
}

const text = (x: unknown): string | undefined => (typeof x === "string" && x !== "" ? x : undefined);

// readPicks lê a lista guardada no navegador, de qualquer versão.
export function readPicks(raw: string | null): PickedCard[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed.flatMap((x: unknown): PickedCard[] => {
    if (typeof x !== "object" || x === null) {
      return [];
    }
    const o = x as Record<string, unknown>;
    if (typeof o.set !== "string" || typeof o.number !== "string" || typeof o.name !== "string") {
      return [];
    }
    const priceBRL = typeof o.priceBRL === "number" ? o.priceBRL : undefined;
    return [{ set: o.set, number: o.number, name: o.name, priceBRL, game: text(o.game), lang: text(o.lang) }];
  });
}

function joinNames(names: string[]): string {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} E ${names[names.length - 1]}`;
}

function title(games: string[]): string {
  if (games.length === 0) {
    return "COMPRO CARTAS";
  }
  const line = `COMPRO CARTAS ${joinNames(games.map((g) => `${gameNames[g]?.toUpperCase()} TCG`))}`;
  return games.every((g) => g === "onepiece") ? `${PIRATE_FLAG} ${line} ${PIRATE_FLAG}` : line;
}

// buildBuyMessage produces the BR-Portuguese copy-paste offer message: it lists
// each selected card by name + number with a proposed price ~20% below the
// current lowest (stated as negotiable), and a total offer. O jogo e o idioma são os de
// cada carta; screenGame, o jogo da tela, só vale para a lista vazia.
export function buildBuyMessage(items: PickedCard[], screenGame: string): string {
  const of = items.length > 0 ? items : [{ game: screenGame, lang: ligaLanguage(screenGame) }];
  const gameOf = (c: { game?: string }) => (c.game !== undefined && gameNames[c.game] ? c.game : undefined);
  const known = of.map(gameOf).filter((g) => g !== undefined);
  // Uma carta sem jogo na lista: o título não diz jogo nenhum.
  const games = known.length === of.length ? [...new Set(known)] : [];
  const langs = new Set(of.map((c) => c.lang));
  const mixed = langs.size > 1;
  const lang = mixed ? undefined : of[0].lang;
  const quality = lang ? `NM / ${lang}` : "NM";

  const lines = [title(games), "💸 Pago à vista no PIX, na hora!"];
  if (items.length === 0) {
    lines.push(`Tenho interesse nas cartas da imagem (${quality}).`);
  } else {
    lines.push("", `Tenho interesse nas seguintes cartas (${quality}):`);
    let total = 0;
    const list = (cards: PickedCard[]) => {
      for (const c of cards) {
        const label = `${c.name.includes(c.number) ? c.name : `${c.name} (${c.number})`}${mixed && c.lang ? ` · ${c.lang}` : ""}`;
        if (c.priceBRL && c.priceBRL > 0) {
          const offer = Math.round(c.priceBRL * OFFER_FACTOR);
          total += offer;
          lines.push(`• ${label} — ${brl0(offer)}`);
        } else {
          lines.push(`• ${label}`);
        }
      }
    };
    if (games.length > 1) {
      for (const g of games) {
        lines.push("", `${gameNames[g]}:`);
        list(items.filter((c) => c.game === g));
      }
    } else {
      list(items);
    }
    if (total > 0) {
      lines.push("", `💰 Minha oferta: ${brl0(total)} (valor negociável, podemos combinar!)`);
    }
  }
  lines.push(
    "Compro unidade, lote ou coleção inteira.",
    "📩 Chama no DM ou responde aqui — fecho rápido e pago bem! 🔥",
  );
  return lines.join("\n");
}
