// Synthetic-only rehearsal. Starts and removes its own PostgreSQL cluster on loopback port 56847.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PRODUCTION_ORIGIN, PRODUCTION_PROJECT_REF } from "../consolidated-legal/publication.mjs";
import { localClient, localPsqlArgument } from "../p03-db/local-pg.mjs";
import {
  buildPrivacyV14Sql, PRIVACY_V14_EFFECTIVE_AT, PRIVACY_V14_NOTICE, PRIVACY_V14_PREDECESSORS,
  PRIVACY_V14_SUCCESSOR, validatePrivacyV14Availability,
} from "./privacy-v1.4-publication.mjs";

const database = "p03_privacy_v14_" + process.pid;
const port = 56847;
const psql = resolve(localPsqlArgument());
const client = localClient(psql, { port, database });
const binary = (name) => join(dirname(psql), name + extname(psql));
const local = (name, args) => execFileSync(binary(name), args, {
  windowsHide: true, timeout: 30000, stdio: "ignore",
  env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP: process.env.TEMP, TMP: process.env.TMP },
});
const candidateSha = "a".repeat(40);
const projectRef = PRODUCTION_PROJECT_REF;
const result = (document) => ({ finalUrl: PRODUCTION_ORIGIN + document.publicPath, sha256: document.sha256, httpStatus: 200 });
const published = "2026-12-01T22:55:00.000Z";
const availability = {
  projectRef, servedCommit: candidateSha, observedAtUtc: published,
  predecessor: result(PRIVACY_V14_PREDECESSORS.find(({ kind }) => kind === "privacy")),
  successor: result(PRIVACY_V14_SUCCESSOR), programmeNotice: result(PRIVACY_V14_NOTICE),
};
const options = { candidateSha, projectRef, availability };
const authorization = `APPROVE PRIVACY 1.4 PRODUCTION PUBLICATION ${candidateSha}`;
const dryRun = buildPrivacyV14Sql(options);
const apply = buildPrivacyV14Sql({ ...options, apply: true, authorization });
const literal = (value) => "'" + value.replaceAll("'", "''") + "'";
function session(evidence = availability, expectedProject = projectRef, servingCommit = candidateSha) {
  const { evidenceSha256 } = validatePrivacyV14Availability({ ...options, availability: evidence });
  return `
    set ironclad.release_project_ref = ${literal(expectedProject)};
    set ironclad.release_candidate_sha = ${literal(candidateSha)};
    set ironclad.release_app_verified_sha = ${literal(servingCommit)};
    set ironclad.release_privacy_availability_sha = ${literal(evidenceSha256)};
  `;
}
function at(sql, now) {
  // Simulate the planned cutover instant in this copy only. No runtime clock override exists.
  const source = "v_now := pg_catalog.clock_timestamp();";
  assert.equal(sql.split(source).length, 2);
  return sql.replace(source, "v_now := timestamptz " + literal(now) + ";");
}
const ready = (sql) => at(sql, PRIVACY_V14_EFFECTIVE_AT);
const rejected = async (sql, description) => {
  const result = await client.start(sql).done;
  assert.notEqual(result.code, 0);
  assert.match(result.stderr, description);
};
const snapshot = `select jsonb_build_object(
  'documents', (select jsonb_agg(to_jsonb(d) order by id) from public.legal_documents d),
  'account', (select jsonb_agg(to_jsonb(a) order by id) from public.account_legal_acceptances a),
  'registration', (select jsonb_agg(to_jsonb(a) order by id) from public.registration_acceptances a)
)::text;`;
let begun = false;
let hold;
let fixtureDirectory;
let server;
let passed = 0;
function pass(description) {
  passed++;
  console.log("PASS " + description);
}

