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

/** `compact`: 24 px no celular, para o título da prateleira de presente caber em 1 linha (G1224+G1225). */
export function SectionTitle({ children, compact = false }: { children: React.ReactNode; compact?: boolean }) {
  const size = compact ? "text-[24px] sm:text-[28px]" : "text-[28px]";
  return <h2 className={`font-display mb-4 ${size} font-bold leading-tight text-white`}>{children}</h2>;
}

export const SEARCH_GRID = "grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 lg:gap-5";

/** G1224: as sugestões da busca sem resultado viram chips de 44 px, fora da frase. */
export const SEARCH_CHIP =
  "inline-flex min-h-11 max-w-full items-center rounded-full border border-brand-soft/70 px-4 text-[15px] leading-tight text-brand-soft break-words hover:bg-brand-soft hover:text-outline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-soft";

export const SEARCH_BUTTON =
  "arcade-press sticker inline-flex min-h-12 items-center justify-center rounded-[10px] px-5 text-center font-pixel text-[10px] leading-relaxed [--sh:4px]";
