"use client";

import { usePathname } from "next/navigation";
import CheckoutHeader from "@/components/chrome/CheckoutHeader";

/**
 * Faixa, topo e menu da loja em toda página, menos no checkout e no pedido, que ficam só com a marca.
 * G434: na tela do Pix, o carrinho com "1" fazia parecer que a compra não fechou.
 * G884: no /carrinho do celular, a faixa e o menu de categorias somem, para o − / + / Tirar
 * ficarem acima da barra do FINALIZAR a 320. O topo com a marca, a busca e o carrinho fica.
 * O embrulho sai em toda página, para a faixa e o menu não remontarem ao trocar de página.
 */
export default function ShopTop({
  strip,
  menu,
  children,
}: {
  strip: React.ReactNode;
  menu: React.ReactNode;
  children: React.ReactNode;
}) {
  const path = usePathname();
  if (path === "/checkout" || path.startsWith("/pedido/")) return <CheckoutHeader />;
  const hide = path === "/carrinho" ? "max-lg:hidden" : undefined;
  return (
    <>
      <div className={hide}>{strip}</div>
      {children}
      <div className={hide}>{menu}</div>
    </>
  );
}
