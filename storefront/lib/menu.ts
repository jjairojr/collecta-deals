import { gamePixel } from "@/lib/games";

export interface NavGame {
  id: string;
  name: string;
  /** Has graded slabs in stock: shows the GRADUADAS entry. */
  graded?: boolean;
}

export interface MenuItem {
  href: string;
  label: string;
}

/** Os jogos com botão próprio na tela estreita. Os outros com produto entram no MAIS. */
const PHONE_GAMES = ["pokemon", "onepiece"];

export function hasPhoneButton(game: NavGame): boolean {
  return PHONE_GAMES.includes(game.id);
}

export function gameLinks(game: NavGame): MenuItem[] {
  return [
    { href: `/singles/${game.id}`, label: "CARTAS AVULSAS" },
    { href: `/selado/${game.id}`, label: "SELADOS" },
    ...(game.graded ? [{ href: `/graduadas/${game.id}`, label: "GRADUADAS" }] : []),
  ];
}

/** A caixa do botão MAIS, até 930px: o que o computador mostra aberto, e o frete. */
export function moreLinks(games: NavGame[], showAccessories?: boolean): MenuItem[] {
  return [
    ...games
      .filter((g) => !hasPhoneButton(g))
      .flatMap((g) =>
        gameLinks(g).map(({ href, label }) => ({
          href,
          label: `${gamePixel(g.id, g.name)}: ${label.replace(" AVULSAS", "")}`,
        })),
      ),
    ...(showAccessories ? [{ href: "/acessorios", label: "ACESSORIOS" }] : []),
    { href: "/torneios", label: "TORNEIOS" },
    { href: "/loja", label: "A LOJA" },
    { href: "/frete", label: "FRETE E ENTREGA" },
  ];
}

/** A página aberta é a do item, ou está dentro dela. O produto de acessório fica em /acessorio. */
export function isMenuItemOpen(href: string, pathname: string): boolean {
  if (href === "/acessorios") {
    return pathname.startsWith("/acessorio");
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}
