import { cookies } from "next/headers";
import ComplementView from "@/components/checkout/ComplementView";
import { COMPLEMENT_COOKIE, isComplementToken } from "@/lib/join-handoff";

export const metadata = {
  title: "Complemento do pedido",
  robots: { index: false },
};

// G906: o código do link chega pelo cookie que /complemento/<código> gravou, não
// pelo endereço. Sem cookie, a tela de link expirado.
export default async function ComplementoPage() {
  const token = (await cookies()).get(COMPLEMENT_COOKIE)?.value;
  return <ComplementView token={isComplementToken(token) ? token : ""} />;
}
