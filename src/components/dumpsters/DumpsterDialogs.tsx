/**
 * Janelas de cadastro: caçamba (unidade, com foto) e tipo de equipamento.
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Check, ChevronLeft, ChevronRight, Loader2, Plus, Trash2, Warehouse, Wrench } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { table } from "@/lib/company";
import { compressImage } from "@/lib/scan-files";
import { safeStorageName } from "@/lib/storage-names";
import {
  CAPACITY_UNITS,
  CATEGORIES,
  DUMPSTER_BUCKET,
  DUMPSTER_STATUS,
  defaultProposalText,
  type Dumpster,
  type DumpsterStatus,
  type EquipmentType,
} from "@/lib/dumpsters";
import { todayIso } from "@/lib/proposals";
import { useIsMobile } from "@/hooks/use-mobile";
import { useDataSource } from "@/hooks/use-data-source";
import { matchesCustomerMode } from "@/lib/test-customers";
import { FileSourcePicker, PickedFiles } from "@/components/FileSourcePicker";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

const NO_TYPE = "__none__";
const NEW_TYPE = "__new__";
const STEPS = ["Caçamba", "Onde está", "Foto e conferência"] as const;
const STATUS_ICON: Record<DumpsterStatus, typeof Warehouse> = { patio: Warehouse, cliente: Building2, manutencao: Wrench, baixada: Trash2 };
const errorText = (error: unknown, fallback: string) => {
  const e = error as { code?: string; message?: string } | null;
  if (e?.code === "23505") return "Já existe uma caçamba com esse número.";
  return e?.message || fallback;
};

const footerClass =
  "gap-2 max-md:sticky max-md:bottom-0 max-md:-mx-4 max-md:flex-row max-md:border-t max-md:bg-background/95 max-md:px-4 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-md:pt-3 max-md:backdrop-blur";

export function DumpsterDialog({ open, onOpenChange, editing, types, photoUrl }: { open: boolean; onOpenChange: (v: boolean) => void; editing: Dumpster | null; types: EquipmentType[]; photoUrl?: string | null }) {
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const [typeId, setTypeId] = useState(NO_TYPE);
  const [step, setStep] = useState(0);
  // Celular: passo a passo com botões grandes. Computador: tudo numa tela, compacto.
  const wizard = useIsMobile();
  const show = (n: number) => !wizard || step === n;
  // Novo tipo cadastrado na hora, sem sair da caçamba.
  const [newCapacity, setNewCapacity] = useState("");
  const [newUnit, setNewUnit] = useState<string>("m³");
  const [savingType, setSavingType] = useState(false);
  const newCap = newCapacity.trim() ? Number(newCapacity.replace(",", ".")) : null;
  const newTypeName = `Caçamba${newCap ? ` ${newCapacity.trim()} ${newUnit}` : ""}`;
  const addType = async () => {
    if (!newCap || Number.isNaN(newCap) || newCap <= 0) return toast.error("Informe a capacidade da caçamba.");
    const existing = types.find((t) => t.name.toLocaleLowerCase("pt-BR") === newTypeName.toLocaleLowerCase("pt-BR"));
    if (existing) {
      setTypeId(existing.id);
      return toast.success(`${existing.name} já estava cadastrado e foi escolhido.`);
    }
    setSavingType(true);
    try {
      const { data, error } = await table("equipment_types")
        .insert({ name: newTypeName, category: "Caçamba", capacity: newCap, capacity_unit: newUnit, proposal_text: defaultProposalText({ category: "Caçamba", capacity: newCap, capacity_unit: newUnit }), active: true })
        .select("id")
        .single();
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["equipment-types"] });
      setTypeId(data.id);
      setNewCapacity("");
      toast.success(`Tipo ${newTypeName} cadastrado.`);
    } catch (error) {
      toast.error(errorText(error, "Não foi possível cadastrar o tipo."));
    } finally {
      setSavingType(false);
    }
  };
  const [cover, setCover] = useState<Dumpster["cover"]>("aberta");
  const [status, setStatus] = useState<DumpsterStatus>("patio");
  const [clientId, setClientId] = useState("");
  const mode = useDataSource()?.mode ?? "real";
  // Clientes do cadastro; os de teste só aparecem no modo de teste.
  const clientsQuery = useQuery({
    queryKey: ["dumpster-clients"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as unknown as (fn: string) => Promise<{ data: unknown; error: { message: string } | null }>)("dumpster_clients");
      if (error) throw new Error(error.message);
      return (data ?? []) as { id: string; name: string; legal_name: string | null }[];
    },
  });
  const clients = (clientsQuery.data ?? []).filter((c) => matchesCustomerMode(c.legal_name || c.name, mode));
  const client = clients.find((c) => c.id === clientId);
  const [location, setLocation] = useState("");
  const [since, setSince] = useState(todayIso());
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCode(editing?.code ?? "");
    setTypeId(editing?.type_id ?? types.find((t) => t.active)?.id ?? NO_TYPE);
    setCover(editing?.cover ?? "aberta");
    setStatus(editing?.status ?? "patio");
    setClientId(editing?.client_id ?? "");
    setLocation(editing?.location_note ?? "");
    setSince(editing?.status_since ?? todayIso());
    setNotes(editing?.notes ?? "");
    setFiles([]);
    setStep(0);
    // Só ao abrir: cadastrar um tipo novo recarrega a lista e não pode apagar o que já foi preenchido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  // Mudou a situação: por padrão, conta a partir de hoje.
  const changeStatus = (next: DumpsterStatus) => {
    setStatus(next);
    setSince(editing && editing.status === next ? editing.status_since : todayIso());
  };

  const save = async () => {
    if (!code.trim()) return toast.error("Informe o número da caçamba.");
    if (typeId === NEW_TYPE) return toast.error("Salve o novo tipo ou escolha um da lista.");
    if (status === "cliente" && !client) return toast.error("Escolha em qual cliente a caçamba está.");
    setSaving(true);
    let uploaded: string | null = null;
    try {
      let photoPath = editing?.photo_path ?? null;
      if (files[0]) {
        const file = await compressImage(files[0]);
        const path = `${safeStorageName(code.trim())}/${Date.now()}-${safeStorageName(file.name)}`;
        const { error } = await supabase.storage.from(DUMPSTER_BUCKET).upload(path, file, { contentType: file.type || "image/jpeg" });
        if (error) throw error;
        uploaded = path;
        photoPath = path;
      }
      const payload = {
        code: code.trim(),
        type_id: typeId === NO_TYPE ? null : typeId,
        cover,
        status,
        client_id: status === "cliente" && client ? client.id : null,
        client_name: status === "cliente" && client ? client.name : null,
        location_note: location.trim() || null,
        status_since: since || todayIso(),
        photo_path: photoPath,
        notes: notes.trim() || null,
      };
      const { error } = editing ? await table("dumpsters").update(payload).eq("id", editing.id) : await table("dumpsters").insert(payload);
      if (error) throw error;
      if (editing?.photo_path && uploaded && editing.photo_path !== uploaded) await supabase.storage.from(DUMPSTER_BUCKET).remove([editing.photo_path]);
      await qc.invalidateQueries({ queryKey: ["dumpsters"] });
      toast.success(editing ? "Caçamba atualizada." : `Caçamba ${code.trim()} cadastrada.`);
      onOpenChange(false);
    } catch (error) {
      if (uploaded) await supabase.storage.from(DUMPSTER_BUCKET).remove([uploaded]);
      toast.error(errorText(error, "Não foi possível salvar a caçamba."));
    } finally {
      setSaving(false);
    }
  };

  const typeOptions = types.filter((t) => t.active || t.id === editing?.type_id);
  const chosenType = types.find((t) => t.id === typeId);
  // Passo a passo: cada etapa só avança com o que ela pede preenchido.
  const stepError = (n: number) => {
    if (n === 0 && !code.trim()) return "Informe o número pintado na caçamba.";
    if (n === 0 && typeId === NEW_TYPE) return "Salve o novo tipo ou escolha um da lista.";
    if (n === 1 && status === "cliente" && !client) return "Escolha em qual cliente a caçamba está.";
    return null;
  };
  const next = () => {
    const problem = stepError(step);
    if (problem) return toast.error(problem);
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  };
  const goTo = (n: number) => {
    for (let i = 0; i < n; i++) {
      const problem = stepError(i);
      if (problem) {
        setStep(i);
        return toast.error(problem);
      }
    }
    setStep(n);
  };
  const choice = (selected: boolean) =>
    `flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm transition active:scale-[0.98] md:min-h-9 md:rounded-lg md:py-1.5 ${selected ? "border-primary bg-primary/10 font-semibold text-primary ring-1 ring-primary" : "bg-background text-foreground hover:bg-muted/50"}`;

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-xl max-md:gap-3 max-md:px-4 max-md:pb-0">
        <DialogHeader className="max-md:text-left">
          <DialogTitle>{editing ? `Caçamba ${editing.code}` : "Nova caçamba"}</DialogTitle>
          <DialogDescription>
            {wizard ? `Passo ${step + 1} de ${STEPS.length} · ${STEPS[step]}` : "Número pintado na caçamba, tipo e onde ela está agora."}
          </DialogDescription>
        </DialogHeader>

        {wizard && (
        <ol className="grid grid-cols-3 gap-1.5" aria-label="Etapas">
          {STEPS.map((label, i) => (
            <li key={label}>
              <button type="button" onClick={() => goTo(i)} aria-current={i === step ? "step" : undefined} className="w-full space-y-1 text-left">
                <span className={`block h-1.5 rounded-full transition-colors ${i <= step ? "bg-primary" : "bg-muted"}`} />
                <span className={`block text-xs ${i === step ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{label}</span>
              </button>
            </li>
          ))}
        </ol>
        )}

        {show(0) && (
          <div className="space-y-5 md:space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="dumpster-code">Número pintado na caçamba *</Label>
              <Input
                id="dumpster-code"
                autoFocus={!editing}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    next();
                  }
                }}
                placeholder="Ex.: 012"
                className="h-14 text-center text-2xl font-semibold tabular-nums md:h-9 md:w-40 md:text-left md:text-sm md:font-normal"
              />
            </div>

            <div className="space-y-2">
              <Label>Tipo</Label>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {typeOptions.map((t) => (
                  <button key={t.id} type="button" className={choice(typeId === t.id)} onClick={() => setTypeId(t.id)}>
                    {t.name}
                  </button>
                ))}
                <button type="button" className={choice(typeId === NO_TYPE)} onClick={() => setTypeId(NO_TYPE)}>
                  Sem tipo
                </button>
                <button type="button" className={`${choice(typeId === NEW_TYPE)} border-dashed`} onClick={() => setTypeId(NEW_TYPE)}>
                  <Plus className="size-4" /> Novo tipo
                </button>
              </div>
              {typeId === NEW_TYPE && (
                <div className="space-y-2 rounded-xl border border-primary/40 bg-primary/5 p-3">
                  <p className="text-sm font-medium">Novo tipo: {newTypeName}</p>
                  <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] gap-2">
                    <Input
                      autoFocus
                      inputMode="decimal"
                      aria-label="Capacidade"
                      placeholder="Capacidade, ex.: 5"
                      className="h-12 md:h-9"
                      value={newCapacity}
                      onChange={(e) => setNewCapacity(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          void addType();
                        }
                      }}
                    />
                    <Select value={newUnit} onValueChange={setNewUnit}>
                      <SelectTrigger aria-label="Unidade" className="h-12 md:h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>{CAPACITY_UNITS.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <Button type="button" className="h-11 w-full md:h-9 md:w-auto" disabled={savingType} onClick={() => void addType()}>
                    {savingType ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
                    Salvar tipo
                  </Button>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label>Modelo</Label>
              <div className="grid grid-cols-2 gap-2 md:w-64" role="radiogroup" aria-label="Modelo">
                {(["aberta", "fechada"] as const).map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={cover === c} onClick={() => setCover(c)} className={`${choice(cover === c)} capitalize`}>
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {show(1) && (
          <div className="space-y-5 md:space-y-4">
            <div className="space-y-2">
              <Label>Onde ela está agora?</Label>
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
                {(Object.keys(DUMPSTER_STATUS) as DumpsterStatus[]).map((s) => {
                  const Icon = STATUS_ICON[s];
                  return (
                    <button key={s} type="button" onClick={() => changeStatus(s)} aria-pressed={status === s}
                      className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border px-2 py-2 text-sm transition active:scale-[0.98] md:min-h-9 md:flex-row md:gap-1.5 md:rounded-lg md:py-1.5 ${status === s ? `${DUMPSTER_STATUS[s].className} border-transparent font-semibold ring-2 ring-current/30` : "bg-background text-muted-foreground hover:bg-muted/50"}`}>
                      <Icon className="size-5 md:size-4" />
                      {DUMPSTER_STATUS[s].label}
                    </button>
                  );
                })}
              </div>
            </div>

            {status === "cliente" && (
              <div className="space-y-1.5">
                <Label htmlFor="dumpster-client">Em qual cliente? *</Label>
                <select
                  id="dumpster-client"
                  className="flex h-12 w-full rounded-md md:h-9 border border-input bg-transparent px-3 text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30 md:text-sm"
                  value={clientId}
                  disabled={clientsQuery.isPending}
                  onChange={(e) => setClientId(e.target.value)}
                >
                  <option value="">{clientsQuery.isPending ? "Carregando clientes…" : "Toque para escolher o cliente"}</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {clientsQuery.isError ? (
                  <p className="text-xs text-destructive">{clientsQuery.error.message}</p>
                ) : (
                  <p className="text-xs text-muted-foreground">Não está na lista? Cadastre primeiro em Clientes.</p>
                )}
              </div>
            )}

            <div className="grid gap-5 md:grid-cols-2 md:gap-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="dumpster-since">{status === "cliente" ? "No cliente desde" : "Nesta situação desde"}</Label>
              <Input id="dumpster-since" type="date" value={since} max={todayIso()} onChange={(e) => setSince(e.target.value)} className="block h-12 w-full min-w-0 md:h-9" />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="dumpster-location">Local (opcional)</Label>
              <Input id="dumpster-location" className="h-12 md:h-9" value={location} onChange={(e) => setLocation(e.target.value)} placeholder={status === "cliente" ? "Ex.: pátio 2, ao lado da balança" : "Ex.: fundo do pátio"} />
            </div>
            </div>
          </div>
        )}

        {show(2) && (
          <div className="space-y-5 md:space-y-4">
            <div className="space-y-2">
              <Label>Foto (opcional)</Label>
              {photoUrl && !files.length && <img src={photoUrl} alt={`Caçamba ${editing?.code}`} className="h-40 w-full rounded-xl border object-cover md:h-32" />}
              <FileSourcePicker photosOnly multiple={false} disabled={saving} onFiles={(f) => setFiles(f.slice(0, 1))} computerHint={editing?.photo_path ? "Escolha uma foto para substituir a atual" : "Foto da caçamba"} />
              <PickedFiles files={files} disabled={saving} onRemove={() => setFiles([])} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="dumpster-notes">Observações (opcional)</Label>
              <Textarea id="dumpster-notes" rows={wizard ? 3 : 2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Avarias, reformas, identificação…" />
            </div>
            {wizard && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 rounded-xl bg-muted/50 p-4 text-sm">
              <dt className="text-muted-foreground">Caçamba</dt>
              <dd className="font-semibold tabular-nums">{code.trim() || "—"}</dd>
              <dt className="text-muted-foreground">Tipo</dt>
              <dd>{chosenType?.name ?? "Sem tipo"} · <span className="capitalize">{cover}</span></dd>
              <dt className="text-muted-foreground">Situação</dt>
              <dd>
                {DUMPSTER_STATUS[status].label}
                {status === "cliente" && client ? ` · ${client.name}` : ""}
              </dd>
            </dl>
            )}
          </div>
        )}

        <DialogFooter className={footerClass}>
          {wizard && step > 0 ? (
            <Button variant="outline" disabled={saving} onClick={() => setStep((s) => s - 1)} className="max-md:h-12 max-md:flex-1 max-md:rounded-full">
              <ChevronLeft className="size-4" /> Voltar
            </Button>
          ) : (
            <Button variant="outline" className="max-md:hidden" disabled={saving} onClick={() => onOpenChange(false)}>Cancelar</Button>
          )}
          {wizard && step < STEPS.length - 1 ? (
            <Button onClick={next} className="max-md:h-12 max-md:flex-[2] max-md:rounded-full">
              Continuar <ChevronRight className="size-4" />
            </Button>
          ) : (
            <Button disabled={saving} onClick={() => void save()} className="max-md:h-12 max-md:flex-[2] max-md:rounded-full">
              {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Check className="size-4" />}
              {editing ? "Salvar" : "Cadastrar caçamba"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TypeDialog({ open, onOpenChange, editing }: { open: boolean; onOpenChange: (v: boolean) => void; editing: EquipmentType | null }) {
  const qc = useQueryClient();
  const [category, setCategory] = useState<string>("Caçamba");
  const [capacity, setCapacity] = useState("");
  const [unit, setUnit] = useState<string>("m³");
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [proposalText, setProposalText] = useState("");
  const [textTouched, setTextTouched] = useState(false);
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCategory(editing?.category ?? "Caçamba");
    setCapacity(editing?.capacity != null ? String(editing.capacity).replace(".", ",") : "");
    setUnit(editing?.capacity_unit ?? "m³");
    setName(editing?.name ?? "");
    setProposalText(editing?.proposal_text ?? "");
    setNameTouched(!!editing);
    setTextTouched(!!editing);
    setActive(editing?.active ?? true);
  }, [open, editing]);

  const cap = capacity.trim() ? Number(capacity.replace(",", ".")) : null;
  // Nome e frase da proposta se preenchem sozinhos até a pessoa editar.
  useEffect(() => {
    if (!open) return;
    if (!nameTouched) setName(`${category}${cap ? ` ${capacity.trim()} ${unit}` : ""}`);
    if (!textTouched) setProposalText(defaultProposalText({ category, capacity: cap, capacity_unit: unit }));
  }, [open, category, capacity, unit, cap, nameTouched, textTouched]);

  const save = async () => {
    if (!name.trim()) return toast.error("Informe o nome do tipo.");
    if (capacity.trim() && (!cap || Number.isNaN(cap))) return toast.error("Capacidade inválida.");
    setSaving(true);
    try {
      const payload = { name: name.trim(), category, capacity: cap, capacity_unit: unit, proposal_text: proposalText.trim() || null, active };
      const { error } = editing ? await table("equipment_types").update(payload).eq("id", editing.id) : await table("equipment_types").insert(payload);
      if (error) throw error;
      await qc.invalidateQueries({ queryKey: ["equipment-types"] });
      toast.success(editing ? "Tipo atualizado." : "Tipo cadastrado.");
      onOpenChange(false);
    } catch (error) {
      toast.error(errorText(error, "Não foi possível salvar o tipo."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !saving && onOpenChange(v)}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg max-md:gap-3 max-md:px-4 max-md:pb-0">
        <DialogHeader className="max-md:text-left">
          <DialogTitle>{editing ? "Editar tipo" : "Novo tipo de equipamento"}</DialogTitle>
          <DialogDescription>Os tipos aparecem nas propostas e no cadastro das caçambas.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_7rem_5.5rem]">
            <div className="min-w-0 space-y-1.5">
              <Label>Categoria</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Capacidade</Label>
              <Input inputMode="decimal" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder="Ex.: 5" className="tabular-nums" />
            </div>
            <div className="space-y-1.5">
              <Label>Unidade</Label>
              <Select value={unit} onValueChange={setUnit}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{CAPACITY_UNITS.map((u) => <SelectItem key={u} value={u}>{u}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Nome *</Label>
            <Input value={name} onChange={(e) => { setName(e.target.value); setNameTouched(true); }} />
          </div>
          <div className="space-y-1.5">
            <Label>Como aparece na proposta</Label>
            <Input value={proposalText} onChange={(e) => { setProposalText(e.target.value); setTextTouched(true); }} />
            <p className="text-xs text-muted-foreground">Vai na seção “Equipamento” do PDF.</p>
          </div>
          {editing && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
              Tipo em uso (desmarque para esconder das propostas novas)
            </label>
          )}
        </div>
        <DialogFooter className={footerClass}>
          <Button variant="outline" className="max-md:hidden" disabled={saving} onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button disabled={saving} onClick={() => void save()} className="max-md:h-11 max-md:flex-1 max-md:rounded-full">
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{editing ? "Salvar" : "Cadastrar tipo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
