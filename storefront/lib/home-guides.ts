import { guideBySlug, guidePath } from "@/lib/guides";

// G595 (lote 182): guias com link direto na home, os que o Google ainda não achou (E196).
// Texto do Designer (design.md, "Lote 182"). Sem preço, estoque nem nota: o guia não tem esse dado.
export const HOME_GUIDE_SLUGS = [
  { slug: "booster-box-pokemon-quantos-pacotes", label: "Booster box: quantos pacotes vêm" },
  { slug: "blister-triplo-ou-quadruplo", label: "Blister triplo ou quádruplo" },
  { slug: "pokemon-30-anos-produtos", label: "Pokémon 30 anos: os produtos" },
  { slug: "como-comecar-one-piece-card-game", label: "Como começar no One Piece" },
] as const;

export interface HomeGuideLink {
  href: string;
  label: string;
}

/** Os links dos guias da home. Um guia que saia de GUIDES some daqui, nunca vira 404. */
export function homeGuides(): HomeGuideLink[] {
  return HOME_GUIDE_SLUGS.flatMap(({ slug, label }) => {
    const guide = guideBySlug(slug);
    return guide ? [{ href: guidePath(guide), label }] : [];
  });
}
