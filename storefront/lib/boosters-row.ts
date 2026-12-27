import { storeNow } from "@/lib/preorder";
import { isSingleBooster } from "@/lib/search";
import { searchPath } from "@/lib/search-path";
import type { Sealed } from "@/lib/types";

/**
 * G1361 (Designer, CEO SIM): até 10/01 a home abre com a linha "Boosters avulsos", os selados em
 * estoque que a busca "booster avulso" acha (isSingleBooster), do menor preço, no máximo 4. Com
 * menos de 2 a linha some (BoostersRow). De 11/01 às 00h00 em diante (hora de Brasília) some
 * também. A home tem revalidate = 60, então a conta no servidor basta.
 */

/** O 1º minuto em que a linha não aparece mais. Uma data sozinha conta como o começo dela. */
export const BOOSTERS_ROW_UNTIL = "2027-01-11";

/** Quantos cards a linha leva. A tela mostra 2 a 360, 3 de 640 a 1023, e 4 a partir de 1024. */
export const BOOSTERS_ROW_MAX = 4;

/** Com menos que isso em estoque, a linha some. */
export const BOOSTERS_ROW_MIN = 2;

/**
 * O "VER TODOS ›": a busca "booster avulso" na aba dos selados, aberta em "Menor preço". A aba é
 * "selados" (KINDS em components/search/Results.tsx); "selado" não abre a aba, e na aba "Tudo" a
 * ordem do link não vale. "ordem" é o mesmo parâmetro da G1359.
 */
export const BOOSTERS_ROW_HREF = searchPath("booster avulso", { tipo: "selados", ordem: "menor-preco" });

/** Se a linha aparece agora, pela hora de Brasília (AAAA-MM-DDTHH:MM, como showGiftPickup). */
export function showBoostersRow(now: string = storeNow()): boolean {
  return now < BOOSTERS_ROW_UNTIL;
}

/**
 * CEO 27/12: o Booster Avulso Reinado Delta está com a foto da caixa e não entra na linha. Só na
 * linha da home: o cadastro e a busca não mudam. Tirar quando a foto certa entrar.
 */
export const BOOSTERS_ROW_SKIP = new Set(["pokemon-pt-br-booster-avulso-megaevolucao-6-reinado-delta"]);

/**
 * CEO 27/12 (desempate): com o mesmo preço, o PT-BR (language "Português") vem antes do importado
 * (CHN, que vem sem idioma, JP e EN). Só desempata: o preço manda. O resto do empate fica na
 * ordem do catálogo (o sort é estável).
 */
const ptBrFirst = (a: Sealed, b: Sealed) => Number(b.language === "Português") - Number(a.language === "Português");

/** Os boosters da linha: em estoque, do menor preço (empate: PT-BR antes, depois o catálogo), até 4. */
export function boostersRow(sealed: Sealed[], now: string = storeNow()): Sealed[] {
  if (!showBoostersRow(now)) {
    return [];
  }
  return sealed
    .filter((s) => !s.soldOut && !BOOSTERS_ROW_SKIP.has(s.slug) && isSingleBooster(s.name))
    .sort((a, b) => a.price - b.price || ptBrFirst(a, b))
    .slice(0, BOOSTERS_ROW_MAX);
}
