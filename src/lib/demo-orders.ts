import { addDays, defaultContent, todayIso, type WasteContent } from "./proposals";
import { readDelivery, type DeliveryPlan } from "./delivery-review";
import type { RevenueSource } from "./contract-receipts";
import type { ContractRecord } from "@/components/contracts/contract-status";

export function demoRevenueSource(): RevenueSource {
  const c = defaultContent("residuos_classe_i") as WasteContent;
  c.equipment = "1 caçamba estacionária de 5 m³";
  c.groups[0].id = "classe-i";
  c.groups[0].items[0].id = "mix-solidos";
  c.groups[0].items[1].id = "frete";
  c.groups[0].items[0].price = 2.4;
  c.groups[0].items[1].price = 1750;
  return {
    id: "local-demonstracao",
    number: 1,
    year: 2026,
    client_id: "local-cliente",
    client_name: "Cliente de demonstração",
    contract_number: "DEMO 001",
    template: "residuos_classe_i",
    content: c,
    base_date: addDays(todayIso(), -20),
    pickup_day: null,
    exchanges: [],
  };
}

export function demoOrders() {
  const base = demoRevenueSource();
  const customers = [
    base.client_name,
    "Cliente de teste · Unidade Leste",
    "Cliente de teste · Pátio Norte",
    "Cliente de teste · Pátio Sul",
    "Entrega de teste · Unidade Central",
    "Entrega de teste · Unidade Oeste",
  ];
  return customers.map((client_name, index) => {
    const number = index + 1;
    const equipment = index === 3 ? "1 caçamba fechada de 15 m³" : "1 caçamba estacionária de 5 m³";
    const source = {
      ...base,
      id: index === 0 ? base.id : "local-entrega-demo-" + number,
      number,
      client_name,
      client_id: index === 0 ? base.client_id : "local-cliente-" + number,
      contract_number: "DEMO " + String(number).padStart(3, "0"),
      content: { ...base.content, equipment },
    };
    const plan: DeliveryPlan | undefined =
      index < 2
        ? undefined
        : {
            equipment,
            date: todayIso(),
            time: ["09:00", "14:30", "10:00", "15:00"][index - 2],
            cep: "00000-000",
            street: "Rua de Demonstração",
            number: String((index - 1) * 100),
            district: "Distrito Industrial",
            complement: ["Portaria norte", "Portaria sul", "Portaria central", "Portaria oeste"][
              index - 2
            ],
            city: "Cubatão",
            uf: "SP",
          };
    return { source, initial: { closed: true, version: 1, plan } };
  });
}

export type DemoOrder = ReturnType<typeof demoOrders>[number];
export function demoContract({ source }: DemoOrder): ContractRecord {
  const start = source.base_date!;
  return {
    proposal_id: source.id,
    number: source.contract_number,
    proposal_number: source.number,
    year: source.year,
    client_name: source.client_name,
    client_cnpj: null,
    subject: "Destinação de resíduos classe I",
    starts_on: start,
    ends_on: addDays(start, 365),
    created_at: start,
    term_months: 12,
    customer_signer: source.client_name,
    customer_signed_on: start,
    residual_signer: "Residual",
    residual_signed_on: start,
    term_clause: null,
    status: "ativo",
  };
}

// Reserva as primeiras posições para os exemplos e pagina o restante no banco.
export async function pageWithTestRows<T>(
  examples: T[],
  page: number,
  size: number,
  read: (from: number, to: number) => Promise<T[]>,
) {
  const from = page * size,
    end = from + size;
  const local = examples.slice(from, end + 1);
  if (end < examples.length) return local;
  return local.concat(await read(Math.max(0, from - examples.length), end - examples.length));
}
export function loadDemoOrder(order: DemoOrder) {
  return readDelivery(order.source.id, order.initial);
}
