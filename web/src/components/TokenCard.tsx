import { useState } from "react";
import { getAdminToken, setAdminToken } from "../api";
import WriteError from "./WriteError";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";

export default function TokenCard({
  onSaved,
  onCancel,
  note,
  failed,
}: {
  onSaved: () => void;
  onCancel?: () => void;
  note?: string;
  failed?: string | null;
}) {
  const [token, setToken] = useState(getAdminToken);
  const submit = () => {
    setAdminToken(token.trim());
    onSaved();
  };
  return (
    <Card className="space-y-3 p-4">
      <div className="font-display text-base font-extrabold text-fg">Token de administrador</div>
      <p className="max-w-2xl text-sm text-slate-400">
        O servidor exige o token ADMIN para abrir o dashboard. Ele fica salvo só neste navegador.
        {note && <span className="block font-semibold text-slate-200">{note}</span>}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Token</span>
          <Input
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && token.trim()) {
                submit();
              }
            }}
            className="w-72"
            autoFocus
          />
        </label>
        <Button variant="primary" onClick={submit} disabled={!token.trim()}>
          Entrar
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Fechar
          </Button>
        )}
      </div>
      <WriteError>{failed ?? null}</WriteError>
    </Card>
  );
}
