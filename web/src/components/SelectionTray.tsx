import { useCallback, useState } from "react";
import { Check, Copy, ImageDown, Trash2 } from "lucide-react";
import { exportImage, getGame } from "../api";
import { buildBuyMessage } from "../pickedCards";
import { useSelection } from "../selection";
import { Button } from "./ui/button";
import { insetOf, useSidebar } from "./ui/sidebar";

export default function SelectionTray() {
  const { items, count, clear } = useSelection();
  const { collapsed } = useSidebar();
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onExport = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const blob = await exportImage(items.map((i) => ({ game: i.game, set: i.set, number: i.number })));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "compro-cartas.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não deu para gerar a imagem. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }, [items]);

  const onCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(buildBuyMessage(items, getGame()));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Não deu para copiar. Libere a área de transferência no navegador.");
    }
  }, [items]);

  if (count === 0) {
    return null;
  }

  return (
    <div className={`fixed inset-x-0 bottom-0 z-40 border-t-[3px] border-outline bg-panel/95 backdrop-blur ${insetOf(collapsed)}`}>
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
        <span className="text-sm text-slate-200">
          <span className="font-semibold text-sky-300">{count}</span> carta{count === 1 ? "" : "s"}{" "}
          escolhida{count === 1 ? "" : "s"}
        </span>
        {error && <span className="text-xs text-rose-300">{error}</span>}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" onClick={onCopy}>
            {copied ? <Check className="text-emerald-400" /> : <Copy />}
            {copied ? "Copiada" : "Copiar mensagem"}
          </Button>
          <Button variant="ghost" onClick={clear}>
            <Trash2 />
            Limpar
          </Button>
          <Button variant="primary" onClick={onExport} disabled={busy}>
            <ImageDown />
            {busy ? "Gerando…" : "Baixar imagem"}
          </Button>
        </div>
      </div>
    </div>
  );
}
