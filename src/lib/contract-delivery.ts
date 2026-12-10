import { table } from "./company";
import { commercialRpc } from "./commercial-clients";
import { readDelivery, saveDelivery, type DeliveryPlan } from "./delivery-review";
import type { ContractRecord } from "@/components/contracts/contract-status";

const local = import.meta.env.DEV;
export async function deliveryPlan(id: string): Promise<DeliveryPlan | null> {
  if (local) return (await readDelivery("contract-" + id)).plan ?? null;
  const { data, error } = await table("contract_delivery_dispatches")
    .select("plan")
    .eq("proposal_id", id)
    .maybeSingle();
  if (error) throw error;
  return data?.plan ?? null;
}
export async function dispatchContract(id: string, plan: DeliveryPlan) {
  if (!local) return commercialRpc("dispatch_contract_delivery", { target: id, details: plan });
  const { data, error } = await table("contract_register")
    .select("customer_signer")
    .eq("proposal_id", id)
    .single();
  if (error) throw error;
  if (!data.customer_signer) throw new Error("Aguarde a assinatura do cliente.");
  const previous = await readDelivery("contract-" + id);
  if (previous.plan) {
    if (JSON.stringify(previous.plan) !== JSON.stringify(plan))
      throw new Error("Este contrato já foi encaminhado. Atualize a tela.");
    return;
  }
  await saveDelivery("contract-" + id, previous, { closed: true, plan });
}
export async function pendingContractDeliveries() {
  const rows: ContractRecord[] = [];
  for (let from = 0; ; from += 200) {
    const { data, error } = await table(local ? "contract_register" : "pending_contract_deliveries")
      .select("*")
      .not("customer_signer", "is", null)
      .order("proposal_id")
      .range(from, from + 199);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 200) break;
  }
  if (!local) return rows;
  const pending: ContractRecord[] = [];
  for (const row of rows) {
    const { data, error } = await table("delivery_workspace")
      .select("id")
      .eq("id", row.proposal_id)
      .eq("delivered", true);
    if (error) throw error;
    if (!data.length && !(await deliveryPlan(row.proposal_id))) pending.push(row);
  }
  return pending;
}

// The development preview keeps dispatches on this device; production uses the database.
export async function localDeliveryRows(
  rows: import("@/components/operations/OperationalOrder").EquipmentOrder[],
) {
  const result = [];
  for (const row of rows) {
    if (row.delivered) {
      result.push(row);
      continue;
    }
    const record = await readDelivery("contract-" + row.id);
    if (!record.plan) continue;
    const p = record.plan;
    result.push({
      ...row,
      service_address: [p.street, p.number, p.complement, p.district, p.city, p.uf, p.cep]
        .filter(Boolean)
        .join(", "),
      equipment: p.equipment,
      delivery_day: record.received
        ? new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(
            new Date(record.received.at),
          )
        : p.date,
      delivered: !!record.received,
      localDispatch: true,
    });
  }
  return result;
}
