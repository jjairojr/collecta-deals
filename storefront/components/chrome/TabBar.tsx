"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import Container from "@/components/ui/Container";
import { gamePixel } from "@/lib/games";
import { scrollToCurrentTab } from "@/lib/tab-scroll";

// Lote 257 B (G794): onde há mouse e tela de computador (1024 ou mais), o toque no jogo abre a
// página e a lista aparece ao passar o mouse. Até 1023, e em toda tela sem mouse, o toque abre a
// lista. Só a classe e esta pergunta mudam com a tela: nada mede a largura no navegador.
export const TOQUE_NAVEGA = "(min-width: 1024px) and (hover: hover)";

export function toqueAbreLista(win: Pick<Window, "matchMedia">): boolean {
  return !win.matchMedia(TOQUE_NAVEGA).matches;
}

interface NavGame {
  id: string;
  name: string;
  /** Has graded slabs in stock: shows the GRADUADAS entry. */
  graded?: boolean;
  /** G948 V3: a página do jogo (/pokemon-tcg…). Nela a aba do jogo é a atual. */
  hub?: string;
}

export default function TabBar({
  games,
  showAccessories,
}: {
  games: NavGame[];
  showAccessories?: boolean;
}) {
  const pathname = usePathname();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [fade, setFade] = useState({ left: false, right: false });

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) {
      return;
    }
    const update = () => {
      setFade({
        left: el.scrollLeft > 4,
        right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4,
      });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // G948 V3: no celular a barra rola de lado. Na página de um jogo, ela rola até a aba dele
  // ficar inteira e fora das sombras. Na carga de /acessorios, /torneios e /loja a barra abre no
  // começo, como antes (item 5 do ACEITE da #440). Depois de uma troca de página sem recarregar,
  // a aba acesa que ficou visível só em parte rola o mínimo até ficar inteira (2º ACEITE da #440).
  // Só a barra rola; a página não se move. O TabBar fica no layout, então a ref vale até recarregar.
  const navigated = useRef(false);
  useLayoutEffect(() => {
    scrollToCurrentTab(scrollerRef.current, navigated.current);
    navigated.current = true;
  }, [pathname]);

  return (
    <nav className="relative z-30 border-b-4 border-royal bg-outline">
      <Container className="relative flex items-stretch">
        <div
          ref={scrollerRef}
          className="flex min-w-0 flex-1 items-stretch overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:overflow-x-visible"
        >
          <TabLink href="/" label="HOME" active={pathname === "/"} />
          {games.map((g) => (
            <GameMenu key={g.id} game={g} current={Boolean(g.hub) && pathname === g.hub} />
          ))}
          {showAccessories && (
            <TabLink
              href="/acessorios"
              label="ACESSORIOS"
              active={pathname.startsWith("/acessorio")}
              className="sm:max-md:hidden"
            />
          )}
          <TabLink
            href="/torneios"
            label="TORNEIOS"
            active={pathname === "/torneios"}
            className="sm:max-lg:hidden"
          />
          <TabLink
            href="/loja"
            label="A LOJA"
            active={pathname === "/loja"}
            className="sm:max-lg:hidden"
          />
          <MoreMenu pathname={pathname} showAccessories={showAccessories} />
        </div>
        {fade.left && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-outline to-transparent sm:hidden"
          />
        )}
        {fade.right && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 flex w-14 items-center justify-end bg-gradient-to-l from-outline to-transparent pr-1 sm:hidden"
          >
            <span className="font-pixel text-[10px] text-brand animate-blink">
              ›
            </span>
          </div>
        )}
        <span className="hidden shrink-0 items-center px-5 font-pixel text-[10px] text-brand animate-blink xl:flex">
          INSERT COIN
        </span>
      </Container>
    </nav>
  );
}

