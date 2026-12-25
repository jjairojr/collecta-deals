import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { whatsappURL } from "@/lib/whatsapp";

/** G1052 e G1053: a mensagem pronta e a origem do WhatsApp, iguais nas 2 telas da busca. */
export const ASK_TO_BRING_ORIGIN = "busca_colecao";
export function askToBringURL(code: string): string {
  return whatsappURL(`Procurei selado da ${code} no site e não achei. Vocês conseguem trazer?`);
}

/**
 * G1052: a busca de uma coleção de One Piece achou só cartas, e a loja não vende nenhum
 * selado dela agora. É a pessoa que escreve para a loja; o site não promete nada depois.
 */
export default function MissingSealed({ code }: { code: string }) {
  return (
    <p className="mt-2 text-sm text-white">
      Não temos selado da {code} agora.{" "}
      <WhatsAppLink
        href={askToBringURL(code)}
        origin={ASK_TO_BRING_ORIGIN}
        className="whitespace-nowrap font-semibold text-brand-soft underline underline-offset-2"
      >
        Pergunte no WhatsApp
      </WhatsAppLink>{" "}
      se a loja consegue trazer.
    </p>
  );
}
