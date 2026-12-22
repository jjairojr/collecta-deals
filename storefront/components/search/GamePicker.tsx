import Link from "next/link";
import { SEARCH_BUTTON, SearchTitle } from "@/components/search/SearchTitle";
import { GAME_HUBS } from "@/lib/game-hubs";
import { gamePixel } from "@/lib/games";

/**
 * G935 (design 21/12): "tcg", "card game" ou "jogo de cartas" sem o jogo. A loja vende 3
 * jogos: a pessoa escolhe. Os botões são os do "Ver por tipo", e cada um leva à vitrine do
 * jogo, o mesmo link do rodapé. O texto é o nome do jogo, como no menu: "POKEMON", "ONE PIECE",
 * "RIFTBOUND" (Designer 21/12: com "TCG" e "CARD GAME", a 320 o botão quebrava em 4 linhas).
 * Sem quebra: a 320, "ONE PIECE" ia para 2 linhas no espaço; cabe em 1, como "RIFTBOUND".
 */
export default function GamePicker() {
  return (
    <>
      <SearchTitle>Escolha o jogo</SearchTitle>
      <nav aria-label="Escolha o jogo" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {GAME_HUBS.map((h) => (
          <Link key={h.path} href={h.path} className={`${SEARCH_BUTTON} bg-royal text-white`}>
            <span className="whitespace-nowrap">{gamePixel(h.game, h.name)}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
