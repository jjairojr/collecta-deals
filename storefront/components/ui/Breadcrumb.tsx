import Link from "next/link";

// Pixel breadcrumb. Segments must be accent-free (Press Start 2P has no accents)
// — callers pass already-normalized uppercase labels. A segment with an href
// becomes a link; the last segment is the current page and stays plain.
export interface Crumb {
  label: string;
  href?: string;
  /** Fora da trilha no celular: o nome do produto, que o h1 logo abaixo já diz. */
  desktopOnly?: boolean;
  /** G742: fora da trilha só abaixo de 640 px. De 640 para cima, a trilha fica inteira. */
  hideOnMobile?: boolean;
}

export default function Breadcrumb({ items, className }: { items: Crumb[]; className?: string }) {
  return (
    <nav
      aria-label="Trilha"
      className={`font-pixel text-[9px] leading-relaxed text-faint${className ? ` ${className}` : ""}`}
    >
      {items.map((it, i) => {
        const last = i === items.length - 1;
        return (
          <span key={it.label} className={it.desktopOnly ? "max-lg:hidden" : it.hideOnMobile ? "max-sm:hidden" : undefined}>
            {i > 0 && <span className="mx-1.5 text-faint">{">"}</span>}
            {it.href && !last ? (
              <Link href={it.href} className="text-faint transition-colors hover:text-brand">
                {it.label}
              </Link>
            ) : (
              <span className={last ? "text-brand-soft" : ""}>{it.label}</span>
            )}
          </span>
        );
      })}
    </nav>
  );
}
