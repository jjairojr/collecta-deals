"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Search, ShoppingCart, User } from "lucide-react";
import { useAccount } from "@/lib/account";
import { useCart } from "@/lib/cart";
import { pixelText } from "@/lib/format";
import { SEARCH_PATH } from "@/lib/search-path";
import { SEARCH_PLACEHOLDER, typedTerm, useKeepTypedText, useSearchedTerm, useSiteSearch } from "@/lib/use-site-search";
import Container from "@/components/ui/Container";
import { LOGO_SIZE } from "@/lib/logo";

/**
 * No celular são duas linhas: marca e conta; busca e carrinho. Ao rolar, só a segunda
 * fica presa: o topo prende 49px acima da tela (a altura da primeira), e desce inteiro
 * quando o teclado chega à marca ou à conta. A classe topo-fixo (globals.css) faz a
 * página parar abaixo dela. De 640px para cima é uma linha só, que não prende.
 */
export default function Header() {
  const { count } = useCart();
  const { status, user } = useAccount();
  const search = useSiteSearch();
  const searched = useSearchedTerm();
  const [q, setQ] = useState("");
  useEffect(() => setQ(searched), [searched]);
  // Depois do efeito de cima: ao carregar, o texto já digitado vale mais que o termo vazio.
  const field = useRef<HTMLInputElement>(null);
  useKeepTypedText(field, setQ);

  return (
    <header className="topo-fixo relative z-40 border-b-[6px] border-outline bg-brand max-sm:sticky max-sm:-top-[49px] max-sm:has-[.linha-1:focus-visible]:top-0">
      <Container className="items-center max-sm:grid max-sm:grid-cols-[minmax(0,1fr)_auto] max-sm:gap-x-3 max-sm:gap-y-[9px] max-sm:pb-[9px] max-sm:pt-1.5 sm:flex sm:gap-6 sm:py-4">
        <Link
          href="/"
          className="linha-1 flex shrink-0 items-center gap-2.5 max-sm:justify-self-start sm:gap-3"
          aria-label="Collecta — início"
        >
          <span
            className="sticker grid h-10 w-10 place-items-center overflow-hidden rounded-[11px] bg-royal max-sm:[--sh:3px]! sm:h-[52px] sm:w-[52px] sm:rounded-[14px]"
            style={{ ["--sh" as string]: "4px" }}
          >
            <Image
              unoptimized
              src="/mascot.png"
              alt=""
              width={52}
              height={54}
              className="h-full w-full object-cover"
            />
          </span>
          {/* G1290: no celular o logo não cresce com a letra (LOGO_SIZE). */}
          <span className={`font-display logo-shadow ${LOGO_SIZE} leading-none text-white sm:text-[34px]`}>
            COLLECTA
          </span>
        </Link>

        <form
          action={SEARCH_PATH}
          onSubmit={(e) => {
            e.preventDefault();
            search(typedTerm(e.currentTarget));
          }}
          className="sticker flex min-w-0 items-stretch rounded-[10px] sm:overflow-hidden bg-white max-sm:order-3 max-sm:h-11 max-sm:[--sh:3px]! sm:max-w-[520px] sm:flex-1"
          style={{ ["--sh" as string]: "4px" }}
        >
          <input
            name="q"
            enterKeyHint="search"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            ref={field}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={SEARCH_PLACEHOLDER}
            aria-label="Buscar no site"
            className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-base text-outline outline-none placeholder:text-faint max-sm:text-ellipsis max-sm:placeholder:text-[15px] max-[24.3rem]:placeholder:text-[13px] sm:px-3.5 sm:text-sm"
          />
          {/* G1334: no celular o botão tem 36 px dentro da borda de 4 px. O ::before transparente
              cobre a borda de cima, a de baixo e a da direita: 50x44 de toque, sem mudar o desenho.
              Por isso o form só corta (overflow-hidden) do sm para cima, e o canto vem do botão. */}
          <button
            type="submit"
            className="shrink-0 border-l-4 border-outline bg-brand-soft font-pixel text-[10px] text-outline max-sm:relative max-sm:grid max-sm:w-[46px] max-sm:place-items-center max-sm:rounded-r-[6px] max-sm:before:absolute max-sm:before:-inset-y-1 max-sm:before:left-0 max-sm:before:-right-1 sm:px-4"
          >
            <Search size={20} strokeWidth={3} aria-hidden className="sm:hidden" />
            <span className="max-sm:sr-only">BUSCAR</span>
          </button>
        </form>

        <div className="ml-auto flex shrink-0 items-center gap-3 max-sm:contents sm:gap-5">
          <Link
            href={status === "ready" ? "/conta" : "/conta/entrar"}
            aria-label={status === "ready" ? "Minha conta" : "Entrar"}
            className="linha-1 flex items-center gap-2 text-right leading-tight max-sm:order-2 max-sm:justify-self-end"
          >
            <span className="sticker grid h-10 w-10 place-items-center rounded-[10px] bg-white text-outline [--sh:3px] max-sm:[--sh:3px]!">
              <User size={18} strokeWidth={2.5} aria-hidden />
            </span>
            <span className="hidden sm:block">
              <span className="block font-pixel text-[8px] text-brand-soft">
                {status === "ready" ? "PLAYER 1" : "CONTA"}
              </span>
              <span className="block max-w-[120px] truncate font-pixel text-[10px] text-white">
                {status === "ready" && user ? pixelText((user.displayName || user.username).split(" ")[0]) : "ENTRAR"}
              </span>
            </span>
          </Link>
          <Link
            href="/carrinho"
            className="arcade-press sticker relative flex items-center gap-1.5 rounded-[10px] bg-royal px-2.5 font-pixel text-[10px] text-white max-sm:order-4 max-sm:h-11 max-sm:[--sh:3px]! sm:gap-2 sm:px-3.5 sm:py-2.5"
            style={{ ["--sh" as string]: "4px" }}
          >
            <ShoppingCart size={20} strokeWidth={2.6} aria-hidden className="sm:hidden" />
            <span className="max-sm:sr-only">CARRINHO</span>
            <span className="grid h-5 min-w-5 place-items-center rounded-full border-2 border-outline bg-brand-soft px-1 font-pixel text-[9px] text-outline">
              {count}
            </span>
          </Link>
        </div>
      </Container>
    </header>
  );
}
