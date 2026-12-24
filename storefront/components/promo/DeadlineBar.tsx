"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { useCart } from "@/lib/cart";
import { HIDDEN_ATTR, hidesBar } from "@/lib/deadline-bar";

/** The top bar, out of the way where it contradicts a pre-order (lib/deadline-bar.ts). */
export default function DeadlineBar({ conflicts, children }: { conflicts: string[]; children: React.ReactNode }) {
  const pathname = usePathname();
  const { lines } = useCart();
  const hidden = hidesBar(pathname, lines, conflicts);

  // The script in the layout hid the bar until the cart was read; from then on, this does.
  useEffect(() => {
    if (hidden || (pathname !== "/carrinho" && pathname !== "/checkout")) {
      document.documentElement.removeAttribute(HIDDEN_ATTR);
    }
  }, [hidden, pathname]);

  return hidden ? null : <div data-faixa data-nosnippet="">{children}</div>;
}
