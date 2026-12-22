import Image from "next/image";
import Link from "next/link";
import { Lock } from "lucide-react";
import Container from "@/components/ui/Container";

/** Topo do checkout: só a marca e o cadeado. O caminho de volta é o "Voltar ao carrinho" da tela.
 *  Abaixo de 360 px a marca e os vãos encolhem um pouco para o "Pagamento seguro" caber dentro do
 *  recuo da página, mesmo com a barra de rolagem do WebKit (G928). De 360 para cima nada muda. */
export default function CheckoutHeader() {
  return (
    <header className="border-b-[6px] border-outline bg-brand">
      <Container narrow className="flex items-center gap-3 pb-2.5 pt-2 max-[359px]:gap-2">
        <Link href="/" className="flex min-w-0 items-center gap-3 max-[359px]:gap-2" aria-label="Collecta — início">
          <span className="sticker block h-11 w-11 shrink-0 overflow-hidden rounded-[12px] bg-royal [--sh:3px]">
            <Image unoptimized src="/mascot.png" alt="" width={44} height={46} className="h-full w-full object-cover" />
          </span>
          <span className="font-display logo-shadow text-[28px] leading-none text-white max-[359px]:text-[24px]">COLLECTA</span>
        </Link>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-outline max-[359px]:gap-1.5">
          <Lock size={18} strokeWidth={2.6} aria-hidden />
          <span className="text-[13px] font-bold leading-[1.15]">
            Pagamento
            <br />
            seguro
          </span>
        </span>
      </Container>
    </header>
  );
}
