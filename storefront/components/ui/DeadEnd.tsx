import Image from "next/image";
import Container from "@/components/ui/Container";

// Cartão das telas sem saída: página que não existe e página que não abriu. Não
// depende do catálogo nem do carrinho, porque aparece também quando eles falham.
// Lote 247 (G747): no celular o cartão encolhe, para a busca e os botões caberem na primeira tela.
export default function DeadEnd({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <Container narrow className="py-5 sm:py-16">
      <div className="sticker sticker-5 mx-auto flex max-w-xl flex-col items-center gap-4 rounded-[18px] border-brand bg-surface px-4 py-5 text-center [--sh:8px] sm:gap-5 sm:px-10 sm:py-12">
        <Image
          unoptimized
          src="/mascot.png"
          alt=""
          width={80}
          height={80}
          className="h-14 w-14 rounded-full border-4 border-outline object-cover sm:h-20 sm:w-20"
        />
        <h1 className="font-display text-3xl font-bold leading-tight text-white sm:text-4xl">{title}</h1>
        <p className="max-w-md text-[15px] leading-relaxed text-white">{text}</p>
        {children}
      </div>
    </Container>
  );
}

const BUTTON =
  "arcade-press sticker inline-flex min-h-12 w-full max-w-md items-center justify-center rounded-[10px] px-5 py-3 font-pixel text-[10px] [--sh:4px] sm:w-auto";

export const DEAD_END_BUTTON = {
  main: `${BUTTON} bg-brand text-outline`,
  link: `${BUTTON} bg-royal text-white`,
  whatsapp: `${BUTTON} bg-brand-soft text-outline`,
} as const;
