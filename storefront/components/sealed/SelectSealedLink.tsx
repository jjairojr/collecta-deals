"use client";

import Link from "next/link";
import { sealedItem, trackSelectItem } from "@/lib/analytics";
import type { Sealed } from "@/lib/types";

/** Link do produto que conta o clique, para uma lista montada no servidor. */
export default function SelectSealedLink({
  item,
  listName,
  className,
  children,
}: {
  item: Sealed;
  listName: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={`/selado/${item.slug}`} onClick={() => trackSelectItem(sealedItem(item), listName)} className={className}>
      {children}
    </Link>
  );
}
