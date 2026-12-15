import Link from "next/link";

// Section header: big Baloo H2 with an optional pixel eyebrow and an optional
// right-aligned "VER TODAS ›" link.
export default function SectionHead({
  title,
  eyebrow,
  action,
  size = "lg",
  heading = "h2",
  tight = false,
}: {
  title: string;
  eyebrow?: string;
  action?: { label: string; href: string };
  size?: "lg" | "md" | "sm";
  heading?: "h1" | "h2";
  /** Menos espaço embaixo no celular: as listas de selados (lote 236). */
  tight?: boolean;
}) {
  // "sm" é o "md" mais justo no celular. "lg" é só do início: lá, no celular, título e link
  // ficam numa linha só, sem a linha rosa, para os produtos subirem (G738, lote 235).
  const lg = size === "lg";
  const h2 = { lg: "text-2xl sm:text-[44px]", md: "text-3xl sm:text-[38px]", sm: "text-[26px] sm:text-[38px]" }[size];
  const Tag = heading;
  return (
    <div className={`${size === "md" ? "mb-6" : "mb-4 sm:mb-6"} flex flex-wrap items-end justify-between gap-3 ${lg ? "max-sm:items-center" : ""} ${tight ? "max-sm:mb-3" : ""}`}>
      <div>
        {eyebrow && (
          <div className={`mb-2 font-pixel text-[10px] text-brand ${lg ? "max-sm:hidden" : ""}`}>{eyebrow}</div>
        )}
        <Tag className={`font-display font-bold leading-none text-white ${h2}`}>
          {title}
        </Tag>
      </div>
      {action && (
        <Link
          href={action.href}
          className="inline-flex min-h-11 items-center font-pixel text-[10px] text-white"
        >
          <span className="border-b-[3px] border-brand pb-1">
            {action.label}
          </span>
        </Link>
      )}
    </div>
  );
}
