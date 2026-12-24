export function SearchTitle({ children }: { children: React.ReactNode }) {
  return (
    <>
      <p className="font-pixel text-[10px] text-brand">RESULTADO DA BUSCA</p>
      <h1 className="font-display mt-2 break-words text-[34px] font-bold leading-[1.1] text-white sm:text-[44px]">
        {children}
      </h1>
    </>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="font-display mb-4 text-[28px] font-bold leading-tight text-white">{children}</h2>;
}

export const SEARCH_GRID = "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5";

export const SEARCH_BUTTON =
  "arcade-press sticker inline-flex min-h-12 items-center justify-center rounded-[10px] px-5 text-center font-pixel text-[10px] leading-relaxed [--sh:4px]";

/** O aviso logo abaixo do título: o número que não existe (G939) e o teto de preço do jogo. */
export function SearchNotice({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 text-sm text-muted">{children}</p>;
}
