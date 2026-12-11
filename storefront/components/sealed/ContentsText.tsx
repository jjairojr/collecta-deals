import { NO_BOOSTER } from "@/lib/sealed-guide";

/** O texto de "o que vem". Quando começa avisando que não traz booster, essa frase vai em destaque. */
export default function ContentsText({ text }: { text: string }) {
  if (!text.startsWith(NO_BOOSTER)) {
    return <>{text}</>;
  }
  return (
    <>
      <strong className="text-white">{NO_BOOSTER}</strong>
      {text.slice(NO_BOOSTER.length)}
    </>
  );
}
