import type { ReactNode, TdHTMLAttributes } from "react";
import { cn } from "../../lib/utils";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./table";

// Tabela que vira uma pilha de cartões abaixo de 768 px. A marcação é a mesma nos dois
// tamanhos: girar o celular não desmonta a linha, e o que estava digitado continua lá.
export interface CardColumn {
  label: string;
  className?: string;
}

const surface = {
  table:
    "md:overflow-x-auto md:rounded-[12px] md:border-[3px] md:border-outline md:bg-panel md:shadow-[4px_4px_0_var(--color-outline)]",
  card: "max-md:rounded-[12px] max-md:border-[3px] max-md:border-outline max-md:bg-panel max-md:shadow-[4px_4px_0_var(--color-outline)]",
};

// className leva a largura mínima da tabela, com md:.
export function CardTable({ columns, className, children }: { columns: CardColumn[]; className?: string; children: ReactNode }) {
  return (
    <div className={surface.table}>
      <Table className={cn("max-md:flex max-md:flex-col max-md:gap-3", className)}>
        <TableHeader className="max-md:hidden">
          <TableRow className="hover:bg-transparent">
            {columns.map((c, i) => (
              <TableHead key={i} className={c.className}>
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {children}
      </Table>
    </div>
  );
}

// CardItem junta a linha do item, o aviso e o que abre dela: no celular, tudo no mesmo cartão.
export function CardItem({ children }: { children: ReactNode }) {
  return (
    <TableBody className={cn("max-md:block md:border-b-2 md:border-outline/15 md:last:border-0", surface.card)}>
      {children}
    </TableBody>
  );
}

export function CardRow({ className, onClick, children }: { className?: string; onClick?: () => void; children: ReactNode }) {
  return (
    <TableRow
      className={cn("max-md:relative max-md:grid max-md:grid-cols-2 max-md:gap-x-3 max-md:gap-y-3 max-md:p-3", className)}
      onClick={onClick}
    >
      {children}
    </TableRow>
  );
}

// label é o nome da coluna, que no cartão aparece em cima do valor. wide ocupa o cartão inteiro.
export function CardCell({
  label,
  wide,
  className,
  ...props
}: TdHTMLAttributes<HTMLTableCellElement> & { label?: string; wide?: boolean }) {
  return (
    <TableCell
      data-label={label}
      className={cn(
        "max-md:min-w-0 max-md:p-0",
        wide && "max-md:col-span-2",
        label &&
          "max-md:before:mb-0.5 max-md:before:block max-md:before:text-[10px] max-md:before:font-medium max-md:before:uppercase max-md:before:tracking-wide max-md:before:text-slate-500 max-md:before:content-[attr(data-label)]",
        className,
      )}
      {...props}
    />
  );
}

// CardActions são os botões da linha: no cartão, lado a lado na largura toda, com 44 px.
export function CardActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-end gap-1 max-md:gap-2 max-md:[&>button]:h-11 max-md:[&>button]:flex-1">
      {children}
    </div>
  );
}

// CardDetail é o que abre embaixo da linha. Na tabela, que rola de lado em tela média, ele
// fica preso na parte que aparece, para o erro e o aviso caberem na tela.
export function CardDetail({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return (
    <TableRow className="bg-raised/30 hover:bg-raised/30 max-md:block">
      <TableCell colSpan={colSpan} className="p-4 max-md:block max-md:p-3">
        <div className="md:sticky md:left-4 md:w-[min(100%,calc(100vw-5rem))]">{children}</div>
      </TableCell>
    </TableRow>
  );
}
