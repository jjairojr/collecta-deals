import type { Ref } from "react";

/** Quadro rosa sobre um pedido que já existe. Quem chama diz o título, o texto e os botões. */
export default function RecentOrderNotice({
  ref,
  title,
  text,
  children,
  role = "status",
  className = "sticker rounded-[14px] p-4 [--sh:5px]",
}: {
  ref?: Ref<HTMLElement>;
  title: string;
  text: string;
  /** Os botões. */
  children: React.ReactNode;
  role?: "status" | "alert";
  className?: string;
}) {
  return (
    <section ref={ref} role={role} className={`bg-brand-soft text-outline ${className}`}>
      <h2 className="text-[15px] font-bold leading-snug">{title}</h2>
      <p className="mt-1 text-[13px] leading-snug">{text}</p>
      {children}
    </section>
  );
}
