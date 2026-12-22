import Link from "next/link";
import { SEARCH_BUTTON, SearchTitle } from "@/components/search/SearchTitle";
import { pixelText } from "@/lib/format";
import { GAME_HUBS } from "@/lib/game-hubs";

/**
 * G935 (design 21/12): "tcg", "card game" ou "jogo de cartas" sem o jogo. A loja vende 3
 * jogos: a pessoa escolhe. Os botões são os do "Ver por tipo", e cada um leva à vitrine do
 * jogo, o mesmo link do rodapé.
 */
export default function GamePicker() {
  return (
    <>
      <SearchTitle>Escolha o jogo</SearchTitle>
      <nav aria-label="Escolha o jogo" className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {GAME_HUBS.map((h) => (
          <Link key={h.path} href={h.path} className={`${SEARCH_BUTTON} bg-royal text-white`}>
            {pixelText(h.name)}
          </Link>
        ))}
      </nav>
    </>
  );
}
