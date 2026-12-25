import type { Metadata } from "next";
import DeadLinkSearch from "@/components/ui/DeadLinkSearch";

// O Next já põe o noindex e o status 404; aqui vai só o que a pessoa lê.
export const metadata: Metadata = {
  title: "Página não encontrada",
  description: "Este endereço não existe ou saiu do site da Collecta.",
};

// G1181: a tela lê o endereço (produto ou coleção) e mostra o caminho mais curto.
export default function NotFound() {
  return <DeadLinkSearch />;
}
