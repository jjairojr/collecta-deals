import "server-only";

// Feed `brand` is the manufacturer, not the store. Falls back to the game label
// for any game the backend starts carrying before this map catches up.
const MAKERS: Record<string, string> = {
  pokemon: "The Pokémon Company",
  onepiece: "Bandai",
  riftbound: "Riot Games",
  lorcana: "Ravensburger",
  gundam: "Bandai",
};

export function maker(game: string, fallback: string): string {
  return MAKERS[game] ?? fallback;
}

// G1441: o id do feed mora em lib/feed-id.ts, sem "server-only", para o Pixel usar o mesmo.
export { feedID } from "@/lib/feed-id";
