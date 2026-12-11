import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";

// Uma parte da tela que não carregou avisa e deixa tentar de novo ali mesmo, sem
// recarregar a página: sumir calada parece que não há dado.
export default function LoadError({
  children,
  onRetry,
  retry: label = "Tentar de novo",
  retrying = "Tentando…",
  className,
}: {
  children: string;
  onRetry: () => Promise<void>;
  retry?: string;
  retrying?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const retry = () => {
    setBusy(true);
    void onRetry().finally(() => setBusy(false));
  };
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] border-2 border-rose-900/50 bg-rose-950/30 px-4 py-3 text-sm text-rose-200",
        className,
      )}
    >
      <span>{children}</span>
      <Button variant="outline" size="sm" onClick={retry} disabled={busy} whileStale>
        <RefreshCw className={busy ? "animate-spin" : ""} />
        {busy ? retrying : label}
      </Button>
    </div>
  );
}