try {
  assert.match(dryRun, /rollback;\s*$/);
  assert.match(apply, /commit;\s*$/);
  assert.throws(() => buildPrivacyV14Sql({ ...options, apply: true }), /Explicit Production/);
  assert.throws(() => buildPrivacyV14Sql({ ...options, projectRef: "zzbnneprhjicmajpjkdg" }), /Exact Production/);
  for (const mismatch of [
    { observedAtUtc: "2026-12-01T23:00:00.001Z" }, { servedCommit: "b".repeat(40) },
    { predecessor: { ...availability.predecessor, sha256: "b".repeat(64) } },
    { successor: { ...availability.successor, httpStatus: 302 } },
    { programmeNotice: { ...availability.programmeNotice, finalUrl: "https://example.invalid" } },
  ]) assert.throws(() => buildPrivacyV14Sql({ ...options, availability: { ...availability, ...mismatch } }));
  pass("offline generator fails closed for wrong approval, project, serving commit, timestamp, PDF or public notice");

  const marker = randomBytes(16).toString("hex");
  fixtureDirectory = mkdtempSync(join(realpathSync(tmpdir()), "ironclad-privacy-v14-fixture-"));
  local("initdb", ["-D", fixtureDirectory, "-U", "postgres", "--no-locale", "--encoding=UTF8", "--auth=trust"]);
  server = spawn(binary("postgres"), ["-D", fixtureDirectory, "-h", "127.0.0.1", "-p", String(port),
    "-c", "ironclad.privacy_v14_fixture_marker=" + marker, "-c", "shared_preload_libraries=",
    "-c", "unix_socket_directories=", "-c", "log_statement=none"], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"],
    env: { SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, TEMP: process.env.TEMP, TMP: process.env.TMP } });
  server.on("error", () => {});
  let serverLog = "";
  server.stderr.on("data", (bytes) => { serverLog = (serverLog + bytes).slice(-4096); });
  const identitySql = `select coalesce(current_setting('ironclad.privacy_v14_fixture_marker',true),'') ||
    ':' || host(inet_server_addr()) || ':' || current_setting('shared_preload_libraries');`;
  let connected = false;
  let diagnostic = "";
  for (let attempt = 0; attempt < 35 && !connected && server.exitCode === null && server.pid; attempt++) {
    const result = await client.start(identitySql, { db: "postgres" }).done;
    connected = result.code === 0 && result.stdout === marker + ":127.0.0.1:";
    diagnostic = result.code === 0 ? "server identity did not match" : result.stderr.replaceAll(marker, "[fixture marker]");
    if (!connected) await delay(150);
  }
  assert(connected, "The newly bootstrapped dedicated synthetic target was not verified. " + diagnostic + " " + serverLog.replaceAll(marker, "[fixture marker]"));
  await client.run(`create database ${database};`, { db: "postgres" });
  begun = true;
  const definition = readFileSync(new URL("../../supabase/migrations/20260818100000_phase15a_versioned_consent_discord.sql", import.meta.url), "utf8");
  const start = definition.indexOf("create table public.legal_documents");
  const end = definition.indexOf("alter table public.legal_documents enable row level security;");
  assert(start > 0 && end > start);
  await client.run(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    ${definition.slice(start, end)}
    create table public.account_legal_acceptances(id bigint primary key, document_id uuid not null references public.legal_documents(id), evidence text);
    create table public.registration_acceptances(id bigint primary key, document_id uuid not null references public.legal_documents(id), evidence text);
    insert into public.legal_documents(document_kind,version,immutable_url,status,published_at,effective_at,sha256) values
    ${PRIVACY_V14_PREDECESSORS.map((document) => "(" + [
    document.kind, document.version, result(document).finalUrl, "effective", "2026-09-28T00:00:00Z",
    "2026-09-29T00:00:00Z", document.sha256,
  ].map(literal).join(",") + ")").join(",\n")},
    ('privacy','1.2','https://www.ironcladtournaments.com/documents-rules-ppa/ironclad-privacy-policy-v1.2.pdf','superseded',
     '2026-08-20T00:00:00Z','2026-08-21T00:00:00Z',repeat('c',64));
    insert into public.account_legal_acceptances select 1,id,'synthetic account receipt' from public.legal_documents where document_kind='privacy' and version='1.3';
    insert into public.registration_acceptances select 1,id,'synthetic registration receipt' from public.legal_documents where document_kind='privacy' and version='1.2';
  `);
  const before = await client.run(snapshot);
  await rejected(ready(dryRun), /Missing exact Production/);
  await rejected(session(availability, "zzbnneprhjicmajpjkdg") + ready(dryRun), /Missing exact Production/);
  await rejected(session(availability, projectRef, "b".repeat(40)) + ready(dryRun), /Missing exact Production/);
  await rejected(session() + at(apply, "2026-12-01T22:59:59.999Z"), /Privacy 1.4 is early/);
  await client.run(session() + ready(dryRun));
  assert.equal(await client.run(snapshot), before);
  pass("missing and mismatched attestations, early activation and default rollback leave the database unchanged");

  hold = client.start("begin; select pg_advisory_xact_lock(hashtextextended('ironclad:production-privacy-1.4',0)); \\echo LOCK_HELD", {
    interactive: true,
  });
  const waitUntil = Date.now() + 8000;
  while (!hold.stdout.includes("LOCK_HELD")) {
    assert(Date.now() < waitUntil);
    await delay(20);
  }
  await rejected(session() + ready(apply), /Privacy 1.4 publication already in progress/);
  hold.child.stdin.end("rollback;\n");
  assert.equal((await hold.done).code, 0);
  assert.equal(await client.run(snapshot), before);
  pass("concurrent publication is refused without registry changes");

  await client.run(session() + ready(apply));
  const after = await client.run(snapshot);
  const old = JSON.parse(before);
  const next = JSON.parse(after);
  assert.deepEqual(next.account, old.account);
  assert.deepEqual(next.registration, old.registration);
  assert.equal(next.documents.length, old.documents.length + 1);
  for (const document of old.documents) {
    const same = next.documents.find(({ id }) => id === document.id);
    if (document.document_kind !== "privacy" || document.version !== "1.3") assert.deepEqual(same, document);
    else {
      assert.equal(same.status, "superseded");
      assert.deepEqual({ ...same, updated_at: document.updated_at, status: "effective" }, document);
    }
  }
  const effective = next.documents.find((d) => d.document_kind === "privacy" && d.version === "1.4");
  assert.equal(effective.status, "effective");
  assert.equal(effective.sha256, PRIVACY_V14_SUCCESSOR.sha256);
  assert.equal(new Date(effective.published_at).toISOString(), published);
  assert.equal(new Date(effective.effective_at).toISOString(), PRIVACY_V14_EFFECTIVE_AT);
  pass("exact switch preserves the former policy row, all other document rows and both receipt histories");

  await client.run(session() + ready(apply));
  assert.equal(await client.run(snapshot), after);
  const changed = { ...availability, observedAtUtc: "2026-12-01T22:56:00.000Z" };
  await rejected(session(changed) + ready(buildPrivacyV14Sql({ ...options, availability: changed })), /existing Privacy 1.4 row differs/);
  assert.equal(await client.run(snapshot), after);
  await client.run("update public.legal_documents set status='superseded' where document_kind='terms' and version='1.1';");
  const drifted = await client.run(snapshot);
  await rejected(session() + ready(apply), /locked effective legal registry differs/);
  assert.equal(await client.run(snapshot), drifted);
  pass("exact retry is a no-op and changed availability or protected registry drift stops publication");
  console.log(JSON.stringify({ status: "PASS", checks: passed, syntheticOnly: true, productionConnected: false }));
} finally {
  for (const request of client.processes) request.child.kill();
  try {
    if (begun) await client.run(`drop database ${database};`, { db: "postgres" });
  } finally {
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, "exit");
      try { local("pg_ctl", ["-D", fixtureDirectory, "-m", "fast", "-w", "stop"]); }
      catch (error) { server.kill(); throw error; }
      await stopped;
    }
    if (fixtureDirectory) {
      const temp = realpathSync(tmpdir());
      const target = realpathSync(fixtureDirectory);
      assert.equal(dirname(target), temp);
      assert.equal(target, join(temp, basename(fixtureDirectory)));
      rmSync(target, { recursive: true, maxRetries: 3 });
    }
  }
}
