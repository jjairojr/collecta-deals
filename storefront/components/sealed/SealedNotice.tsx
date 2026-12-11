import ContentsText from "@/components/sealed/ContentsText";
import { SEALED_NOTICE_ID } from "@/lib/sealed-notice";

/** O aviso logo acima de comprar: a mesma caixa da pré-venda. É informação, não erro. */
export default function SealedNotice({ text }: { text: string }) {
  return (
    <p
      id={SEALED_NOTICE_ID}
      className="mt-3.5 rounded-[8px] border-[3px] border-brand bg-outline px-3 py-[9px] text-[15px] leading-[1.4] text-white"
    >
      <ContentsText text={text} />
    </p>
  );
}
