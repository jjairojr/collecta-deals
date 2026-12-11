import { useEffect, useRef, useState } from "react";
import { getItemPhoto, uploadTradePhotos, type PurchaseItem } from "../api";
import { reasonOf } from "../errors";
import { shrinkPhoto } from "../photo";
import { isOwnPhoto, photosOf } from "./ItemPhotos";
import { Button } from "./ui/button";

// As fotos de um item que já entrou no estoque. copies são fotos de outro lote: vão como
// arquivo novo, porque apagar a foto de um lote apaga o arquivo.
export interface PhotoJob {
  // Vazio quando o servidor disse que o item entrou, mas não disse qual é.
  id?: string;
  name: string;
  game?: string;
  // O jogo em que o item aparece em Anúncios. Vazio: acessório, que aparece em todos.
  shopGame?: string;
  files: File[];
  copies: string[];
}

interface LeftJob extends PhotoJob {
  key: number;
  reason: string;
}

// usePhotosLeft manda as fotos e guarda as que não subiram. A falha nunca sobe para o
// formulário: o item já entrou, e repetir o cadastro lançaria em dobro.
export function usePhotosLeft(stock: PurchaseItem[], reread: () => Promise<void> | void) {
  const [left, setLeft] = useState<LeftJob[]>([]);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const next = useRef(0);

  // A foto pode ter subido sem a resposta chegar: a lista nova é que sabe.
  useEffect(() => {
    const done = new Set(stock.filter((t) => photosOf(t).some(isOwnPhoto)).map((t) => t.id));
    setLeft((all) => (all.some((j) => j.id && done.has(j.id)) ? all.filter((j) => !j.id || !done.has(j.id)) : all));
  }, [stock]);

  const send = async (job: PhotoJob | LeftJob) => {
    if (!job.id) {
      setLeft((all) => [...all, { ...job, key: next.current++, reason: "Mande a foto pelo lápis do item, na lista." }]);
      return;
    }
    const key = "key" in job ? job.key : next.current++;
    let reason: string | null = null;
    try {
      const photos = job.files.length > 0 ? job.files.map(shrinkPhoto) : job.copies.map(getItemPhoto);
      await uploadTradePhotos(job.id, await Promise.all(photos), job.game);
    } catch (err: unknown) {
      reason = reasonOf(err);
    }
    setLeft((all) => {
      const others = all.filter((j) => j.key !== key);
      return reason === null ? others : [...others, { ...job, key, reason }];
    });
  };

  const retry = async (job: LeftJob) => {
    if (running.current) {
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      await send(job);
      await reread();
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return { left, busy, send, retry };
}

export default function PhotoLeftNotice({
  job,
  busy,
  onSend,
  onPublish,
}: {
  job: LeftJob;
  busy: boolean;
  onSend: () => void;
  onPublish: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border-2 border-outline bg-amber-500/10 px-4 py-3 text-sm text-amber-300"
    >
      <div className="min-w-0">
        <div className="font-semibold">O item entrou no estoque, mas a foto não subiu.</div>
        <div className="text-[11px] text-amber-300/80">
          {job.name}. {job.reason}
        </div>
      </div>
      {job.id && (
        <Button variant="outline" size="sm" className="max-sm:h-11" disabled={busy} onClick={onSend}>
          {busy ? "Mandando…" : "Mandar a foto de novo"}
        </Button>
      )}
      <Button variant="outline" size="sm" className="max-sm:h-11" disabled={busy} onClick={onPublish} whileStale>
        Abrir em Anúncios
      </Button>
    </div>
  );
}
