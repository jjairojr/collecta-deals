"use client";

import { usePathname } from "next/navigation";
import { useCart } from "@/lib/cart";
import { hidesBar } from "@/lib/deadline-bar";

/** The top bar, out of the way where it contradicts a pre-order (lib/deadline-bar.ts). */
export default function DeadlineBar({ conflicts, children }: { conflicts: string[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const { lines } = useCart();
  return hidesBar(pathname, lines, conflicts) ? null : children;
}
