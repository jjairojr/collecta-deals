import { useCallback, useEffect, useState } from "react";
import { getConsentSummary, leaveConsent, type ConsentSummary } from "../api";
import { useWrite } from "../useWrite";
import LoadError from "./LoadError";
import WriteError from "./WriteError";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Input } from "./ui/input";

// Só contagem: a lista de telefones não sai do servidor.
export default function AceitesCard() {
  const [data, setData] = useState<ConsentSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const { busy, failed: writeFailed, write } = useWrite();

  const load = useCallback(async () => {
    try {
      setData(await getConsentSummary());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const leave = async () => {
    setNote("");
    if (await write(() => leaveConsent(phone))) {
      setPhone("");
      setNote("Saída registrada.");
      void load();
    }
  };

  const loadError = failed && (
    <LoadError onRetry={load}>Não carregou a contagem de quem aceitou novidades no WhatsApp.</LoadError>
  );
  if (!data) {
    return loadError || null;
  }
  return (
    <Card className="space-y-3 p-4 text-sm text-slate-300">
      {loadError}
      <p>
        <strong className="text-slate-100">Novidades no WhatsApp:</strong> {data.ativos} aceitaram · {data.sairam} fora
        {data.anterioresForaDaLista > 0 &&
          ` · ${data.anterioresForaDaLista} marcaram a caixa antiga e não estão na lista`}
      </p>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void leave();
        }}
      >
        <Input
          className="max-w-[220px]"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Telefone de quem pediu para sair"
          aria-label="Telefone de quem pediu para sair"
        />
        <Button type="submit" variant="outline" size="sm" disabled={busy || phone.trim() === ""}>
          Registrar saída
        </Button>
        {note && <span role="status">{note}</span>}
        <WriteError className="w-full">{writeFailed}</WriteError>
      </form>
    </Card>
  );
}
