import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { Button } from "./ui/button";

const THUMB = "h-12 w-12 rounded-[8px] border-2 border-outline object-cover";

function PickedPhoto({ file, onRemove }: { file: File; onRemove: () => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return (
    <span className="relative">
      {url && <img src={url} alt={file.name} className={THUMB} />}
      <button
        type="button"
        aria-label={`Tirar a foto ${file.name}`}
        onClick={onRemove}
        className="absolute -right-2 -top-2 rounded-full border-2 border-outline bg-panel p-0.5 text-slate-200 after:absolute after:-inset-2"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

// As fotos de um item que ainda não existe. copied são as do lote que já temos: valem
// enquanto a pessoa não escolher outras.
export default function PhotoPick({
  files,
  onFiles,
  copied,
  empty,
}: {
  files: File[];
  onFiles: (files: File[]) => void;
  copied: string[];
  empty: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const copying = files.length === 0 && copied.length > 0;
  return (
    <div role="group" aria-label="Foto" className="col-span-2 flex flex-col gap-1">
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Foto</span>
      <div className="flex min-h-9 flex-wrap items-center gap-2">
        {files.map((file, i) => (
          <PickedPhoto
            key={`${file.name}-${file.lastModified}-${i}`}
            file={file}
            onRemove={() => onFiles(files.filter((f) => f !== file))}
          />
        ))}
        {copying && copied.map((url) => <img key={url} src={url} alt="" className={THUMB} />)}
        <input
          ref={input}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            onFiles([...files, ...Array.from(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <Button variant="outline" size="sm" className="max-sm:h-11" onClick={() => input.current?.click()} whileStale>
          <Camera className="h-4 w-4" />
          {files.length > 0 ? "Mais fotos" : copying ? "Trocar foto" : "Escolher fotos"}
        </Button>
        {files.length === 0 && (
          <span className="text-xs text-slate-400">{copying ? "Copiada do lote que já temos." : empty}</span>
        )}
      </div>
    </div>
  );
}
