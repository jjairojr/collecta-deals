import type { Crumb } from "@/components/ui/Breadcrumb";
import { pixelText } from "@/lib/format";
import { gamePixel } from "@/lib/games";
import { setLabel } from "@/lib/sets";
import type { Single } from "@/lib/types";

// G1126: a trilha da carta na tela e no BreadcrumbList sai dos mesmos níveis. setHref vem de
// cardSetHref; null tira a coleção das duas.
type TrailCard = Pick<Single, "game" | "gameLabel" | "set" | "name">;

interface Level {
  name: string;
  path?: string;
}

function levels(game: Level, set: Level, setHref: string | null, card: string): Level[] {
  return [game, ...(setHref ? [{ ...set, path: setHref }] : []), { name: card }];
}

/** O BreadcrumbList da carta: Collecta, jogo, coleção (se abre) e a carta. */
export function cardTrailJsonLd(item: TrailCard, setHref: string | null, card: string): Level[] {
  return [
    { name: "Collecta", path: "/" },
    ...levels(
      { name: item.gameLabel, path: `/singles/${item.game}` },
      { name: setLabel(item.game, item.set) },
      setHref,
      card,
    ),
  ];
}

/**
 * A trilha visível da carta: jogo, coleção (se abre) e o nome. G1135: o nome fica só no
 * computador, como no selado; no celular o h1 logo abaixo já diz, e a trilha cabe numa linha.
 */
export function cardTrailCrumbs(item: TrailCard, setHref: string | null): Crumb[] {
  return levels(
    { name: gamePixel(item.game, item.gameLabel), path: `/singles/${item.game}` },
    { name: pixelText(item.set) },
    setHref,
    pixelText(item.name),
  ).map((l) => (l.path ? { label: l.name, href: l.path } : { label: l.name, desktopOnly: true }));
}
