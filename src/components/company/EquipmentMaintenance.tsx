import { useId, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  Clock3,
  FileText,
  Gauge,
  History,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { table } from "@/lib/company";
import {
  MAINTENANCE_STATUS,
  maintenanceDate,
  maintenanceDueText,
  maintenanceFileExtension,
  maintenanceNumber,
  maintenanceSuggestions,
  maintenanceSummary,
  optionalMaintenanceNumber,
  plansForAsset,
  sortMaintenancePlans,
  todayInBrazil,
  type EquipmentUsage,
  type MaintenanceAsset,
  type MaintenanceFile,
  type MaintenancePlan,
  type MaintenanceRecord,
  type MaintenanceSuggestion,
} from "@/lib/equipment-maintenance";
import {
  maintenanceRpc,
  openMaintenanceFile,
  uploadMaintenanceFile,
  useInvalidateMaintenance,
  useMaintenanceFiles,
  useMaintenanceHistory,
  useMaintenancePlans,
  useMaintenanceUsage,
} from "@/hooks/use-equipment-maintenance";

const errorMessage = (error: unknown) =>
  (error as { message?: string })?.message || "Não foi possível salvar. Tente novamente.";
export function MaintenanceButton({
  asset,
  plans,
  error,
  loading,
  onClick,
}: {
  asset: MaintenanceAsset;
  plans: MaintenancePlan[];
  error?: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  const summary = maintenanceSummary(plansForAsset(plans, asset));
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Manutenção preventiva de ${asset.name}`}
      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm transition hover:bg-muted/60"
    >
      <Wrench className="h-4 w-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">Preventivo</span>
        <span
          className={`inline-block rounded px-1 text-xs ${error ? "text-destructive" : summary.tone}`}
        >
          {error ? "Não foi possível consultar" : loading ? "Carregando…" : summary.label}
        </span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

export function EquipmentMaintenance({
  asset,
  onClose,
}: {
  asset: MaintenanceAsset;
  onClose: () => void;
}) {
  const plansQuery = useMaintenancePlans();
  const usageQuery = useMaintenanceUsage(asset);
  const plans = useMemo(
    () => sortMaintenancePlans(plansForAsset(plansQuery.data ?? [], asset)),
    [plansQuery.data, asset],
  );
  const [tab, setTab] = useState<"plans" | "history">("plans");
  const [limit, setLimit] = useState(30);
  const history = useMaintenanceHistory(
    plans.map((p) => p.id),
    limit,
  );
  const files = useMaintenanceFiles((history.data ?? []).map((r) => r.id));
  const [editing, setEditing] = useState<{
    plan?: MaintenancePlan;
    suggestion?: MaintenanceSuggestion;
  } | null>(null);
  const [recording, setRecording] = useState<MaintenancePlan | null>(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const invalidate = useInvalidateMaintenance();
  const suggestions = maintenanceSuggestions(asset).filter(
    (s) => !plans.some((p) => p.name === s.name),
  );
  const toggle = async (plan: MaintenancePlan) => {
    setBusy(plan.id);
    try {
      const { data, error } = await table("equipment_maintenance_plans")
        .update({ active: !plan.active })
        .eq("id", plan.id)
        .eq("updated_at", plan.updated_at)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw Error("O plano mudou. Atualize a tela e tente novamente.");
      await invalidate();
      toast.success(
        plan.active ? "Plano pausado. O histórico continua salvo." : "Plano reativado.",
      );
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-4xl max-md:px-4">
        <DialogHeader className="pr-7 text-left">
          <div className="mb-1 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-primary">
            <Wrench className="h-4 w-4" />
            Manutenção preventiva
          </div>
          <DialogTitle className="text-xl">{asset.name}</DialogTitle>
          <DialogDescription>Próximos cuidados e histórico deste equipamento.</DialogDescription>
        </DialogHeader>
        {!asset.active && (
          <Notice>
            Este equipamento está inativo. Os avisos ficam pausados e o histórico continua
            disponível.
          </Notice>
        )}
        {asset.type === "equipment" && (
          <div className="rounded-xl border bg-primary/5 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid grid-cols-2 gap-x-5 gap-y-3">
                <UsageMetric
                  label="Quilometragem"
                  value={usageQuery.data?.odometer_km}
                  unit="km"
                  date={usageQuery.data?.km_updated_at}
                  icon={<Gauge className="h-4 w-4" />}
                />
                <UsageMetric
                  label="Horas de funcionamento"
                  value={usageQuery.data?.operating_hours}
                  unit="h"
                  date={usageQuery.data?.hours_updated_at}
                  icon={<Clock3 className="h-4 w-4" />}
                />
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={usageQuery.isLoading || usageQuery.isError}
                onClick={() => setReading(true)}
              >
                <Gauge className="h-4 w-4" />
                Atualizar leitura
              </Button>
            </div>
            {usageQuery.isError && (
              <p className="mt-2 text-sm text-destructive">
                Não foi possível carregar as leituras.{" "}
                <button onClick={() => void usageQuery.refetch()} className="underline">
                  Tentar novamente
                </button>
              </p>
            )}
          </div>
        )}
        <div
          className="flex items-center gap-1 border-b"
          role="tablist"
          aria-label="Manutenção do equipamento"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "plans"}
            onClick={() => setTab("plans")}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm ${tab === "plans" ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground"}`}
          >
            <CalendarClock className="h-4 w-4" />
            Preventivo
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "history"}
            onClick={() => setTab("history")}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-sm ${tab === "history" ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground"}`}
          >
            <History className="h-4 w-4" />
            Histórico
          </button>
        </div>
        {plansQuery.isLoading ? (
          <Loading />
        ) : plansQuery.isError ? (
          <Notice>
            Não foi possível consultar o preventivo.{" "}
            <button onClick={() => void plansQuery.refetch()} className="underline">
              Tentar novamente
            </button>
          </Notice>
        ) : tab === "plans" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                Vale o primeiro limite atingido: data, km ou horas.
              </p>
              <Button size="sm" onClick={() => setEditing({})}>
                <Plus className="h-4 w-4" />
                Adicionar manutenção
              </Button>
            </div>
            {!plans.length && (
              <div className="rounded-xl border border-dashed px-5 py-6 text-center">
                <Wrench className="mx-auto mb-2 h-7 w-7 text-primary" />
                <p className="font-medium">Monte o preventivo deste equipamento</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Escolha uma sugestão abaixo ou adicione um cuidado específico.
                </p>
              </div>
            )}
            <div className="space-y-3">
              {plans.map((plan) => (
                <article
                  key={plan.id}
                  className="overflow-hidden rounded-xl border bg-card"
                  data-maintenance-plan={plan.id}
                >
                  <div className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="min-w-0 font-semibold [overflow-wrap:anywhere]">
                        {plan.name}
                      </h3>
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${MAINTENANCE_STATUS[plan.status].tone}`}
                      >
                        {MAINTENANCE_STATUS[plan.status].label}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
                      {maintenanceDueText(plan).map((line) => (
                        <span key={line}>{line}</span>
                      ))}
                    </div>
                    {plan.needs_setup && (
                      <p className="text-xs text-muted-foreground">
                        Configure os intervalos e a última manutenção para calcular todos os
                        limites.
                      </p>
                    )}
                    {plan.needs_reading && (
                      <p className="text-xs text-amber-700 dark:text-amber-200">
                        Atualize a leitura de uso. Ela está ausente, abaixo da última manutenção ou
                        há mais de 30 dias sem atualização.
                      </p>
                    )}
                    {plan.instructions && (
                      <p className="whitespace-pre-wrap text-sm text-muted-foreground [overflow-wrap:anywhere]">
                        {plan.instructions}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Última manutenção: {maintenanceDate(plan.last_done_on)}
                      {plan.last_done_km !== null
                        ? ` · ${maintenanceNumber(plan.last_done_km)} km`
                        : ""}
                      {plan.last_done_hours !== null
                        ? ` · ${maintenanceNumber(plan.last_done_hours)} h`
                        : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-t bg-muted/20 px-3 py-2">
                    <Button variant="ghost" size="sm" onClick={() => setEditing({ plan })}>
                      <Pencil className="h-3.5 w-3.5" />
                      Configurar
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy === plan.id}
                      onClick={() => void toggle(plan)}
                    >
                      {plan.active ? "Pausar" : "Reativar"}
                    </Button>
                    {plan.active && (
                      <Button size="sm" className="ml-auto" onClick={() => setRecording(plan)}>
                        <CheckCircle2 className="h-4 w-4" />
                        Registrar manutenção
                      </Button>
                    )}
                  </div>
                </article>
              ))}
            </div>
            {suggestions.length > 0 && (
              <div className="rounded-xl border bg-muted/20 p-4">
                <p className="font-medium">
                  Sugestões para {asset.type === "dumpster" ? "esta caçamba" : "este equipamento"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Selecione apenas os cuidados aplicáveis. Os intervalos devem seguir o manual do
                  equipamento.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {suggestions.map((s) => (
                    <Button
                      key={s.name}
                      size="sm"
                      variant="outline"
                      className="h-auto min-h-9 max-w-full whitespace-normal text-left"
                      onClick={() => setEditing({ suggestion: s })}
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      {s.name}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              Avisos de manutenções próximas e pendentes no sino e nos celulares com notificações
              ativadas, verificados diariamente às 8h.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {history.isLoading ? (
              <Loading />
            ) : history.isError ? (
              <Notice>
                Não foi possível consultar o histórico.{" "}
                <button className="underline" onClick={() => void history.refetch()}>
                  Tentar novamente
                </button>
              </Notice>
            ) : !history.data?.length ? (
              <div className="py-8 text-center text-sm text-muted-foreground">
                Nenhuma manutenção registrada. Os serviços realizados e seus anexos aparecerão aqui.
              </div>
            ) : (
              <>
                {files.isError && (
                  <Notice>
                    Os anexos não puderam ser carregados.{" "}
                    <button className="underline" onClick={() => void files.refetch()}>
                      Tentar novamente
                    </button>
                  </Notice>
                )}
                {history.data.map((record) => (
                  <HistoryRecord
                    key={record.id}
                    record={record}
                    files={(files.data ?? []).filter((f) => f.record_id === record.id)}
                    onSaved={invalidate}
                  />
                ))}
                {history.data.length === limit && (
                  <Button variant="outline" onClick={() => setLimit((n) => n + 30)}>
                    Carregar mais registros
                  </Button>
                )}
              </>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            <ArrowLeft className="h-4 w-4" />
            Voltar ao cadastro
          </Button>
        </DialogFooter>
        {editing && (
          <PlanDialog
            asset={asset}
            plan={editing.plan}
            suggestion={editing.suggestion}
            onClose={() => setEditing(null)}
            onSaved={invalidate}
          />
        )}
        {recording && (
          <ServiceDialog
            plan={recording}
            onClose={() => setRecording(null)}
            onSaved={async () => {
              await invalidate();
              setTab("history");
            }}
          />
        )}
        {reading && (
          <ReadingDialog
            asset={asset}
            current={usageQuery.data ?? null}
            onClose={() => setReading(false)}
            onSaved={invalidate}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function UsageMetric({
  label,
  value,
  unit,
  date,
  icon,
}: {
  label: string;
  value?: number | null;
  unit: string;
  date?: string | null;
  icon: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-lg font-semibold tabular-nums max-md:text-base">
        {value == null ? "Não informada" : `${maintenanceNumber(value)} ${unit}`}
      </p>
      <p className="text-xs text-muted-foreground">
        {date ? `Atualizada em ${maintenanceDate(date)}` : "Informe a leitura atual"}
      </p>
    </div>
  );
}
function Notice({ children }: { children: ReactNode }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}
function Loading() {
  return (
    <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" />
      Carregando…
    </div>
  );
}
function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children(id)}
    </div>
  );
}
const valueOf = (n: number | null | undefined) => (n == null ? "" : String(n));
function SaveFooter({
  saving,
  onClose,
  label,
}: {
  saving: boolean;
  onClose: () => void;
  label: string;
}) {
  return (
    <DialogFooter className="gap-2">
      <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
        Cancelar
      </Button>
      <Button type="submit" disabled={saving}>
        {saving && <Loader2 className="h-4 w-4 animate-spin" />}
        {label}
      </Button>
    </DialogFooter>
  );
}

function PlanDialog({
  asset,
  plan,
  suggestion,
  onClose,
  onSaved,
}: {
  asset: MaintenanceAsset;
  plan?: MaintenancePlan;
  suggestion?: MaintenanceSuggestion;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [form, setForm] = useState({
    name: plan?.name ?? suggestion?.name ?? "",
    instructions: plan?.instructions ?? suggestion?.instructions ?? "",
    days: valueOf(plan?.interval_days),
    km: valueOf(plan?.interval_km),
    hours: valueOf(plan?.interval_hours),
    lastDate: plan?.last_done_on ?? "",
    lastKm: valueOf(plan?.last_done_km),
    lastHours: valueOf(plan?.last_done_hours),
    noticeDays: String(plan?.notify_days ?? 7),
    noticeKm: String(plan?.notify_km ?? 500),
    noticeHours: String(plan?.notify_hours ?? 25),
  });
  const [saving, setSaving] = useState(false);
  const numberInput = (
    key: keyof typeof form,
    label: string,
    disabled = false,
    integer = false,
  ) => (
    <Field label={label}>
      {(id) => (
        <Input
          id={id}
          type="number"
          min="0"
          step={integer ? "1" : "0.1"}
          disabled={disabled}
          inputMode="decimal"
          value={form[key]}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          placeholder="Não usar"
        />
      )}
    </Field>
  );
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      if (!form.name.trim()) throw Error("Informe o nome da manutenção.");
      const interval_days = optionalMaintenanceNumber(form.days, "intervalo em dias", true),
        interval_km = optionalMaintenanceNumber(form.km, "intervalo em km"),
        interval_hours = optionalMaintenanceNumber(form.hours, "intervalo em horas");
      if ([interval_days, interval_km, interval_hours].some((n) => n === 0))
        throw Error(
          "Os intervalos precisam ser maiores que zero. Deixe em branco os que não serão usados.",
        );
      const payload = {
        name: form.name.trim(),
        instructions: form.instructions.trim(),
        interval_days,
        interval_km,
        interval_hours,
        notify_days: optionalMaintenanceNumber(form.noticeDays, "antecedência em dias", true) ?? 0,
        notify_km: optionalMaintenanceNumber(form.noticeKm, "antecedência em km") ?? 0,
        notify_hours: optionalMaintenanceNumber(form.noticeHours, "antecedência em horas") ?? 0,
        ...(!plan?.has_history
          ? {
              last_done_on: form.lastDate || null,
              last_done_km: optionalMaintenanceNumber(form.lastKm, "última quilometragem"),
              last_done_hours: optionalMaintenanceNumber(form.lastHours, "últimas horas"),
            }
          : {}),
      };
      const result = plan
        ? await table("equipment_maintenance_plans")
            .update(payload)
            .eq("id", plan.id)
            .eq("updated_at", plan.updated_at)
            .select("id")
        : await table("equipment_maintenance_plans")
            .insert({
              ...payload,
              equipment_id: asset.type === "equipment" ? asset.id : null,
              dumpster_id: asset.type === "dumpster" ? asset.id : null,
            })
            .select("id");
      if (result.error) throw result.error;
      if (!result.data?.length)
        throw Error("O plano foi atualizado por outra pessoa. Reabra para conferir.");
      await onSaved();
      toast.success("Preventivo salvo.");
      onClose();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className="sm:max-w-2xl max-md:px-4">
        <DialogHeader className="text-left">
          <DialogTitle>{plan ? "Configurar manutenção" : "Adicionar manutenção"}</DialogTitle>
          <DialogDescription>
            Defina os prazos do manual para {asset.name}. Deixe em branco os controles que não se
            aplicam.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-5">
          <Field label="Nome da manutenção *">
            {(id) => (
              <Input
                id={id}
                required
                maxLength={180}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            )}
          </Field>
          <Field label="Orientações e especificações">
            {(id) => (
              <Textarea
                id={id}
                rows={3}
                maxLength={6000}
                value={form.instructions}
                onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                placeholder="Ex.: especificação e quantidade de óleo, filtro, cuidados do equipamento"
              />
            )}
          </Field>
          <fieldset className="space-y-3 rounded-xl border p-4">
            <legend className="px-1 text-sm font-semibold">Repetir a manutenção</legend>
            <div className={`grid gap-3 ${asset.type === "equipment" ? "sm:grid-cols-3" : ""}`}>
              {numberInput("days", "A cada quantos dias", false, true)}
              {asset.type === "equipment" && (
                <>
                  {numberInput("km", "A cada quantos km")}
                  {numberInput("hours", "A cada quantas horas")}
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              O primeiro limite atingido define o vencimento.
            </p>
          </fieldset>
          <fieldset className="space-y-3 rounded-xl border p-4">
            <legend className="px-1 text-sm font-semibold">Última manutenção conhecida</legend>
            <div className={`grid gap-3 ${asset.type === "equipment" ? "sm:grid-cols-3" : ""}`}>
              <Field label="Data da última manutenção">
                {(id) => (
                  <Input
                    id={id}
                    type="date"
                    max={todayInBrazil()}
                    disabled={plan?.has_history}
                    value={form.lastDate}
                    onChange={(e) => setForm({ ...form, lastDate: e.target.value })}
                  />
                )}
              </Field>
              {asset.type === "equipment" && (
                <>
                  {numberInput("lastKm", "Km na última manutenção", plan?.has_history)}
                  {numberInput("lastHours", "Horas na última manutenção", plan?.has_history)}
                </>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {plan?.has_history
                ? "Atualizada a cada serviço registrado no histórico."
                : "Se não souber, deixe em branco. O plano ficará a configurar até ter uma referência."}
            </p>
          </fieldset>
          <details>
            <summary className="cursor-pointer text-sm font-medium">
              Antecedência dos avisos
            </summary>
            <div
              className={`mt-3 grid gap-3 ${asset.type === "equipment" ? "sm:grid-cols-3" : ""}`}
            >
              {numberInput("noticeDays", "Avisar quantos dias antes", false, true)}
              {asset.type === "equipment" && (
                <>
                  {numberInput("noticeKm", "Avisar quantos km antes")}
                  {numberInput("noticeHours", "Avisar quantas horas antes")}
                </>
              )}
            </div>
          </details>
          <SaveFooter saving={saving} onClose={onClose} label="Salvar preventivo" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReadingDialog({
  asset,
  current,
  onClose,
  onSaved,
}: {
  asset: MaintenanceAsset;
  current: EquipmentUsage | null;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [km, setKm] = useState(""),
    [hours, setHours] = useState(""),
    [saving, setSaving] = useState(false);
  return (
    <Dialog open onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent>
        <DialogHeader className="text-left">
          <DialogTitle>Atualizar leitura</DialogTitle>
          <DialogDescription>
            {asset.name}. Preencha somente a leitura conferida agora.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (saving) return;
            setSaving(true);
            try {
              await maintenanceRpc("record_equipment_usage", {
                target: asset.id,
                km: optionalMaintenanceNumber(km, "quilometragem"),
                hours: optionalMaintenanceNumber(hours, "horas"),
              });
              await onSaved();
              toast.success("Leitura atualizada.");
              onClose();
            } catch (error) {
              toast.error(errorMessage(error));
            } finally {
              setSaving(false);
            }
          }}
        >
          <Field label="Quilometragem atual (km)">
            {(id) => (
              <Input
                id={id}
                type="number"
                min={current?.odometer_km ?? 0}
                step="0.1"
                inputMode="decimal"
                value={km}
                onChange={(e) => setKm(e.target.value)}
                placeholder={
                  current?.odometer_km != null
                    ? `Última: ${maintenanceNumber(current.odometer_km)} km`
                    : "Opcional"
                }
              />
            )}
          </Field>
          <Field label="Horas de funcionamento atuais">
            {(id) => (
              <Input
                id={id}
                type="number"
                min={current?.operating_hours ?? 0}
                step="0.1"
                inputMode="decimal"
                value={hours}
                onChange={(e) => setHours(e.target.value)}
                placeholder={
                  current?.operating_hours != null
                    ? `Última: ${maintenanceNumber(current.operating_hours)} h`
                    : "Opcional"
                }
              />
            )}
          </Field>
          <SaveFooter saving={saving} onClose={onClose} label="Salvar leitura" />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ServiceDialog({
  plan,
  onClose,
  onSaved,
}: {
  plan: MaintenancePlan;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [operation] = useState(() => crypto.randomUUID());
  const [form, setForm] = useState({
    date: todayInBrazil(),
    km: "",
    hours: "",
    provider: "",
    cost: "",
    notes: "",
  });
  const [files, setFiles] = useState<File[]>([]),
    [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      files.forEach(maintenanceFileExtension);
      if (!saved) {
        await maintenanceRpc("complete_equipment_maintenance", {
          target: plan.id,
          operation,
          expected_updated_at: plan.updated_at,
          performed: form.date,
          km: optionalMaintenanceNumber(form.km, "quilometragem"),
          hours: optionalMaintenanceNumber(form.hours, "horas"),
          workshop: form.provider,
          amount: optionalMaintenanceNumber(form.cost, "valor"),
          details: form.notes,
        });
        setSaved(true);
      }
      const failed: File[] = [];
      for (const file of files) {
        try {
          await uploadMaintenanceFile(plan.id, operation, file);
        } catch {
          failed.push(file);
        }
      }
      setFiles(failed);
      await onSaved();
      if (failed.length) {
        toast.error("Manutenção salva. Alguns anexos falharam; tente enviar novamente.");
        return;
      }
      toast.success("Manutenção registrada e próxima previsão atualizada.");
      onClose();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(v) => !v && !saving && onClose()}>
      <DialogContent className="sm:max-w-2xl max-md:px-4">
        <DialogHeader className="text-left">
          <DialogTitle>Registrar manutenção</DialogTitle>
          <DialogDescription>{plan.name}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={save}>
          {saved && (
            <Notice>
              O serviço já está salvo. Reenvie os anexos pendentes ou feche e anexe pelo histórico.
            </Notice>
          )}
          <fieldset disabled={saved || saving} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Data do serviço *">
                {(id) => (
                  <Input
                    id={id}
                    type="date"
                    required
                    max={todayInBrazil()}
                    min={plan.last_done_on ?? undefined}
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                  />
                )}
              </Field>
              {plan.equipment_id && (
                <>
                  <Field label={`Km no serviço${plan.interval_km ? " *" : ""}`}>
                    {(id) => (
                      <Input
                        id={id}
                        type="number"
                        min={plan.last_done_km ?? 0}
                        step="0.1"
                        inputMode="decimal"
                        required={!!plan.interval_km}
                        value={form.km}
                        onChange={(e) => setForm({ ...form, km: e.target.value })}
                      />
                    )}
                  </Field>
                  <Field label={`Horas no serviço${plan.interval_hours ? " *" : ""}`}>
                    {(id) => (
                      <Input
                        id={id}
                        type="number"
                        min={plan.last_done_hours ?? 0}
                        step="0.1"
                        inputMode="decimal"
                        required={!!plan.interval_hours}
                        value={form.hours}
                        onChange={(e) => setForm({ ...form, hours: e.target.value })}
                      />
                    )}
                  </Field>
                </>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Oficina ou responsável">
                {(id) => (
                  <Input
                    id={id}
                    maxLength={300}
                    value={form.provider}
                    onChange={(e) => setForm({ ...form, provider: e.target.value })}
                  />
                )}
              </Field>
              <Field label="Custo do serviço (R$)">
                {(id) => (
                  <Input
                    id={id}
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    value={form.cost}
                    onChange={(e) => setForm({ ...form, cost: e.target.value })}
                    placeholder="Opcional"
                  />
                )}
              </Field>
            </div>
            <Field label="Serviço realizado, peças e observações">
              {(id) => (
                <Textarea
                  id={id}
                  rows={3}
                  maxLength={6000}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  placeholder="Ex.: óleo utilizado, quantidade, filtro trocado e observações da oficina"
                />
              )}
            </Field>
          </fieldset>
          <AttachmentPicker files={files} setFiles={setFiles} disabled={saving} />
          <SaveFooter
            saving={saving}
            onClose={onClose}
            label={saved ? "Reenviar anexos" : "Salvar manutenção"}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AttachmentPicker({
  files,
  setFiles,
  disabled,
}: {
  files: File[];
  setFiles: (files: File[]) => void;
  disabled: boolean;
}) {
  const add = (incoming: FileList | null) => {
    if (!incoming) return;
    try {
      const next = [...files, ...Array.from(incoming)];
      if (next.length > 10) throw Error("Selecione até 10 anexos por envio.");
      next.forEach(maintenanceFileExtension);
      setFiles(next);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };
  return (
    <div className="rounded-xl border border-dashed p-3">
      <p className="text-sm font-medium">Notas fiscais, fotos e ordens de serviço</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <label
          className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border bg-background px-3 text-sm ${disabled ? "pointer-events-none opacity-50" : ""}`}
        >
          <Paperclip className="h-4 w-4" />
          Anexar arquivos
          <input
            aria-label="Anexar arquivos da manutenção"
            type="file"
            className="sr-only"
            disabled={disabled}
            multiple
            accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <label
          className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-lg border bg-background px-3 text-sm ${disabled ? "pointer-events-none opacity-50" : ""}`}
        >
          Tirar foto
          <input
            aria-label="Tirar foto da manutenção"
            type="file"
            className="sr-only"
            disabled={disabled}
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              add(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Até 15 MB por arquivo. É possível anexar mais documentos depois pelo histórico.
      </p>
      {files.length > 0 && (
        <ul className="mt-2 space-y-1">
          {files.map((f, i) => (
            <li key={`${i}-${f.name}`} className="flex items-center gap-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{f.name}</span>
              <button
                type="button"
                disabled={disabled}
                className="px-2 py-1 text-destructive"
                onClick={() => setFiles(files.filter((_, n) => n !== i))}
              >
                Remover
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
function HistoryRecord({
  record,
  files,
  onSaved,
}: {
  record: MaintenanceRecord;
  files: MaintenanceFile[];
  onSaved: () => Promise<unknown>;
}) {
  const [attaching, setAttaching] = useState(false),
    [pending, setPending] = useState<File[]>([]),
    [saving, setSaving] = useState(false);
  return (
    <article className="rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{record.service_name}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {maintenanceDate(record.performed_on)}
            {record.odometer_km !== null ? ` · ${maintenanceNumber(record.odometer_km)} km` : ""}
            {record.operating_hours !== null
              ? ` · ${maintenanceNumber(record.operating_hours)} h`
              : ""}
          </p>
        </div>
        {record.cost !== null && (
          <span className="text-sm font-semibold">
            {new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
              record.cost,
            )}
          </span>
        )}
      </div>
      {record.provider && <p className="mt-2 text-sm">{record.provider}</p>}
      {record.notes && (
        <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {record.notes}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {files.map((file) => (
          <Button
            key={file.id}
            variant="outline"
            size="sm"
            className="max-w-full"
            onClick={() =>
              void openMaintenanceFile(file).catch((error) => toast.error(errorMessage(error)))
            }
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span className="truncate">{file.file_name}</span>
          </Button>
        ))}
        <Button variant="ghost" size="sm" onClick={() => setAttaching(true)}>
          <Paperclip className="h-4 w-4" />
          Anexar documentos
        </Button>
      </div>
      {attaching && (
        <Dialog open onOpenChange={(v) => !v && !saving && setAttaching(false)}>
          <DialogContent>
            <DialogHeader className="text-left">
              <DialogTitle>Anexar ao histórico</DialogTitle>
              <DialogDescription>
                {record.service_name} · {maintenanceDate(record.performed_on)}
              </DialogDescription>
            </DialogHeader>
            <AttachmentPicker files={pending} setFiles={setPending} disabled={saving} />
            <DialogFooter>
              <Button variant="outline" disabled={saving} onClick={() => setAttaching(false)}>
                Voltar
              </Button>
              <Button
                disabled={saving || !pending.length}
                onClick={async () => {
                  setSaving(true);
                  const failed: File[] = [];
                  for (const file of pending) {
                    try {
                      await uploadMaintenanceFile(record.plan_id, record.id, file);
                    } catch {
                      failed.push(file);
                    }
                  }
                  setPending(failed);
                  await onSaved();
                  setSaving(false);
                  if (failed.length) toast.error("Alguns anexos falharam. Tente enviar novamente.");
                  else {
                    toast.success("Anexos salvos.");
                    setAttaching(false);
                  }
                }}
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}Salvar anexos
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </article>
  );
}
