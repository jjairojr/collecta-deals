import Image from "next/image";
import Link from "next/link";
import { Lock } from "lucide-react";
import Container from "@/components/ui/Container";
import { LOGO_SIZE } from "@/lib/logo";

/**
 * Topo do checkout: só a marca e o cadeado. O caminho de volta é o "Voltar ao carrinho" da tela.
 * Também é o topo da página do pedido (ShopTop).
 * G1289/G1291 (design.md "G1288-G1291", item 4): com letra grande o "Pagamento seguro" ganha linha
 * própria embaixo do logo, numa linha só. O topo é @container; 19.5em do topo inteiro = os 17em
 * da área do conteúdo (320 - 2 x 20 px), então a 100% nunca liga.
 * G1290: o logo não cresce com a letra (até 28 px e no máximo 8,75% da tela, sem ajuste de texto
 * do celular). A 320 ou mais, 100%, continua com 28 px.
 */
export default function CheckoutHeader() {
  return (
    <header className="border-b-[6px] border-outline bg-brand @container">
      <Container narrow className="flex items-center gap-3 pb-2.5 pt-2 @max-[19.5em]:flex-wrap">
        <Link href="/" className="flex items-center gap-3" aria-label="Collecta — início">
          <span className="sticker block h-11 w-11 shrink-0 overflow-hidden rounded-[12px] bg-royal [--sh:3px]">
            <Image unoptimized src="/mascot.png" alt="" width={44} height={46} className="h-full w-full object-cover" />
          </span>
          <span className={`font-display logo-shadow ${LOGO_SIZE} leading-none text-white`}>COLLECTA</span>
        </Link>
        <span className="ml-auto flex items-center gap-2 text-outline @max-[19.5em]:ml-0 @max-[19.5em]:basis-full">
          <Lock size={18} strokeWidth={2.6} aria-hidden />
          <span className="text-[13px] font-bold leading-[1.15] @max-[19.5em]:whitespace-nowrap">
            Pagamento{" "}
            <br className="@max-[19.5em]:hidden" />
            seguro
          </span>
        </span>
      </Container>
    </header>
  );
}
