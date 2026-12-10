import { execFileSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createECDH, createHash, randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Somente o projeto Residual e as migrations revisadas de notificações. Não executa db push
// nem faz commits de outros arquivos que possam estar abertos no computador.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const project = "fjqexkzxvcflhvwsdzhc";
const migrations = [
  ["20261210120000", "web_push_notifications"],
  ["20261210153000", "finance_push_reminders"],
  ["20261210170000", "proposal_accepted_push"],
  ["20261210180000", "finance_push_copy"],
];
const envFile = join(root, "supabase/.env.push");
const temp = mkdtempSync(join(tmpdir(), "residual-push-activate-"));
chmodSync(temp, 0o700);

function cli(args, sensitive = false) {
  try {
    return execFileSync("npx", ["--yes", "supabase@3.6.0", ...args], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 16 * 1024 * 1024,
    });
  } catch (error) {
    // Consultas que contêm segredos nunca são reproduzidas no terminal.
    if (!sensitive)
      process.stderr.write(
        String(error.stdout || "").slice(0, 4000) + String(error.stderr || "").slice(0, 1000),
      );
    throw Error(
      sensitive
        ? "Falha na configuração privada. Confira o login do Supabase e tente novamente."
        : `Falha no Supabase (${args[0]} ${args[1]}).`,
    );
  }
}
function query(sql, sensitive = false) {
  const file = join(temp, "operation.sql");
  writeFileSync(file, sql, { mode: 0o600 });
  try {
    const output = cli(["db", "query", `--remote=${project}`, "--yes", "--file", file], sensitive);
    return JSON.parse(output.slice(output.indexOf("{"))).rows;
  } finally {
    rmSync(file, { force: true });
  }
}
const literal = (value) => `'${value.replaceAll("'", "''")}'`;

try {
  const remote = execFileSync("git", ["remote", "get-url", "origin"], {
    cwd: root,
    encoding: "utf8",
  }).trim();
  if (!/github\.com[/:](RAGCodeBR|Vertice-DG)\/sistema-residual(?:\.git)?$/i.test(remote))
    throw Error("Esta pasta não é o repositório da Residual.");
  const env = Object.fromEntries(
    readFileSync(envFile, "utf8")
      .split(/\r?\n/)
      .filter((line) => /^[A-Z_]+=/.test(line))
      .map((line) => {
        const at = line.indexOf("=");
        return [
          line.slice(0, at),
          line
            .slice(at + 1)
            .trim()
            .replace(/^(["'])(.*)\1$/, "$2"),
        ];
      }),
  );
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(Buffer.from(env.VAPID_PRIVATE_KEY || "", "base64url"));
  const publicKey = ecdh.getPublicKey().toString("base64url");
  const client = readFileSync(join(root, "src/lib/web-push.ts"), "utf8");
  if (env.VAPID_PUBLIC_KEY !== publicKey || !client.includes(`"${publicKey}"`))
    throw Error("As chaves pública, privada e do aplicativo não correspondem.");
  if (!env.VAPID_SUBJECT || !/^(mailto:|https:\/\/)/.test(env.VAPID_SUBJECT))
    throw Error("Falta um contato VAPID válido.");
  if (!env.PUSH_WEBHOOK_SECRET) env.PUSH_WEBHOOK_SECRET = randomBytes(32).toString("hex");
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(env.PUSH_WEBHOOK_SECRET))
    throw Error("Token interno inválido.");
  const secretNames = [
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
    "PUSH_WEBHOOK_SECRET",
  ];
  writeFileSync(envFile, secretNames.map((key) => `${key}=${env[key]}\n`).join(""), {
    mode: 0o600,
  });
  chmodSync(envFile, 0o600);

  console.log("1/4 · Instalando as chaves privadas no projeto Residual...");
  cli(["secrets", "set", "--env-file", envFile, `--remote=${project}`, "--yes"], true);

  console.log("2/4 · Aplicando somente as migrations de notificações e segurança...");
  for (const [version, name] of migrations) {
    const migration = readFileSync(
      join(root, `supabase/migrations/${version}_${name}.sql`),
      "utf8",
    );
    const digest = createHash("md5").update(migration).digest("hex");
    const history = query(
      `select md5(array_to_string(statements,E'\\n')) digest from supabase_migrations.schema_migrations where version=${literal(version)};`,
    );
    if (history.length) {
      if (history[0].digest !== digest)
        throw Error(
          "A migration já existe com outro conteúdo. É necessária uma revisão antes de continuar.",
        );
      console.log("Migration já aplicada e conferida.");
    } else {
      if (!/^begin;/i.test(migration.trim()) || !/commit;\s*$/i.test(migration))
        throw Error("A migration precisa ser transacional.");
      const record = `insert into supabase_migrations.schema_migrations(version,name,statements) values(${literal(version)},${literal(name)},array[${literal(migration)}]);`;
      query(migration.replace(/commit;\s*$/i, () => `${record}\ncommit;`));
    }
  }

  console.log("3/4 · Vinculando o envio interno ao Vault...");
  query(
    `do $$ declare target uuid; begin
    select id into target from vault.secrets where name='residual_push_webhook_secret';
    if target is null then perform vault.create_secret(${literal(env.PUSH_WEBHOOK_SECRET)},'residual_push_webhook_secret','Token privado do envio de notificações Residual');
    else perform vault.update_secret(target,${literal(env.PUSH_WEBHOOK_SECRET)}); end if;
  end $$;`,
    true,
  );

  console.log("4/4 · Publicando a função protegida de envio...");
  cli(["functions", "deploy", "send-push", "--no-verify-jwt", `--remote=${project}`, "--yes"]);
  const response = await fetch(`https://${project}.supabase.co/functions/v1/send-push`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.PUSH_WEBHOOK_SECRET}` },
    body: "{}",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok)
    throw Error(`Função publicada, mas a verificação retornou HTTP ${response.status}.`);
  console.log(
    "Notificações ativadas. Vencidos e vencimentos de hoje: a cada 20 minutos. Resumo financeiro e documentos: às 8h de São Paulo.",
  );
  console.log(
    "O código do aplicativo deve ser publicado pelo fluxo habitual do GitHub, após revisão e testes.",
  );
} catch (error) {
  console.error(error instanceof Error ? error.message : "Não foi possível concluir a ativação.");
  process.exitCode = 1;
} finally {
  rmSync(temp, { recursive: true, force: true });
}
