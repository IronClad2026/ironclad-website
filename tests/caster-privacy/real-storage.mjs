import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { runCasterMediaCleanup } from "../../scripts/caster-privacy/media-cleanup.mjs";
import { buildAtomicMigrationSql as p03Sql } from "../../scripts/p03-db/package.mjs";
import { buildAtomicMigrationSql as consolidatedSql, catalogQuery as reviewedProductionFunctions,
  expectedFunctions } from "../../scripts/consolidated-db/package.mjs";
import { buildPostDeploymentSql } from "../../scripts/consolidated-db/post-deployment.mjs";
import { buildArchivedGoverningFixtureSql } from "../../scripts/legal-successor/archived-governing-rehearsal.mjs";

const repository = fileURLToPath(new URL("../../", import.meta.url));
const source = (path) => readFileSync(join(repository, path), "utf8").replaceAll("\r\n", "\n");
const literal = (value) => "'" + value.replaceAll("'", "''") + "'";
const localOrigin = "http://127.0.0.1:54321";
const bucket = "caster-application-media";
const operator = "user_CasterPrivacyOperator";
const localId = (n) => "ca570005-0000-4000-8000-" + String(n).padStart(12, "0");
const assets = [
  { kind: "orphan", application: localId(22), id: localId(34), color: "#102030" },
  { kind: "referenced", application: localId(22), id: localId(32), color: "#405060" },
  { kind: "held", application: localId(23), id: localId(36), color: "#708090" },
].map((asset) => ({ ...asset, path: asset.application + "/" + asset.id + ".webp" }));
const [orphan, referenced, held] = assets;
const sha = (content) => createHash("sha256").update(content).digest("hex");
const fileChecksums = `
const { createHash } = require('node:crypto');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const root = process.env.FILE_STORAGE_BACKEND_PATH;
if (!root || !root.startsWith('/')) process.exit(1);
const wanted = new Set(process.argv.slice(1));
const present = new Set();
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) walk(path);
    if (entry.isFile()) {
      const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
      if (wanted.has(hash)) present.add(hash);
    }
  }
}
walk(root);
console.log(JSON.stringify([...present].sort()));`;
const receipt = { exactCandidate: process.env.CASTER_STORAGE_EXPECTED_SHA, syntheticOnly: true, checks: [] };
let phase = "verify isolated GitHub Linux context";
let workdir;
let network;
let bridge;
let database;
let psqlPassword;
let env;
let cli;
let stackAttempted = false;
let networkCreated = false;
let forwardingBlocked = false;
let transientStorageFailure = false;
let deleteRequests = 0;

const safeCommandFailures = [
  ["registry-rate-limit", /toomanyrequests|pull rate limit|429 Too Many Requests/i],
  ["registry-or-image-pull", /failed to pull|error pulling|manifest unknown|pull access denied|failed to resolve reference/i],
  ["loopback-port-in-use", /port is already allocated|address already in use|port [0-9]+ is already/i],
  ["local-connection-unavailable", /connection refused|ECONNREFUSED|No route to host/i],
  ["service-health-check", /not ready|unhealthy|health.check.*(?:timeout|timed out)|(?:timeout|timed out).*health.check/i],
  ["docker-or-firewall-permission", /permission denied|operation not permitted|password is required/i],
  ["docker-firewall-chain-unavailable", /no chain\/target\/match|chain .* does not exist/i],
  ["local-config-invalid", /failed to (?:read|parse|load) config|invalid config|unknown flag|invalid.*network/i],
];
const syntheticFixturePhases = ["lifecycle-helpers", "legal-registry", "legacy-history", "retention-history"];
const storageFixturePhases = ["privacy-operator", "applications", "memberships-and-profile", "media-rows", "published-reference", "retirement-and-hold"];
const knownSqlPermissionObjects = new Set([
  "session_replication_role", "realtime", "messages", "realtime.messages", "storage", "storage.objects",
  "public", "legal_documents", "registration_acceptances", "account_legal_acceptances", "ironclad_private",
  "authenticator", "extensions", "supabase_migrations", "schema_migrations", "supabase_migrations.schema_migrations",
]);
const knownStorageColumns = new Set([
  "application_id", "avatar", "bio", "clerk_user_id", "content_type", "created_at", "display_name", "draft", "experience",
  "gallery", "games", "granted_at", "granted_by", "id", "in_game_name", "invitation_id", "kind", "languages", "links",
  "object_path", "owner_clerk_user_id", "publication_id", "published_at", "size", "slug", "state", "status", "subject_digest",
  "unreferenced_since", "updated_at", "verification_reference", "version", "videos",
]);
const knownStorageRelations = new Set([
  "caster_application_media", "caster_applications", "caster_memberships", "caster_privacy_holds",
  "caster_privacy_media_retirements", "caster_profile_revisions", "caster_profiles", "patch2_staff_authorizations", "players",
]);

