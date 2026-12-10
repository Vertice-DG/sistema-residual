import type { SupplierNote } from "./expense-document";
import { commercialRpc } from "./commercial-clients";
import { table } from "./company";
import type { Receipt } from "./contract-receipts";

export type RevenueFile = {
  id: string;
  receipt_id: string;
  kind: string;
  name: string;
  content: string;
};
// Em desenvolvimento com o Supabase hospedado, as alterações de faturamento ficam no navegador.
// Uma instância Supabase local pode exercitar o mesmo backend usado no build final.
const localSupabase = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/.test(
  import.meta.env.VITE_SUPABASE_URL ?? "",
);
export const browserReceiptPreview = import.meta.env.DEV && !localSupabase;
const local = (scope: string) =>
  scope === "demo-dec10" || browserReceiptPreview;
const database = new Map<string, Promise<IDBDatabase>>();
function open(scope: string) {
  let db = database.get(scope);
  if (!db) {
    db = new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("residual-receitas-v1-" + scope, 2);
      r.onupgradeneeded = (event) => {
        if (event.oldVersion < 1) {
          r.result.createObjectStore("receipts", { keyPath: "id" });
          r.result
            .createObjectStore("files", { keyPath: "id" })
            .createIndex("receipt", "receipt_id");
        }
        if (event.oldVersion < 2) r.result.createObjectStore("notes", { keyPath: "id" });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    database.set(scope, db);
  }
  return db;
}
async function localOp<T>(
  scope: string,
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
) {
  const db = await open(scope);
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const r = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(r.result);
    tx.onabort = () => reject(tx.error || Error("A operação foi interrompida."));
  });
}
export async function readReceipts(scope: string): Promise<Receipt[]> {
  if (local(scope)) return localOp(scope, "receipts", "readonly", (s) => s.getAll());
  const rows: Receipt[] = [];
  for (let start = 0; ; start += 200) {
    const { data, error } = await table("contract_receipts")
      .select("*")
      .order("id")
      .range(start, start + 199);
    if (error) throw error;
    rows.push(...(data as Receipt[]));
    if (data.length < 200) return rows;
  }
}
export type PendingDocument = { file: File; kind: string };
export async function saveReceipt(scope: string, r: Receipt, pending: PendingDocument[] = []) {
  const files = await Promise.all(
    pending.map((doc) => encodeRevenueFile(r.id, doc.kind, doc.file)),
  );
  if (local(scope)) {
    const db = await open(scope);
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction(["receipts", "files"], "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () =>
        reject(tx.error || Error("Não foi possível salvar o faturamento e os documentos."));
      tx.objectStore("receipts").add(r);
      for (const file of files) tx.objectStore("files").add(file);
    });
  }
  await commercialRpc("register_receipt_with_files", { receipt: r, files });
}
export async function settleReceipt(scope: string, r: Receipt, day: string) {
  if (local(scope)) {
    const db = await open(scope);
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction("receipts", "readwrite"),
        store = tx.objectStore("receipts"),
        read = store.get(r.id);
      read.onsuccess = () => {
        if (!read.result || read.result.paid_on) {
          tx.abort();
          return;
        }
        store.put({ ...read.result, paid_on: day });
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(Error("A receita mudou. Atualize a lista."));
    });
  }
  const { error } = await table("contract_receipts")
    .update({ paid_on: day })
    .eq("id", r.id)
    .is("paid_on", null)
    .select("id")
    .single();
  if (error) throw error;
}
export async function filesFor(scope: string, id: string): Promise<Omit<RevenueFile, "content">[]> {
  if (local(scope))
    return localOp(scope, "files", "readonly", (s) => s.index("receipt").getAll(id));
  const { data, error } = await table("contract_receipt_files")
    .select("id,receipt_id,kind,name")
    .eq("receipt_id", id);
  if (error) throw error;
  return data;
}
async function encodeRevenueFile(id: string, kind: string, file: File): Promise<RevenueFile> {
  if (!file.size || file.size > 8 * 1024 * 1024) throw Error("Selecione um arquivo de até 8 MB.");
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
  return {
    id: crypto.randomUUID(),
    receipt_id: id,
    kind,
    name: file.name,
    content: data,
  };
}
export async function attach(scope: string, id: string, documents: PendingDocument[]) {
  const rows = await Promise.all(
    documents.map(({ file, kind }) => encodeRevenueFile(id, kind, file)),
  );
  if (local(scope)) {
    const db = await open(scope);
    return new Promise<void>((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error || Error("Não foi possível anexar os documentos."));
      for (const row of rows) tx.objectStore("files").add(row);
    });
  }
  const { error } = await table("contract_receipt_files").insert(rows);
  if (error) throw error;
}
export async function downloadRevenueFile(scope: string, id: string) {
  let row: RevenueFile;
  if (local(scope)) row = await localOp(scope, "files", "readonly", (s) => s.get(id));
  else {
    const { data, error } = await table("contract_receipt_files").select("*").eq("id", id).single();
    if (error) throw error;
    row = data;
  }
  const blob = new Blob([Uint8Array.from(atob(row.content), (c) => c.charCodeAt(0))], {
    type: "application/octet-stream",
  });
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = row.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function saveSupplierNote(scope: string, n: SupplierNote) {
  if (local(scope)) return void (await localOp(scope, "notes", "readwrite", (s) => s.add(n)));
  const { error } = await table("received_supplier_notes").insert(n);
  if (error) throw error;
}
export type NoteInfo = Omit<SupplierNote, "content">;
export async function supplierNotes(scope: string): Promise<NoteInfo[]> {
  if (local(scope)) return localOp(scope, "notes", "readonly", (s) => s.getAll());
  const { data, error } = await table("received_supplier_notes")
    .select("id,kind,name,created_at,description,counterparty,value,due_on")
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}
export async function supplierFile(scope: string, id: string) {
  let note: SupplierNote;
  if (local(scope)) note = await localOp(scope, "notes", "readonly", (s) => s.get(id));
  else {
    const { data, error } = await table("received_supplier_notes")
      .select("*")
      .eq("id", id)
      .single();
    if (error) throw error;
    note = data;
  }
  return new File([Uint8Array.from(atob(note.content), (c) => c.charCodeAt(0))], note.name, {
    type: /\.pdf$/i.test(note.name) ? "application/pdf" : "application/octet-stream",
  });
}
