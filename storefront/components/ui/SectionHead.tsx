import Link from "next/link";

// Section header: big Baloo H2 with an optional pixel eyebrow and an optional
// right-aligned "VER TODAS ›" link.
// G742/G743/G744, só abaixo de 640 px: eyebrowDesktopOnly tira o rótulo de cima da tela, e
// actionBelowOnMobile leva o link para depois da lista (a section em volta precisa ser
// max-sm:flex max-sm:flex-col). O HTML e a ordem de leitura não mudam.
export default function SectionHead({
  title,
  eyebrow,
  action,
  size = "lg",
  heading = "h2",
  eyebrowDesktopOnly = false,
  actionBelowOnMobile = false,
}: {
  title: string;
  eyebrow?: string;
  action?: { label: string; href: string };
  size?: "lg" | "md" | "sm" | "xs";
  heading?: "h1" | "h2";
  eyebrowDesktopOnly?: boolean;
  actionBelowOnMobile?: boolean;
}) {
  // "sm" e "xs" são o "md" mais justo no celular.
  const h2 = {
    lg: "text-4xl sm:text-[44px]",
    md: "text-3xl sm:text-[38px]",
    sm: "text-[26px] sm:text-[38px]",
    xs: "text-[22px] sm:text-[38px]",
  }[size];
  const gap = size === "sm" ? "mb-4 sm:mb-6" : size === "xs" ? "mb-3 sm:mb-6" : "mb-6";
  const Tag = heading;
  return (
    <div className={`${gap} flex flex-wrap items-end justify-between gap-3${actionBelowOnMobile ? " max-sm:contents" : ""}`}>
      <div className={actionBelowOnMobile ? "max-sm:mb-3" : undefined}>
        {eyebrow && (
          <div className={`mb-2 font-pixel text-[10px] text-brand${eyebrowDesktopOnly ? " max-sm:hidden" : ""}`}>{eyebrow}</div>
        )}
        <Tag className={`font-display font-bold leading-none text-white ${h2}`}>
          {title}
        </Tag>
      </div>
      {action && (
        <Link
          href={action.href}
          className={`inline-flex min-h-11 items-center font-pixel text-[10px] text-white${
            actionBelowOnMobile ? " max-sm:order-last max-sm:mt-3 max-sm:self-start" : ""
          }`}
        >
          <span className="border-b-[3px] border-brand pb-1">
            {action.label}
          </span>
        </Link>
      )}
    </div>
  );
}
