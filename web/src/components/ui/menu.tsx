import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "./button";

export interface MenuItem {
  label: string;
  icon: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  // Uma linha pequena: o que a ação faz, ou por que está desligada.
  note?: string;
  danger?: boolean;
}

const WIDTH = 240;

// O "⋯" de uma linha. Abre por cima da página, e não dentro da tabela, que corta o
// que passa da largura dela.
// No celular o gatilho pode vir de contorno e com texto ("Mais"), do tamanho de um dedo.
export function Menu({
  label,
  items,
  disabled,
  variant = "ghost",
  className = "px-2.5",
  text,
}: {
  label: string;
  items: MenuItem[];
  disabled?: boolean;
  variant?: "ghost" | "outline";
  className?: string;
  text?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top?: number; bottom?: number } | null>(null);

  const open = () => {
    const r = trigger.current?.getBoundingClientRect();
    if (!r) {
      return;
    }
    const left = Math.max(8, Math.min(r.right - WIDTH, document.documentElement.clientWidth - WIDTH - 8));
    setAt(
      r.bottom > window.innerHeight * 0.6
        ? { left, bottom: window.innerHeight - r.top + 4 }
        : { left, top: r.bottom + 4 },
    );
  };

  useEffect(() => {
    if (!at) {
      return;
    }
    panel.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    const close = () => setAt(null);
    const onDown = (e: PointerEvent) => {
      const target = e.target;
      if (target instanceof Node && !panel.current?.contains(target) && !trigger.current?.contains(target)) {
        close();
      }
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape" || e.key === "Tab") {
      setAt(null);
      trigger.current?.focus();
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") {
      return;
    }
    e.preventDefault();
    const options = [...(panel.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])];
    const now = options.findIndex((o) => o === document.activeElement);
    const step = e.key === "ArrowDown" ? 1 : -1;
    options[(now + step + options.length) % options.length]?.focus();
  };

  return (
    <>
      <Button
        ref={trigger}
        variant={variant}
        size="sm"
        className={className}
        disabled={disabled}
        title="Mais ações"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={at !== null}
        onClick={() => (at ? setAt(null) : open())}
      >
        <MoreHorizontal className="h-4 w-4" />
        {text}
      </Button>
      {at &&
        createPortal(
          <div
            ref={panel}
            role="menu"
            aria-label={label}
            onKeyDown={onKeyDown}
            style={{ ...at, width: WIDTH }}
            className="fixed z-50 rounded-[12px] border-[3px] border-outline bg-panel p-1 shadow-2xl shadow-black/60"
          >
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  setAt(null);
                  it.onSelect();
                }}
                className={cn(
                  "flex w-full items-start gap-2.5 rounded-[8px] px-3 py-2 text-left text-sm font-semibold max-sm:py-3 hover:bg-raised focus-visible:bg-raised disabled:opacity-50 disabled:hover:bg-transparent [&_svg]:mt-0.5 [&_svg]:size-4 [&_svg]:shrink-0",
                  it.danger ? "text-rose-300" : "text-slate-200",
                )}
              >
                {it.icon}
                <span>
                  {it.label}
                  {it.note && <span className="block text-[11px] font-normal text-slate-500">{it.note}</span>}
                </span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
