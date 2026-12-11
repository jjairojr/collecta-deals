"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import Container from "@/components/ui/Container";
import { gamePixel } from "@/lib/games";
import {
  gameLinks,
  hasPhoneButton,
  isMenuItemOpen,
  moreLinks,
  type MenuItem,
  type NavGame,
} from "@/lib/menu";

/**
 * Na tela estreita, três botões que cabem nela: Pokémon, One Piece e MAIS, que guarda o
 * resto. Vale até 930px (menu, em globals.css), para as entradas não saírem da tela no
 * tablet e no celular deitado. Acima disso, todas lado a lado, sem o MAIS.
 */
export default function TabBar({
  games,
  showAccessories,
}: {
  games: NavGame[];
  showAccessories?: boolean;
}) {
  const pathname = usePathname();

  return (
    <nav className="relative z-30 border-b-4 border-royal bg-outline">
      <Container className="relative flex items-stretch">
        <div className="flex min-w-0 flex-1 items-stretch">
          <TabLink href="/" label="HOME" active={pathname === "/"} />
          {games.map((g) => (
            <GameMenu key={g.id} game={g} />
          ))}
          {showAccessories && (
            <TabLink
              href="/acessorios"
              label="ACESSORIOS"
              active={pathname.startsWith("/acessorio")}
            />
          )}
          <TabLink href="/torneios" label="TORNEIOS" active={pathname === "/torneios"} />
          <TabLink href="/loja" label="A LOJA" active={pathname === "/loja"} />
          <MoreMenu items={moreLinks(games, showAccessories)} pathname={pathname} />
        </div>
        {/* De 931 a 1089px não cabe ao lado das entradas: piscava em cima de A LOJA. */}
        <span className="hidden shrink-0 items-center px-5 font-pixel text-[10px] text-brand animate-blink sm:flex menu:hidden min-[68.125rem]:flex">
          INSERT COIN
        </span>
      </Container>
    </nav>
  );
}

/** Os três botões cabem até em 320px. Em rem: o Tailwind só põe em ordem larguras da mesma unidade. */
const TAB_SIZE =
  "text-[10px] max-sm:min-h-11 max-sm:px-3 max-[23.4rem]:px-2 max-[21.2rem]:px-1.5 max-[21.2rem]:text-[9px] sm:px-5 sm:py-4";

