import Image from "next/image";
import Link from "next/link";
import { Lock } from "lucide-react";
import Container from "@/components/ui/Container";

/** Topo do checkout: só a marca e o cadeado. O caminho de volta é o "Voltar ao carrinho" da tela. */
export default function CheckoutHeader() {
  return (
    <header className="border-b-[6px] border-outline bg-brand">
      <Container narrow className="flex items-center gap-3 pb-2.5 pt-2">
        <Link href="/" className="flex items-center gap-3" aria-label="Collecta — início">
          <span className="sticker block h-11 w-11 shrink-0 overflow-hidden rounded-[12px] bg-royal [--sh:3px]">
            <Image unoptimized src="/mascot.png" alt="" width={44} height={46} className="h-full w-full object-cover" />
          </span>
          <span className="font-display logo-shadow text-[28px] leading-none text-white">COLLECTA</span>
        </Link>
        <span className="ml-auto flex items-center gap-2 text-outline">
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