function TabLink({
  href,
  label,
  active,
  className = "",
}: {
  href: string;
  label: string;
  active: boolean;
  className?: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      data-tab
      className={`flex items-center whitespace-nowrap border-r-2 border-ink px-4 font-pixel text-[10px] max-sm:min-h-11 sm:py-4 transition-colors sm:px-3 lg:px-5 ${
        active ? "bg-brand text-white" : "text-[#8a8a92] hover:text-white"
      } ${className}`}
    >
      {label}
    </Link>
  );
}

// G796: a lista fica presa ao botão, então só fecha com a rolagem que move o botão: a da
// página (o alvo é o document) ou a de um elemento que tem o botão dentro (no celular, a
// própria barra rola de lado). A rolagem de outro elemento, como o carrossel da home, que
// anda sozinho a cada 5,5 s, não fecha mais a lista. Sem botão ou sem alvo, fecha.
export function rolagemMoveBotao(alvo: EventTarget | null, botao: Node | null): boolean {
  if (!botao || !alvo) {
    return true;
  }
  const el = alvo as Partial<Pick<Node, "contains">>;
  return typeof el.contains === "function" ? el.contains(botao) : true;
}

// The tap list: closes on a touch outside, on a scroll that moves its button, on resize
// and on Escape (which gives the focus back to the button that opened it).
function useTapMenu() {
  const [menu, setMenu] = useState<{ left: number; top: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!menu) {
      return;
    }
    const close = (e: Event) => {
      if (e.target instanceof Node && rootRef.current?.contains(e.target)) {
        return;
      }
      setMenu(null);
    };
    const onScroll = (e: Event) => {
      if (rolagemMoveBotao(e.target, triggerRef.current)) {
        setMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenu(null);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("scroll", onScroll, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [menu]);

  return { menu, setMenu, rootRef, triggerRef };
}

function GameMenu({ game, current = false }: { game: NavGame; current?: boolean }) {
  const { menu, setMenu, rootRef, triggerRef } = useTapMenu();

  const onTabTap = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!toqueAbreLista(window)) {
      e.currentTarget.blur();
      return;
    }
    e.preventDefault();
    if (menu) {
      setMenu(null);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({
      left: Math.max(8, Math.min(r.left, window.innerWidth - 196)),
      top: r.bottom + 4,
    });
  };

  return (
    <div ref={rootRef} className="group relative flex items-stretch">
      <Link
        ref={triggerRef as React.Ref<HTMLAnchorElement>}
        href={`/singles/${game.id}`}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        aria-current={current ? "page" : undefined}
        data-tab-jogo
        onClick={onTabTap}
        className={`flex items-center gap-1.5 whitespace-nowrap border-r-2 border-ink px-4 font-pixel text-[10px] max-sm:min-h-11 sm:py-4 text-[#8a8a92] transition-colors group-hover:bg-brand group-hover:text-white group-focus-within:bg-brand group-focus-within:text-white sm:px-3 lg:px-5 ${
          current ? "max-md:bg-brand max-md:text-white" : ""
        }`}
      >
        {gamePixel(game.id, game.name)}
        <ChevronDown
          className={`h-3 w-3 transition-transform group-hover:rotate-180 ${
            menu ? "rotate-180" : ""
          }`}
        />
      </Link>

      <div className="invisible absolute left-0 top-full hidden min-w-[160px] translate-y-1 opacity-0 transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 lg:[@media(hover:hover)]:block">
        <div
          role="menu"
          className="sticker mt-1 overflow-hidden rounded-[10px] bg-surface [--sh:5px]"
        >
          <MenuLink href={`/singles/${game.id}`} label="SINGLES" />
          <MenuLink href={`/selado/${game.id}`} label="SELADOS" />
          {game.graded && <MenuLink href={`/graduadas/${game.id}`} label="GRADUADAS" />}
        </div>
      </div>

      {menu && (
        <div
          className="fixed z-50"
          style={{ left: menu.left, top: menu.top }}
        >
          <div
            role="menu"
            className="sticker w-[188px] overflow-hidden rounded-[10px] bg-surface [--sh:5px]"
          >
            <MenuLink
              href={`/singles/${game.id}`}
              label="SINGLES"
              onNavigate={() => setMenu(null)}
            />
            <MenuLink
              href={`/selado/${game.id}`}
              label="SELADOS"
              onNavigate={() => setMenu(null)}
            />
            {game.graded && (
              <MenuLink
                href={`/graduadas/${game.id}`}
                label="GRADUADAS"
                onNavigate={() => setMenu(null)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Lote 257 B (G794): de 640 a 1023 a barra não cabe inteira; o fim dela vai para o MAIS ▾,
// que abre a lista no toque, no clique e pelo teclado (Enter ou espaço; Esc fecha).
// ACESSORIOS só entra na lista até 767: de 768 em diante ele volta para a barra.
function MoreMenu({
  pathname,
  showAccessories,
}: {
  pathname: string;
  showAccessories?: boolean;
}) {
  const { menu, setMenu, rootRef, triggerRef } = useTapMenu();
  const onAccessories = Boolean(showAccessories) && pathname.startsWith("/acessorio");
  const onTorneios = pathname === "/torneios";
  const onLoja = pathname === "/loja";
  // Em /acessorios, de 768 em diante o próprio ACESSORIOS da barra fica aceso.
  const active =
    onTorneios || onLoja
      ? "bg-brand text-white"
      : onAccessories
        ? "text-[#8a8a92] hover:text-white max-md:bg-brand max-md:text-white"
        : "text-[#8a8a92] hover:text-white";

  const onTap = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (menu) {
      setMenu(null);
      return;
    }
    const r = e.currentTarget.getBoundingClientRect();
    setMenu({
      left: Math.max(8, Math.min(r.right - 188, window.innerWidth - 196)),
      top: r.bottom + 4,
    });
  };

  return (
    <div ref={rootRef} className="relative hidden items-stretch sm:max-lg:flex">
      <button
        ref={triggerRef as React.Ref<HTMLButtonElement>}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={onTap}
        className={`flex items-center gap-1.5 whitespace-nowrap border-r-2 border-ink px-3 py-4 font-pixel text-[10px] transition-colors ${active} ${menu ? "bg-brand text-white" : ""}`}
      >
        MAIS
        <ChevronDown className={`h-3 w-3 transition-transform ${menu ? "rotate-180" : ""}`} />
      </button>

      {menu && (
        <div className="fixed z-50" style={{ left: menu.left, top: menu.top }}>
          <MoreList
            pathname={pathname}
            showAccessories={showAccessories}
            onNavigate={() => setMenu(null)}
          />
        </div>
      )}
    </div>
  );
}

export function MoreList({
  pathname,
  showAccessories,
  onNavigate,
}: {
  pathname: string;
  showAccessories?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <div
      role="menu"
      className="sticker w-[188px] overflow-hidden rounded-[10px] bg-surface [--sh:5px]"
    >
      {showAccessories && (
        <MenuLink
          href="/acessorios"
          label="ACESSORIOS"
          current={pathname.startsWith("/acessorio")}
          className="md:hidden"
          onNavigate={onNavigate}
        />
      )}
      <MenuLink
        href="/torneios"
        label="TORNEIOS"
        current={pathname === "/torneios"}
        onNavigate={onNavigate}
      />
      <MenuLink href="/loja" label="A LOJA" current={pathname === "/loja"} onNavigate={onNavigate} />
    </div>
  );
}

function MenuLink({
  href,
  label,
  onNavigate,
  current,
  className = "",
}: {
  href: string;
  label: string;
  onNavigate?: () => void;
  current?: boolean;
  className?: string;
}) {
  return (
    <Link
      role="menuitem"
      href={href}
      aria-current={current ? "page" : undefined}
      onClick={(e) => {
        e.currentTarget.blur();
        onNavigate?.();
      }}
      className={`block whitespace-nowrap border-b-2 border-outline px-4 py-3.5 font-pixel text-[9px] transition-colors last:border-b-0 hover:bg-brand hover:text-white ${
        current ? "bg-brand text-white" : "text-[#c9c9d1]"
      } ${className}`}
    >
      {label}
    </Link>
  );
}
