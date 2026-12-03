import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { draftQueue, registerDraftFlush } from "@/lib/proposal-autosave";
import { isUniqueViolation, proposalsDb, type ProposalFields } from "@/lib/proposals";

type Backup = { fields: ProposalFields; version: string | null; writeId?: string };

export function useProposalDraft(id: string, user: string, by: string | null, enabled: boolean) {
  const qc = useQueryClient();
  const key = `residual:proposal-draft:${user}:${id}`;
  const version = useRef<string | null>(null);
  const inFlight = useRef<string | undefined>(undefined);
  const latest = useRef<ProposalFields | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [message, setMessage] = useState("");
  function backup(fields: ProposalFields) {
    try { sessionStorage.setItem(key, JSON.stringify({ fields, version: version.current, writeId: inFlight.current })); } catch { /* The database remains available. */ }
  }
  const [queue] = useState(() => draftQueue<ProposalFields>(async fields => {
    if (!fields.number || fields.number < 1) throw new Error("Informe o número da proposta para salvar o rascunho.");
    const writeId = crypto.randomUUID();
    inFlight.current = writeId;
    backup(latest.current ?? fields);
    let row;
    try {
      row = await proposalsDb.writeDraft(id, fields, version.current, by, writeId);
    } catch (error) {
      // A connection can fail after Postgres has already committed the write.
      row = await proposalsDb.get(id).catch(() => null);
      if (!row || row.content.draft_write_id !== writeId || row.status !== "rascunho") throw error;
    }
    inFlight.current = undefined;
    version.current = row.updated_at;
    qc.setQueryData(["proposal", id], row);
    void qc.invalidateQueries({ queryKey: ["proposals"] });
    if (latest.current === fields) {
      latest.current = null;
      try { sessionStorage.removeItem(key); } catch { /* Storage unavailable. */ }
      setMessage("Rascunho salvo");
    } else if (latest.current) backup(latest.current);
  }));
  async function flush() {
    clearTimeout(timer.current);
    try { await queue.flush(); }
    catch (error) {
      const detail = isUniqueViolation(error) ? "Confira o número da proposta." : (error as Error)?.message;
      setMessage(`Rascunho pendente. ${detail || "Verifique a conexão e tente salvar novamente."}`);
      throw error;
    }
  }
  function edit(fields: ProposalFields) {
    latest.current = fields;
    backup(fields);
    queue.edit(fields);
    setMessage("Salvando rascunho…");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush().catch(() => {}), 650);
  }
  function restore(updated: string | null, storedWriteId?: string): ProposalFields | null {
    version.current = updated;
    let stored: Backup | null = null;
    try { stored = JSON.parse(sessionStorage.getItem(key) ?? "null"); } catch { /* No backup. */ }
    if (!stored?.fields) return null;
    // A newer database revision may belong to another editor.
    if (stored.version !== updated && !(stored.writeId && stored.writeId === storedWriteId)) {
      setMessage("Há uma versão mais recente no sistema. Confira os dados antes de editar.");
      return null;
    }
    edit(stored.fields);
    return stored.fields;
  }
  useEffect(() => {
    if (!enabled) return;
    const unregister = registerDraftFlush(flush);
    const retry = () => { if (latest.current) void flush().catch(() => {}); };
    const warn = (event: BeforeUnloadEvent) => { if (latest.current) event.preventDefault(); };
    window.addEventListener("online", retry);
    window.addEventListener("beforeunload", warn);
    return () => {
      unregister();
      window.removeEventListener("online", retry);
      window.removeEventListener("beforeunload", warn);
      retry();
    };
  }, [enabled, queue]);
  return { edit, restore, flush, message };
}