function TabLink({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center whitespace-nowrap border-r-2 border-ink px-5 py-4 font-pixel text-[10px] transition-colors max-menu:hidden ${
        active ? "bg-brand text-white" : "text-[#8a8a92] hover:text-white"
      }`}
    >
      {label}
    </Link>
  );
}

/** A caixa que abre ao toque ou clique, até 930px. Fecha ao tocar fora, ao rolar, com Esc e ao sair dela pelo teclado. */
function usePhoneBox(width: number, margin = 8) {
  const [box, setBox] = useState<{ left: number; top: number } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const open = box !== null;

  useEffect(() => {
    if (!open) {
      return;
    }
    const inside = (target: EventTarget | null) =>
      target instanceof Node && rootRef.current?.contains(target);
    const close = (e: Event) => {
      if (!inside(e.target)) {
        setBox(null);
      }
    };
    const onFocusOut = (e: FocusEvent) => {
      if (e.relatedTarget && !inside(e.relatedTarget)) {
        setBox(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        rootRef.current?.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
        setBox(null);
      }
    };
    const root = rootRef.current;
    document.addEventListener("pointerdown", close);
    document.addEventListener("scroll", close, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    root?.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("scroll", close, true);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
      root?.removeEventListener("focusout", onFocusOut);
    };
  }, [open]);

  const toggle = (trigger: HTMLElement) => {
    if (open) {
      setBox(null);
      return;
    }
    const r = trigger.getBoundingClientRect();
    setBox({
      left: Math.max(8, Math.min(r.left, window.innerWidth - width - margin)),
      top: r.bottom + 4,
    });
  };

  return { rootRef, box, open, toggle, close: () => setBox(null) };
}

function PhoneBox({
  box,
  width,
  items,
  pathname,
  onNavigate,
}: {
  box: { left: number; top: number };
  width: number;
  items: MenuItem[];
  pathname?: string;
  onNavigate: () => void;
}) {
  return (
    <div className="fixed z-50 menu:hidden" style={{ left: box.left, top: box.top, width }}>
      <div
        role="menu"
        className="sticker overflow-y-auto rounded-[10px] bg-surface [--sh:5px]"
        style={{ maxHeight: `calc(100dvh - ${box.top + 12}px)` }}
      >
        {items.map((item) => (
          <MenuLink
            key={item.href}
            {...item}
            current={pathname !== undefined && isMenuItemOpen(item.href, pathname)}
            onNavigate={onNavigate}
          />
        ))}
      </div>
    </div>
  );
}

function isWide(): boolean {
  return window.matchMedia("(min-width: 58.15rem)").matches;
}

/**
 * A caixa do computador abre por CSS, com o mouse ou o foco. Aqui fica só o que o CSS não
 * faz: saber se ela está aberta, para o leitor de tela, e fechar com Esc até o mouse ou o
 * foco sair e voltar.
 */
function useWideBox(rootRef: React.RefObject<HTMLDivElement | null>) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const open = (hover || focus) && !dismissed;

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") {
        return;
      }
      if (rootRef.current?.contains(document.activeElement)) {
        rootRef.current.querySelector<HTMLElement>("[aria-haspopup]")?.focus();
      }
      setDismissed(true);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, rootRef]);

  const handlers = {
    onMouseEnter: () => {
      setHover(isWide());
      setDismissed(false);
    },
    onMouseLeave: () => setHover(false),
    onFocus: () => setFocus(isWide()),
    onBlur: (e: React.FocusEvent<HTMLDivElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget)) {
        setFocus(false);
        setDismissed(false);
      }
    },
  };

  return { open, dismissed, handlers };
}

function GameMenu({ game }: { game: NavGame }) {
  const { rootRef, box, open, toggle, close } = usePhoneBox(188);
  const wide = useWideBox(rootRef);
  const items = gameLinks(game);

  const onTabTap = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (isWide()) {
      e.currentTarget.blur();
      return;
    }
    e.preventDefault();
    toggle(e.currentTarget);
  };

  return (
    <div
      ref={rootRef}
      {...wide.handlers}
      className={`group relative flex items-stretch ${hasPhoneButton(game) ? "" : "max-menu:hidden"}`}
    >
      <Link
        href={`/singles/${game.id}`}
        aria-haspopup="menu"
        aria-expanded={open || wide.open}
        onClick={onTabTap}
        className={`flex items-center gap-1.5 whitespace-nowrap border-r-2 border-ink font-pixel text-[#8a8a92] transition-colors group-hover:bg-brand group-hover:text-white group-focus-within:bg-brand group-focus-within:text-white ${TAB_SIZE}`}
      >
        {gamePixel(game.id, game.name)}
        <ChevronDown
          className={`h-3 w-3 transition-transform group-hover:rotate-180 ${
            open ? "rotate-180" : ""
          }`}
        />
      </Link>

      <div
        className={`invisible absolute left-0 top-full hidden min-w-[160px] translate-y-1 opacity-0 transition-all duration-150 menu:block ${
          wide.dismissed
            ? ""
            : "group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100"
        }`}
      >
        <div
          role="menu"
          className="sticker mt-1 overflow-hidden rounded-[10px] bg-surface [--sh:5px]"
        >
          {items.map((item) => (
            <MenuLink key={item.href} {...item} />
          ))}
        </div>
      </div>

      {box && <PhoneBox box={box} width={188} items={items} onNavigate={close} />}
    </div>
  );
}

function MoreMenu({ items, pathname }: { items: MenuItem[]; pathname: string }) {
  const { rootRef, box, open, toggle, close } = usePhoneBox(212, 20);
  const active = open || items.some((item) => isMenuItemOpen(item.href, pathname));

  return (
    <div ref={rootRef} className="flex items-stretch menu:hidden">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => toggle(e.currentTarget)}
        className={`flex items-center whitespace-nowrap border-r-2 border-ink font-pixel transition-colors ${TAB_SIZE} ${
          active ? "bg-brand text-white" : "text-[#8a8a92]"
        }`}
      >
        MAIS&nbsp;<span aria-hidden>+</span>
      </button>
      {box && (
        <PhoneBox box={box} width={212} items={items} pathname={pathname} onNavigate={close} />
      )}
    </div>
  );
}

function MenuLink({
  href,
  label,
  current,
  onNavigate,
}: MenuItem & {
  current?: boolean;
  onNavigate?: () => void;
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
      className="block whitespace-nowrap border-b-2 border-outline px-4 py-3.5 font-pixel text-[9px] text-[#c9c9d1] transition-colors last:border-b-0 hover:bg-brand hover:text-white focus-visible:outline-offset-[-3px]! max-menu:flex max-menu:min-h-12 max-menu:items-center max-menu:py-0"
    >
      {label}
    </Link>
  );
}
