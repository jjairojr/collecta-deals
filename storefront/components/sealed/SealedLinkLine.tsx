import Link from "next/link";
import { sealedLinkName } from "@/lib/sealed-links";
import type { Sealed } from "@/lib/types";

// Uma linha de texto com o nome do selado como link (G553). Sem item, nada.
export default function SealedLinkLine({
  lead,
  items,
  className = "mt-6",
}: {
  lead: string;
  items: Pick<Sealed, "slug" | "name" | "headline">[];
  className?: string;
}) {
  if (items.length === 0) {
    return null;
  }
  return (
    <p className={`${className} text-sm text-muted`}>
      {lead}{" "}
      {items.map((s, i) => (
        <span key={s.slug}>
          {i > 0 ? ", " : ""}
          <Link href={`/selado/${s.slug}`} className="text-brand-soft underline underline-offset-4 hover:no-underline">
            {sealedLinkName(s)}
          </Link>
        </span>
      ))}
      .
    </p>
  );
}
