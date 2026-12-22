import Link from "next/link";

// Section header: big Baloo H2 with an optional pixel eyebrow and an optional
// right-aligned "VER TODAS ›" link.
export default function SectionHead({
  title,
  eyebrow,
  action,
  size = "lg",
  heading = "h2",
}: {
  title: string;
  eyebrow?: string;
  // className entra no link (ex.: "max-md:hidden" quando um botão logo acima já leva ao mesmo lugar).
  action?: { label: string; href: string; className?: string };
  size?: "lg" | "md" | "sm";
  heading?: "h1" | "h2";
}) {
  // "sm" é o "md" mais justo no celular.
  const h2 = { lg: "text-4xl sm:text-[44px]", md: "text-3xl sm:text-[38px]", sm: "text-[26px] sm:text-[38px]" }[size];
  const Tag = heading;
  return (
    <div className={`${size === "sm" ? "mb-4 sm:mb-6" : "mb-6"} flex flex-wrap items-end justify-between gap-3`}>
      <div>
        {eyebrow && (
          <div className="mb-2 font-pixel text-[10px] text-brand">{eyebrow}</div>
        )}
        <Tag className={`font-display font-bold leading-none text-white ${h2}`}>
          {title}
        </Tag>
      </div>
      {action && (
        <Link
          href={action.href}
          className={["inline-flex min-h-11 items-center font-pixel text-[10px] text-white", action.className]
            .filter(Boolean)
            .join(" ")}
        >
          <span className="border-b-[3px] border-brand pb-1">
            {action.label}
          </span>
        </Link>
      )}
    </div>
  );
}
