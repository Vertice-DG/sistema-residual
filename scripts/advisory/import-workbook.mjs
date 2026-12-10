// Usage: node scripts/advisory/import-workbook.mjs workbook.xlsx extracted.json client-name
// Reads the source only. Imports into the fixed Residual project; never overwrites an existing source.
import { readFileSync, writeFileSync, mkdtempSync, rmSync, chmodSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../.."),
  project = "fjqexkzxvcflhvwsdzhc",
  base = `https://${project}.supabase.co`;
const [xlsx, jsonPath, customer] = process.argv.slice(2);
if (!xlsx || !jsonPath || !customer)
  throw Error("Informe a planilha, o JSON extraído e o nome do cliente.");
const source = readFileSync(xlsx),
  payload = JSON.parse(readFileSync(jsonPath, "utf8"));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
if (
  sha(source) !== payload.sha256 ||
  source.length !== payload.size ||
  payload.schema_version !== 1
)
  throw Error("O arquivo não corresponde à extração.");
const temp = mkdtempSync(join(tmpdir(), "residual-advisory-import-"));
chmodSync(temp, 0o700);
const literal = (s) => `'${String(s).replaceAll("'", "''")}'`;
function cli(args) {
  try {
    return execFileSync("npx", ["--yes", "supabase@3.6.0", ...args], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch {
    throw Error(`Falha no Supabase: ${args[0]} ${args[1]}. Nenhum segredo foi exibido.`);
  }
}
function query(sql) {
  const path = join(temp, "operation.sql");
  writeFileSync(path, sql, { mode: 0o600 });
  try {
    const raw = cli(["db", "query", `--remote=${project}`, "--yes", "--file", path]);
    return JSON.parse(raw.slice(raw.indexOf("{"))).rows;
  } finally {
    rmSync(path, { force: true });
  }
}
try {
  const version = "20261210141000",
    name = "advisory_reports",
    migration = readFileSync(join(root, `supabase/migrations/${version}_${name}.sql`), "utf8");
  const digest = createHash("md5").update(migration).digest("hex");
  const history = query(
    `select md5(array_to_string(statements,E'\\n')) digest from supabase_migrations.schema_migrations where version=${literal(version)};`,
  );
  if (history.length && history[0].digest !== digest)
    throw Error("Migration existente com outro conteúdo. Revise antes de importar.");
  if (!history.length) {
    console.log("Aplicando somente a migration da Assessoria...");
    query(
      migration.replace(
        /commit;\s*$/i,
        () =>
          `insert into supabase_migrations.schema_migrations(version,name,statements) values(${literal(version)},${literal(name)},array[${literal(migration)}]);\ncommit;`,
      ),
    );
  }
  const identity = query(`begin;
 create temporary table advisory_import_target(client_id uuid,report_id uuid) on commit drop;
 do $$ declare client uuid; report uuid; matching integer; existing_hash text; begin
  perform pg_advisory_xact_lock(hashtextextended('advisory-import:'||lower(${literal(customer)}),0));
  select count(*),min(id::text)::uuid into matching,client from public.clients where lower(trim(name))=lower(trim(${literal(customer)})) or lower(trim(legal_name))=lower(trim(${literal(customer)}));
  if matching>1 then raise exception 'Mais de um cadastro encontrado. Importação interrompida.'; end if;
  if client is null then insert into public.clients(name) values(${literal(customer)}) returning id into client; end if;
  select id,source_sha256 into report,existing_hash from public.advisory_reports where client_id=client and year=${Number(payload.year)} for update;
  if existing_hash is not null and existing_hash<>${literal(payload.sha256)} then raise exception 'Já existe outra planilha para este cliente e ano.'; end if;
  if report is null then insert into public.advisory_reports(client_id,year) values(client,${Number(payload.year)}) returning id into report; end if;
  if existing_hash is null and exists(select from public.advisory_entries where report_id=report) then raise exception 'Relatório já possui lançamentos. Não foi sobrescrito.'; end if;
  insert into advisory_import_target values(client,report);
 end $$;
 select * from advisory_import_target; commit;`)[0];
  const path = `${identity.report_id}/${payload.sha256}.xlsx`;
  const rawKeys = JSON.parse(
    cli(["projects", "api-keys", `--remote=${project}`, "--reveal", "--output", "json"]),
  );
  const keys = Array.isArray(rawKeys) ? rawKeys : (rawKeys.keys ?? rawKeys.api_keys);
  const key = keys?.find((k) => k.name === "service_role")?.api_key;
  if (!key) throw Error("Não foi possível acessar a chave de serviço para guardar a planilha.");
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  console.log("Guardando o Excel original em arquivo privado...");
  const url = `${base}/storage/v1/object/advisory-archives/${path}`;
  let downloaded = await fetch(url, { headers });
  if (!downloaded.ok) {
    if (![400, 404].includes(downloaded.status))
      throw Error(`Falha na consulta do arquivo: HTTP ${downloaded.status}`);
    const uploaded = await fetch(url, {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "x-upsert": "false",
      },
      body: source,
    });
    if (!uploaded.ok) throw Error(`Falha ao guardar o arquivo: HTTP ${uploaded.status}`);
    downloaded = await fetch(url, { headers });
  }
  if (!downloaded.ok || sha(Buffer.from(await downloaded.arrayBuffer())) !== payload.sha256)
    throw Error("O arquivo salvo não corresponde ao original. Importação interrompida.");
  console.log("Arquivo original conferido byte a byte. Importando as abas e os lançamentos...");
  query(`begin;
 update public.advisory_reports set source_name=${literal(payload.source_name)},source_sha256=${literal(payload.sha256)},source_size=${payload.size},original_path=${literal(path)},source_snapshot=${literal(JSON.stringify(payload))}::jsonb,catalog=${literal(JSON.stringify(payload.catalog))}::jsonb where id=${literal(identity.report_id)} and (source_sha256 is null or source_sha256=${literal(payload.sha256)});
 insert into public.advisory_entries(report_id,month,position,fields,catalog_key,source_sheet,source_row,imported_fields)
 select ${literal(identity.report_id)}::uuid,e.month,e.source_row,e.fields,e.catalog_key,e.source_sheet,e.source_row,e.fields from jsonb_to_recordset(${literal(JSON.stringify(payload.entries))}::jsonb) e(month integer,source_row integer,fields jsonb,catalog_key text,source_sheet text)
 on conflict(report_id,source_sheet,source_row) do nothing;
 commit;`);
  const response = await fetch(
    `${base}/rest/v1/advisory_reports?id=eq.${identity.report_id}&select=source_snapshot,catalog`,
    { headers },
  );
  const saved = (await response.json())[0];
  if (
    !response.ok ||
    !isDeepStrictEqual(saved?.source_snapshot, payload) ||
    !isDeepStrictEqual(saved?.catalog, payload.catalog)
  )
    throw Error("A conferência das células importadas falhou.");
  const rowsResponse = await fetch(
    `${base}/rest/v1/advisory_entries?report_id=eq.${identity.report_id}&source_sheet=not.is.null&select=source_sheet,source_row,imported_fields`,
    { headers },
  );
  const rows = await rowsResponse.json();
  if (!rowsResponse.ok || rows.length !== payload.entries.length)
    throw Error("Contagem de lançamentos divergente.");
  for (const e of payload.entries) {
    const stored = rows.find(
      (r) => r.source_sheet === e.source_sheet && r.source_row === e.source_row,
    );
    if (!isDeepStrictEqual(stored?.imported_fields, e.fields))
      throw Error(`Divergência no lançamento ${e.source_sheet} ${e.source_row}`);
  }
  console.log(
    JSON.stringify({
      client_id: identity.client_id,
      report_id: identity.report_id,
      sheets: payload.sheets.length,
      cells: payload.nonempty_cells,
      entries: rows.length,
      original_sha256: payload.sha256,
      verified: true,
    }),
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
