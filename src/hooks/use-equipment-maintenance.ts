import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { table } from "@/lib/company";
import {
  MAINTENANCE_BUCKET,
  maintenanceFileExtension,
  type EquipmentUsage,
  type MaintenanceAsset,
  type MaintenanceFile,
  type MaintenancePlan,
  type MaintenanceRecord,
} from "@/lib/equipment-maintenance";

export const maintenanceRpc = async <T>(
  name: string,
  args: Record<string, unknown>,
): Promise<T> => {
  const { data, error } = await (supabase.rpc as any)(name, args);
  if (error) throw error;
  return data as T;
};
export function useMaintenancePlans(enabled = true) {
  return useQuery({
    queryKey: ["equipment-maintenance", "plans"],
    enabled,
    retry: false,
    refetchInterval: 60_000,
    queryFn: async () => {
      const rows: MaintenancePlan[] = [];
      for (let page = 0; ; page++) {
        const { data, error } = await table("equipment_maintenance_status")
          .select("*")
          .order("id")
          .range(page * 1000, page * 1000 + 999);
        if (error) throw error;
        rows.push(...data);
        if (data.length < 1000) return rows;
      }
    },
  });
}
export function useMaintenanceUsage(asset: MaintenanceAsset) {
  return useQuery({
    queryKey: ["equipment-maintenance", "usage", asset.id],
    enabled: asset.type === "equipment",
    retry: false,
    queryFn: async () => {
      const { data, error } = await table("equipment_usage")
        .select("*")
        .eq("equipment_id", asset.id)
        .maybeSingle();
      if (error) throw error;
      return data as EquipmentUsage | null;
    },
  });
}
export function useMaintenanceHistory(planIds: string[], limit: number) {
  return useQuery({
    queryKey: ["equipment-maintenance", "records", planIds, limit],
    enabled: planIds.length > 0,
    retry: false,
    queryFn: async () => {
      const { data, error } = await table("equipment_maintenance_records")
        .select(
          "id,plan_id,service_name,performed_on,odometer_km,operating_hours,provider,cost,notes,created_at",
        )
        .in("plan_id", planIds)
        .order("performed_on", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return data as MaintenanceRecord[];
    },
  });
}
export function useMaintenanceFiles(recordIds: string[]) {
  return useQuery({
    queryKey: ["equipment-maintenance", "files", recordIds],
    enabled: recordIds.length > 0,
    retry: false,
    queryFn: async () => {
      const { data, error } = await table("equipment_maintenance_files")
        .select("id,record_id,file_name,storage_path")
        .in("record_id", recordIds)
        .order("created_at");
      if (error) throw error;
      return data as MaintenanceFile[];
    },
  });
}
export function useInvalidateMaintenance() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["equipment-maintenance"] });
}
export async function uploadMaintenanceFile(planId: string, recordId: string, file: File) {
  const ext = maintenanceFileExtension(file);
  const path = `${planId}/${recordId}/${crypto.randomUUID()}.${ext}`;
  const uploaded = await supabase.storage
    .from(MAINTENANCE_BUCKET)
    .upload(path, file, { contentType: file.type || `image/${ext}`, upsert: false });
  if (uploaded.error) throw uploaded.error;
  const { error } = await table("equipment_maintenance_files").insert({
    record_id: recordId,
    file_name: file.name,
    storage_path: path,
  });
  if (error) {
    await supabase.storage.from(MAINTENANCE_BUCKET).remove([path]);
    throw error;
  }
}
export async function openMaintenanceFile(file: MaintenanceFile) {
  const { data, error } = await supabase.storage
    .from(MAINTENANCE_BUCKET)
    .createSignedUrl(file.storage_path, 300, { download: file.file_name });
  if (error) throw error;
  const anchor = document.createElement("a");
  anchor.href = data.signedUrl;
  anchor.target = "_blank";
  anchor.rel = "noopener noreferrer";
  anchor.click();
}