function safeSqlDiagnostic(diagnostic) {
  const state = diagnostic.match(/^ERROR:\s+([A-Z0-9]{5}):/m)?.[1];
  const permission = diagnostic.match(/^ERROR:\s+42501:\s+(?:permission denied for|must be owner of)\s+(function|schema|relation|table|parameter|role)\s+"?([a-z][a-z0-9_.]{0,79})"?[ \r\n(]/m);
  const required = diagnostic.match(/^ERROR:\s+23502:\s+null value in column "([a-z][a-z0-9_]{0,62})" of relation "([a-z][a-z0-9_]{0,62})"/m);
  const fixturePhase = diagnostic.match(/^LOCAL_FIXTURE_PHASE=([a-z-]+)$/gm)?.at(-1)?.split("=")[1];
  return {
    sqlState: state,
    permissionKind: permission?.[1],
    sqlObject: knownSqlPermissionObjects.has(permission?.[2]) ? permission[2] : undefined,
    missingColumn: knownStorageColumns.has(required?.[1]) ? required[1] : undefined,
    relation: knownStorageRelations.has(required?.[2]) ? required[2] : undefined,
    fixturePhase: [...syntheticFixturePhases, ...storageFixturePhases].includes(fixturePhase) ? fixturePhase : undefined,
  };
}

function command(executable, args, options = {}) {
  const child = spawnSync(executable, args, {
    cwd: options.cwd ?? repository,
    env: { ...env, ...options.env },
    input: options.input,
    encoding: "utf8",
    timeout: options.timeout ?? 30000,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (child.status !== 0) {
    const diagnostic = (child.stderr ?? "") + "\n" + (child.stdout ?? "");
    const sqlDiagnostic = options.sql ? safeSqlDiagnostic(diagnostic) : {};
    const reason = sqlDiagnostic.sqlState ? "postgresql-statement-failed" :
      child.error?.code === "ETIMEDOUT" ? "command-timeout" :
      child.error?.code === "ENOENT" ? "local-executable-unavailable" :
        safeCommandFailures.find(([, pattern]) => pattern.test(diagnostic))?.[0] ?? "uncategorized-command-failure";
    const failure = new Error("Local verification command failed");
    failure.diagnostic = { reason, exitCode: child.status, ...sqlDiagnostic };
    throw failure;
  }
  return options.preserveWhitespace ? child.stdout : child.stdout.trim();
}

function sql(body) {
  return command("docker", ["exec", "-i", "-e", "PGPASSWORD", database, "psql", "-X", "--no-password",
    "-h", "127.0.0.1", "-p", "5432", "-U", "postgres", "-d", "postgres", "-qAt", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"],
  { input: body, env: { PGPASSWORD: psqlPassword }, timeout: 90000, sql: true });
}

function seedPriorSyntheticHistory() {
  // Only the pre-existing synthetic fixture uses session_replication_role.
  // Use the local provider administrator over its in-container Unix socket.
  // Normal application DDL, PostgREST, Storage and cleanup retain their roles.
  const requireLocalAdministrator = [
    "do $local_fixture$ begin",
    "  if current_database() <> 'postgres' or inet_client_addr() is not null",
    "    or current_user <> 'supabase_admin'",
    "    or not (select rolsuper from pg_roles where rolname = current_user)",
    "    or current_setting('session_replication_role') <> 'origin' then",
    "    raise exception 'Local synthetic seed requires the isolated provider Unix socket' using errcode='55000';",
    "  end if;",
    "end; $local_fixture$;",
  ].join("\n");
  const roleBoundary = "select rolsuper, has_parameter_privilege(rolname, 'session_replication_role', 'SET') from pg_roles where rolname='postgres'";
  const before = sql(roleBoundary);
  const fixtures = syntheticFixturePhases.map((path) =>
    "\\echo LOCAL_FIXTURE_PHASE=" + path + "\n" + source("tests/consolidated-db/" + path + ".sql"));
  command("docker", ["exec", "-i", "-e", "PGPASSWORD", database, "psql", "-X", "--no-password",
    "-h", "/var/run/postgresql", "-p", "5432", "-U", "supabase_admin", "-d", "postgres", "-qAt",
    "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"], {
    input: [requireLocalAdministrator, ...fixtures].join("\n"), env: { PGPASSWORD: psqlPassword }, timeout: 90000, sql: true,
  });
  assert.equal(sql(roleBoundary), before);
  assert.equal(sql("show session_replication_role"), "origin");
}

function firewall(action) {
  assert.match(bridge, /^br-cst[0-9a-f]{8}$/);
  assert.ok(["-I", "-C", "-D"].includes(action));
  // Docker needs a default-gateway bridge to publish loopback ports. Reject
  // forwarded egress on our one disposable interface even though it has a gateway.
  return command("sudo", ["-n", "iptables", "-w", action, "DOCKER-USER",
    "-i", bridge, "!", "-o", bridge, "-j", "REJECT"]);
}

function printCheck(check) {
  receipt.checks.push(check);
  console.log(check);
}

function verifiedLocalJwt(jwt, role, signingKey) {
  assert.match(jwt ?? "", /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){2}$/);
  const [header, claim, signature] = jwt.split(".");
  assert.equal(JSON.parse(Buffer.from(header, "base64url")).alg, "HS256");
  assert.equal(JSON.parse(Buffer.from(claim, "base64url")).role, role);
  assert.equal(signature, createHmac("sha256", signingKey).update(header + "." + claim).digest("base64url"));
}

function seedSource() {
  const player = literal(localId(1));
  const activeApp = literal(referenced.application);
  const heldApp = literal(held.application);
  const publishedRevision = literal(localId(43));
  const mediaRows = assets.map(({ id, application, path }) =>
    "(" + [literal(id), literal(application), "'avatar'", literal(path), "'image/webp'", "1024", "'ready'"].join(",") + ")");
  return [
    "begin;",
    "set local request.jwt.claims = '{\"role\":\"service_role\"}';",
    "\\echo LOCAL_FIXTURE_PHASE=privacy-operator",
    // Patch 2's cleanup RPC requires verified-active-player for the operator.
    // Neither synthetic caster applicant has a Player record.
    "insert into public.players(id,clerk_user_id,display_name,in_game_name,profile_completed,current_elo)",
    "values (" + player + "," + literal(operator) + ",'Synthetic Privacy Operator','Synthetic Privacy Operator',false,1000);",
    "insert into ironclad_private.patch2_staff_authorizations(subject_digest,verification_reference)",
    "values (sha256(convert_to(" + literal(operator) + ",'UTF8')),'disposable Storage acceptance operator');",
    "\\echo LOCAL_FIXTURE_PHASE=applications",
    "insert into ironclad_private.caster_applications(id,owner_clerk_user_id,status,draft,created_at,updated_at)",
    "values (" + activeApp + ",'user_CasterPrivacyActive','approved',jsonb_build_object('avatar'," + literal(referenced.id) + "),now(),now()),",
    "(" + heldApp + ",'user_CasterPrivacyHeld','approved','{}',now(),now());",
    "\\echo LOCAL_FIXTURE_PHASE=memberships-and-profile",
    "insert into ironclad_private.caster_memberships(application_id,status,granted_by,granted_at)",
    "values (" + activeApp + ",'active'," + literal(operator) + ",now());",
    "insert into ironclad_private.caster_profiles(application_id,draft,version) values (" + activeApp + ",'{}',1);",
    "\\echo LOCAL_FIXTURE_PHASE=media-rows",
    "insert into ironclad_private.caster_application_media(id,application_id,kind,object_path,content_type,size,state)",
    "values " + mediaRows.join(",") + ";",
    "\\echo LOCAL_FIXTURE_PHASE=published-reference",
    "insert into ironclad_private.caster_profile_revisions(id,application_id,version,display_name,avatar,languages,games,bio,experience,links,videos,gallery,published_at)",
    "values (" + publishedRevision + "," + activeApp + ",1,'Synthetic published caster'," + literal(referenced.id) + ",'[\"en\"]','[]','{}','','[]','[]','{}',now());",
    "update ironclad_private.caster_profiles set slug='synthetic-storage-proof',publication_id=" + publishedRevision + " where application_id=" + activeApp + ";",
    "\\echo LOCAL_FIXTURE_PHASE=retirement-and-hold",
    "update ironclad_private.caster_privacy_media_retirements set unreferenced_since=now()-interval '31 days'",
    "where media_id in (" + literal(orphan.id) + "," + literal(held.id) + ");",
    "select ironclad_private.caster_privacy_place_hold('application'," + heldApp + ",'LOCALSTORAGETEST','appeal',clock_timestamp()+interval '7 days');",
    "commit;",
  ].join("\n");
}

function replayReleasedSchema() {
  const manifest = JSON.parse(source("docs/combined-release-migrations.json"));
  const { migrations: baseline } = JSON.parse(source("docs/p03-production-ledger.json"));
  const byReceipt = new Map(manifest.productionBaseline.map((step) => [step.receipt, step]));
  const steps = [];
  const apply = (step, { version, name }, historical) => {
    phase = "apply reviewed local migration " + step.file.split("/").at(-1);
    const body = historical && !step.file.startsWith("docs/")
      ? command("git", ["show", manifest.production.ref + ":" + step.file], { preserveWhitespace: true }).replaceAll("\r\n", "\n")
      : source(step.file);
    assert.equal(sha(body), step.sha256);
    const insert = "insert into supabase_migrations.schema_migrations(version,name) values(" + literal(version) + "," + literal(name) + ");";
    if (historical) sql(body + "\n" + insert);
    else {
      assert.match(body, /\bcommit;\s*$/i);
      sql(body.replace(/\bcommit;\s*$/i, () => insert + "\ncommit;"));
    }
    steps.push([phase.split(" ").at(-1), step.sha256]);
  };

  // Reuse the exact ledger, frozen SQL and unchanged production package
  // preconditions from the release rehearsal. The real provider owns Auth,
  // Storage and Realtime, so the stock PostgreSQL compatibility stubs are excluded.
  phase = "initialize the empty local application migration ledger";
  sql("create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);");
  assert.equal(sql("select count(*) from supabase_migrations.schema_migrations"), "0");
  assert.ok(manifest.upgrade.some((step) => step.file.endsWith("_caster_privacy_retention.sql")));
  assert.ok(manifest.upgrade.every((step) => !/ready_ai_budget|match_chat_translation/.test(step.file)));
  for (const migration of baseline) apply(byReceipt.get(migration.version), migration, true);

  phase = "install the atomic reviewed Match Room package";
  sql(p03Sql());
  phase = "restore frozen Production function definitions over synthetic data";
  const definitions = JSON.parse(source("scripts/consolidated-db/production-function-definitions.json")).functions;
  sql("begin; set local check_function_bodies=off;\n" + definitions.map(({ definition }) => definition + ";").join("\n") + "\ncommit;");
  assert.deepEqual(JSON.parse(sql(reviewedProductionFunctions)), expectedFunctions);
  sql(source("tests/consolidated-db/production-provider-table-acl.sql"));
  sql("update public.platform_settings set value='{\"enabled\":true}'::jsonb where key in ('elo_verification','match_room');");

  phase = "create synthetic historical records through the local database owner's Unix socket";
  seedPriorSyntheticHistory();
  phase = "run the reviewed atomic consolidated schema package";
  sql(consolidatedSql());
  const packageIdentity = { projectRef: manifest.production.project, candidateSha: "a".repeat(40) };
  const localAttestation = "select set_config('ironclad.release_project_ref'," + literal(packageIdentity.projectRef) + ",false)," +
    "set_config('ironclad.release_candidate_sha'," + literal(packageIdentity.candidateSha) + ",false)," +
    "set_config('ironclad.release_app_verified_sha'," + literal(packageIdentity.candidateSha) + ",false);\n";
  phase = "run reviewed legal package over exclusively synthetic rows";
  sql(localAttestation + buildArchivedGoverningFixtureSql({ ...packageIdentity, apply: true, authorization: "Release the approved candidate to Production." }));
  phase = "run the reviewed postdeployment schema package";
  sql(localAttestation + buildPostDeploymentSql(packageIdentity));

  for (const step of manifest.productionBaseline.filter(({ receipt }) => receipt >= "20261024194450")) {
    apply(step, { version: step.receipt, name: step.file.split("/").at(-1) }, true);
  }
  assert.equal(sql("select count(*) from supabase_migrations.schema_migrations"), String(manifest.productionBaseline.length));
  for (const step of manifest.upgrade) {
    const name = step.file.split("/").at(-1);
    apply(step, { version: name.slice(0, 14), name }, false);
  }
  assert.equal(sql("select count(*) from supabase_migrations.schema_migrations"), String(manifest.productionBaseline.length + manifest.upgrade.length));
  receipt.schemaFilesApplied = steps.length;
  receipt.reviewedManifestSha256 = sha(source("docs/combined-release-migrations.json"));
  printCheck("The signed-off predecessor order, atomic packages and exact release migrations passed on the real local provider");
}

try {
  assert.equal(process.platform, "linux");
  assert.equal(process.env.GITHUB_ACTIONS, "true");
  assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
  assert.ok(!process.env.DOCKER_HOST || process.env.DOCKER_HOST === "unix:///var/run/docker.sock");
  assert.match(receipt.exactCandidate ?? "", /^[a-f0-9]{40}$/);
  assert.ok(process.env.RUNNER_TEMP && resolve(process.env.RUNNER_TEMP) === process.env.RUNNER_TEMP);
  const signingKey = randomBytes(32).toString("hex");
  env = {
    PATH: process.env.PATH, HOME: process.env.HOME,
    DOCKER_HOST: "unix:///var/run/docker.sock",
    CASTER_LOCAL_JWT: signingKey,
    CASTER_LOCAL_PUBLISHABLE: "sb_publishable_" + randomBytes(24).toString("base64url"),
    CASTER_LOCAL_SERVICE: "sb_secret_" + randomBytes(24).toString("base64url"),
    SUPABASE_TELEMETRY_DISABLED: "1", SUPABASE_EXPERIMENTAL_STACK: "0",
  };
  assert.equal(command("git", ["rev-parse", "HEAD"]), receipt.exactCandidate);
  command("git", ["diff", "--quiet", "HEAD", "--"]);
  const context = JSON.parse(command("docker", ["context", "inspect"]))[0];
  assert.equal(context.Endpoints?.docker?.Host, "unix:///var/run/docker.sock");

  phase = "verify the pinned local CLI binary";
  workdir = mkdtempSync(join(process.env.RUNNER_TEMP, "caster-real-storage-"));
  cli = join(process.env.RUNNER_TEMP, "caster-storage-bin", "supabase");
  assert.equal(command(cli, ["--version"], { cwd: workdir }), "2.113.0");
  const suffix = randomBytes(6).toString("hex");
  const project = "casterstorage-" + suffix;
  network = project;
  bridge = "br-cst" + suffix.slice(0, 8);
  database = "supabase_db_" + project;
  phase = "initialize fresh unlinked Supabase configuration";
  command(cli, ["init"], { cwd: workdir });
  const configFile = join(workdir, "supabase", "config.toml");
  const config = readFileSync(configFile, "utf8");
  assert.match(config, /^project_id = "[^"]+"$/m);
  assert.match(config, /^\[auth\]$/m);
  writeFileSync(configFile, config.replace(/^project_id = "[^"]+"$/m, 'project_id = "' + project + '"')
    .replace(/^\[auth\]$/m, ["[auth]", 'jwt_secret = "env(CASTER_LOCAL_JWT)"',
      'publishable_key = "env(CASTER_LOCAL_PUBLISHABLE)"', 'secret_key = "env(CASTER_LOCAL_SERVICE)"'].join("\n")), { mode: 0o600 });
  phase = "create the unique Docker loopback-only bridge";
  command("docker", ["network", "create", "--driver", "bridge", "--ipv6=false",
    "-o", "com.docker.network.bridge.host_binding_ipv4=127.0.0.1",
    "-o", "com.docker.network.bridge.name=" + bridge, network]);
  networkCreated = true;
  const isolation = JSON.parse(command("docker", ["network", "inspect", network]))[0];
  assert.ok(isolation.Driver === "bridge" && isolation.EnableIPv6 === false &&
    isolation.Options["com.docker.network.bridge.host_binding_ipv4"] === "127.0.0.1" &&
    isolation.Options["com.docker.network.bridge.name"] === bridge);
  phase = "install and verify the disposable bridge forwarding deny rule";
  firewall("-I");
  forwardingBlocked = true;
  firewall("-C");
  phase = "start the Supabase provider containers and complete their health checks";
  stackAttempted = true;
  command(cli, ["start", "--network-id", network, "--exclude",
    "studio,imgproxy,edge-runtime,mailpit,logflare,vector,supavisor,postgres-meta"], { cwd: workdir, timeout: 420000 });
  phase = "attest locally signed API identities and loopback URLs";
  const state = JSON.parse(command(cli, ["status", "-o", "json"], { cwd: workdir }));
  assert.equal(new URL(state.API_URL).origin, localOrigin);
  const dbUrl = new URL(state.DB_URL);
  assert.ok(dbUrl.protocol === "postgresql:" && dbUrl.hostname === "127.0.0.1" && dbUrl.port === "54322" &&
    dbUrl.username === "postgres" && dbUrl.pathname === "/postgres" && dbUrl.password && !dbUrl.search && !dbUrl.hash);
  psqlPassword = decodeURIComponent(dbUrl.password);
  verifiedLocalJwt(state.SERVICE_ROLE_KEY, "service_role", signingKey);
  verifiedLocalJwt(state.ANON_KEY, "anon", signingKey);
  assert.equal(state.PUBLISHABLE_KEY === env.CASTER_LOCAL_PUBLISHABLE && state.SECRET_KEY === env.CASTER_LOCAL_SERVICE, true);
  phase = "attest the actual local container network, loopback publications and Storage backend";
  const joined = Object.keys(JSON.parse(command("docker", ["network", "inspect", network]))[0].Containers ?? {});
  assert.ok(joined.length >= 3);
  const observed = JSON.parse(command("docker", ["inspect", ...joined]));
  for (const container of observed) {
    assert.equal(container.HostConfig.Privileged, false);
    assert.deepEqual(Object.keys(container.NetworkSettings.Networks), [network]);
    const ports = Object.values(container.NetworkSettings.Ports ?? {}).flat().filter(Boolean);
    assert.ok(ports.every(({ HostIp }) => HostIp === "127.0.0.1" || HostIp === "::1"));
  }
  const gateway = observed.find(({ Name }) => Name === "/supabase_kong_" + project);
  const postgres = observed.find(({ Name }) => Name === "/" + database);
  assert.ok(gateway?.NetworkSettings.Ports["8000/tcp"]?.some(({ HostIp, HostPort }) => HostIp === "127.0.0.1" && HostPort === "54321"));
  assert.ok(postgres?.NetworkSettings.Ports["5432/tcp"]?.some(({ HostIp, HostPort }) => HostIp === "127.0.0.1" && HostPort === "54322"));
  firewall("-C");
  const storage = observed.find(({ Name }) => Name === "/supabase_storage_" + project);
  assert.ok(storage?.Config.Image.includes("supabase/storage-api:"));
  assert.ok(storage.Config.Env.includes("STORAGE_BACKEND=file"));
  receipt.provider = { cli: "2.113.0", storageImage: storage.Config.Image, imageId: storage.Image,
    backend: "file", loopbackOnly: true, forwardedEgressBlocked: true };
  phase = "check the fresh real provider SQL seed and schema";
  assert.equal(sql("select inet_server_addr()='127.0.0.1'::inet and current_database()='postgres' and to_regclass('public.players') is null and to_regclass('storage.objects') is not null"), "t");
  printCheck("Fresh Supabase database and real file-backed Storage use only the isolated local network and random-key JWTs");

  replayReleasedSchema();
  phase = "reload the local PostgREST schema and require its Patch 2 hook";
  assert.equal(sql("select exists(select from pg_roles a cross join lateral unnest(a.rolconfig) setting where a.rolname='authenticator' and setting='pgrst.db_pre_request=public.require_public_gaming_profile_notice_for_api')"), "t");
  sql("notify pgrst, 'reload config'; notify pgrst, 'reload schema';");
  phase = "seed only synthetic data with the maintenance control initially off";
  assert.equal(sql("select not ironclad_private.caster_privacy_enabled() and exists(select from storage.buckets where id='caster-application-media' and not public)"), "t");
  sql(seedSource());

  const onlyLocal = (input, options) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.ok(url.origin === localOrigin && (url.pathname.startsWith("/storage/v1/") || url.pathname.startsWith("/rest/v1/rpc/caster_privacy_")));
    const method = options?.method ?? (input instanceof Request ? input.method : "GET");
    if (method === "DELETE") {
      assert.equal(url.pathname, "/storage/v1/object/" + bucket);
      const body = JSON.parse(options.body ?? "{}");
      assert.deepEqual(body.prefixes, [orphan.path]);
      deleteRequests += 1;
      if (transientStorageFailure) return Promise.resolve(new Response('{"message":"synthetic transport failure"}', { status: 503 }));
    }
    return fetch(input, { ...options, redirect: "error", signal: AbortSignal.timeout(20000) });
  };
  const connection = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { fetch: onlyLocal } };
  const client = createClient(localOrigin, state.SERVICE_ROLE_KEY, connection);
  const anonymous = createClient(localOrigin, state.ANON_KEY, connection);
  const assetBucket = client.storage.from(bucket);
  phase = "upload and hash three actual synthetic WebP objects";
  const digests = {};
  for (const asset of assets) {
    const generated = await sharp({ create: { width: 2, height: 2, channels: 3, background: asset.color } }).webp().toBuffer();
    const upload = await assetBucket.upload(asset.path, generated, { contentType: "image/webp", upsert: false });
    assert.equal(upload.error, null);
    digests[asset.kind] = sha(generated);
    const available = await assetBucket.download(asset.path);
    assert.equal(available.error, null);
    assert.equal(sha(Buffer.from(await available.data.arrayBuffer())), digests[asset.kind]);
    const denied = await anonymous.storage.from(bucket).download(asset.path);
    assert.ok(denied.error && !denied.data);
  }
  const physical = () => JSON.parse(command("docker", ["exec", storage.Id, "node", "-e", fileChecksums, ...Object.values(digests)]));
  assert.deepEqual(physical(), Object.values(digests).sort());
  receipt.initialBytesSha256 = digests;
  printCheck("Actual Storage returned the same three synthetic checksums and denied all three anonymous reads");

  phase = "check the initial switch, then test local reference and hold boundaries";
  const initial = await client.rpc("caster_privacy_media_claim", { p_actor: operator, p_media_ids: [orphan.id] });
  assert.equal(initial.error, null);
  assert.equal(initial.data.status, "disabled");
  const unprivileged = await anonymous.rpc("caster_privacy_media_claim", { p_actor: operator, p_media_ids: [orphan.id] });
  assert.equal(unprivileged.error?.code, "42501");
  await assert.rejects(runCasterMediaCleanup(client, operator, [orphan.id]), /denied, disabled or unavailable/);
  assert.equal(deleteRequests, 0);
  sql("update ironclad_private.caster_privacy_control set irreversible_enabled=true where singleton;");
  for (const asset of [referenced, held]) {
    const blocked = await client.rpc("caster_privacy_media_claim", { p_actor: operator, p_media_ids: [asset.id] });
    assert.equal(blocked.error, null);
    assert.equal(blocked.data.status, "blocked");
    await assert.rejects(runCasterMediaCleanup(client, operator, [asset.id]), /denied, disabled or unavailable/);
  }
  assert.equal(deleteRequests, 0);
  printCheck("Disabled, referenced and held candidates could not issue any physical delete");

  phase = "physical orphan deletion and database finalisation";
  transientStorageFailure = true;
  await assert.rejects(runCasterMediaCleanup(client, operator, [orphan.id]), /can be retried/);
  const kept = await assetBucket.download(orphan.path);
  assert.equal(kept.error, null);
  assert.equal(sha(Buffer.from(await kept.data.arrayBuffer())), digests.orphan);
  const withheld = await client.rpc("caster_privacy_media_finish", { p_actor: operator, p_media_id: orphan.id });
  assert.equal(withheld.error, null);
  assert.equal(withheld.data.status, "storage_present");
  transientStorageFailure = false;
  assert.deepEqual(await runCasterMediaCleanup(client, operator, [orphan.id]), { finalized: 1, alreadyFinalized: 0 });
  const missing = await assetBucket.download(orphan.path);
  assert.ok(missing.error && !missing.data);
  assert.equal(sql("select not exists(select from ironclad_private.caster_application_media where id='" + orphan.id +
    "') and not exists(select from storage.objects where bucket_id='caster-application-media' and name='" + orphan.path +
    "') and exists(select from ironclad_private.caster_privacy_media_retirements where media_id='" + orphan.id + "' and completed_at is not null)"), "t");
  assert.deepEqual(await runCasterMediaCleanup(client, operator, [orphan.id]), { finalized: 0, alreadyFinalized: 1 });
  assert.equal(deleteRequests, 2);
  for (const asset of [referenced, held]) {
    const content = await assetBucket.download(asset.path);
    assert.equal(content.error, null);
    assert.equal(sha(Buffer.from(await content.data.arrayBuffer())), digests[asset.kind]);
  }
  assert.deepEqual(physical(), [digests.referenced, digests.held].sort());
  receipt.finalVolumeSha256 = [digests.referenced, digests.held].sort();
  assert.equal(sql("select count(*)=1 from ironclad_private.caster_privacy_holds where target_id='" + held.application + "' and released_at is null"), "t");
  sql("update ironclad_private.caster_privacy_control set irreversible_enabled=false where singleton;");
  assert.equal(sql("select not ironclad_private.caster_privacy_enabled()"), "t");
  printCheck("Real Storage deleted only the orphan. The held and shared-current assets retain the same bytes, and retry is idempotent");
  receipt.status = "PASS";
} catch (error) {
  receipt.status = "FAIL";
  receipt.failedAt = phase;
  receipt.diagnostic = error.diagnostic;
  console.error(JSON.stringify({ failedAt: phase, category: error.name, diagnostic: receipt.diagnostic }));
  process.exitCode = 1;
} finally {
  let released = true;
  if (stackAttempted) {
    try { command(cli, ["stop", "--no-backup"], { cwd: workdir, timeout: 90000 }); }
    catch { released = false; }
  }
  if (networkCreated) {
    try {
      const exists = command("docker", ["network", "ls", "--filter", "name=^" + network + "$", "--format", "{{.Name}}"]);
      if (exists === network) command("docker", ["network", "rm", network]);
      else assert.equal(exists, "");
    } catch { released = false; }
  }
  if (forwardingBlocked) {
    try { firewall("-D"); }
    catch { released = false; }
  }
  receipt.isolatedResourcesStopped = released;
  if (!released) {
    receipt.status = "FAIL";
    process.exitCode = 1;
  }
  mkdirSync(join(repository, "test-results"), { recursive: true });
  writeFileSync(join(repository, "test-results/caster-real-storage-evidence.json"), JSON.stringify(receipt, null, 2) + "\n");
}
