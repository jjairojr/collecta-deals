import type { EventLine } from "@/lib/events";

/** O quadro de dias e horários de /torneios: o dia à esquerda, o evento à direita. */
export default function EventList({ lines }: { lines: EventLine[] }) {
  return (
    <ul
      aria-label="Dias e horários"
      className="sticker mt-5 divide-y divide-white/15 rounded-[14px] bg-surface px-5 py-1.5 [--sh:6px] sm:max-w-xl"
    >
      {lines.map((l) => (
        <li key={`${l.when} ${l.name} ${l.detail}`} className="grid grid-cols-[104px_minmax(0,1fr)] gap-3 py-3 text-sm">
          <span className="font-bold text-brand-soft">{l.when}</span>
          <span className="text-[#c9c9d1]">
            <strong className="block text-[15px] font-bold text-white">{l.name}</strong>
            {l.detail}
          </span>
        </li>
      ))}
    </ul>
  );
}
