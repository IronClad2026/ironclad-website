// Offline operator preparation. This module never connects to a database or a provider.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { PRODUCTION_ORIGIN, PRODUCTION_PROJECT_REF } from "../consolidated-legal/publication.mjs";
import { assertPdfEffectiveDate } from "../phase15c/release-artifact-contract.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const pdfPath = (filename) => "/documents-rules-ppa/" + filename;
const literal = (value) => "'" + value.replaceAll("'", "''") + "'";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const exactCommit = /^[a-f0-9]{40}$/;
const date = "2026-12-10";
const corpusSha256 = "ef2962b828db15657fdd0aad23198a5283a97e113a6278a1edeaac4b46a1a850";
const runtimeSha256 = "b5e5c5440045d66d68fa883c34a3ad4c3e970cf3530b0392b0ec403a63d2bd47";
const noticeSourceSha256 = "3a2f801a6c59a86021f426071a70e6284df1069762579b782faf87dde68a35d1";
export const PRIVACY_V14_EFFECTIVE_AT = "2026-12-10T03:30:00.000Z";
export const PRIVACY_V14_NOTICE = Object.freeze({
  publicPath: pdfPath("ironclad-caster-programme-notice-december-ten-v1.4.html"),
  sha256: "40e2bf9fc3937732ff4c25b27e535fb4d39e47738aa01d3d0e75e2b74defb651",
});
const identity = (kind, version, filename, sha256) =>
  Object.freeze({ kind, version, publicPath: pdfPath(filename), sha256 });
export const PRIVACY_V14_PREDECESSORS = Object.freeze([
  identity("terms", "1.1", "ironclad-terms-of-service-v1.1.pdf", "59d3dfa890a8e259ab8ed81e3b490589583e5d1f7ae53d9f9caa2d77078534f1"),
  identity("rulebook", "3.2", "ironclad-official-tournament-rulebook-v3.2.pdf", "7f98e646934a0dd6329ef06e550575185db3f4f7c182ed834f65c662995f1467"),
  identity("ppa", "3.2", "ironclad-player-participation-agreement-v3.2.pdf", "4c32335de8c6ba488bbe5549298cf15cd46f08645e582a14943ee9e1a3d3a1d8"),
  identity("privacy", "1.3", "ironclad-privacy-policy-v1.3.pdf", "6e0d930983e2f7fb82b0e6fa17da52b8255a0102d23bd7532874db2aa28de00a"),
]);
export const PRIVACY_V14_SUCCESSOR = identity(
  "privacy", "1.4", "ironclad-privacy-policy-december-ten-v1.4.pdf", "ef2a5637eb58375c64e5aa296a381fe0573ca6f697699e42f1269823a34a721c",
);
// These advance files were publicly reachable, but Privacy 1.4 did not become effective.
const supersededAdvanceFiles = [
  ["ironclad-privacy-policy-december-seven-v1.4.pdf", "88384e7c2bc303138176509f19679b24c4802e85bdd5cf67347c8e8c1e0b1ac5"],
  ["ironclad-caster-programme-notice-december-seven-v1.4.html", "c0eb33027496fa3edc072ffb468bf8d5e34adfed1c9b9f9af6b4fc59fa9ab24c"],
  ["ironclad-privacy-policy-v1.4.pdf", "ea954d5cc1d488524fd1cb67d3a7e691d1f50273e60d6412be4eb5956fc5e5f2"],
  ["ironclad-caster-programme-notice-v1.4.html", "707861d21e001a7718043287740fcbac917492156b1c2326cef770a345ba0087"],
];
const predecessor = PRIVACY_V14_PREDECESSORS.find(({ kind }) => kind === "privacy");
const notice = PRIVACY_V14_NOTICE;
const sameIdentity = (expected, actual) => Boolean(actual) &&
  Object.entries(expected).every(([key, value]) => actual[key] === value);
const publicUrl = (document) => PRODUCTION_ORIGIN + document.publicPath;
const reviewedResponse = (document) => ({
  finalUrl: publicUrl(document), sha256: document.sha256, httpStatus: 200,
});

function checkCandidate(projectRef, candidateSha) {
  if (projectRef !== PRODUCTION_PROJECT_REF || !exactCommit.test(candidateSha ?? "")) {
    throw new Error("Exact Production project and candidate commit are required.");
  }
}

// The input is a retained result from an independent operator GET on the serving
// Production deployment. The generator never creates or timestamps that proof.
export function validatePrivacyV14Availability({ projectRef, candidateSha, availability }) {
  checkCandidate(projectRef, candidateSha);
  const observedAtUtc = availability?.observedAtUtc;
  const observed = Date.parse(observedAtUtc);
  if (!Number.isFinite(observed) || new Date(observed).toISOString() !== observedAtUtc ||
      observed > Date.parse(PRIVACY_V14_EFFECTIVE_AT) ||
      availability.projectRef !== projectRef || availability.servedCommit !== candidateSha ||
      !sameIdentity(reviewedResponse(predecessor), availability.predecessor) ||
      !sameIdentity(reviewedResponse(PRIVACY_V14_SUCCESSOR), availability.successor) ||
      !sameIdentity(reviewedResponse(notice), availability.programmeNotice)) {
    throw new Error("The exact Production PDFs and programme notice must have verified availability by the approved instant.");
  }
  const evidence = {
    projectRef, servedCommit: candidateSha, observedAtUtc, predecessor: reviewedResponse(predecessor),
    successor: reviewedResponse(PRIVACY_V14_SUCCESSOR), programmeNotice: reviewedResponse(notice),
  };
  return { observedAtUtc, evidenceSha256: hash(JSON.stringify(evidence)) };
}

export function validatePrivacyV14Candidate({ projectRef, candidateSha }) {
  checkCandidate(projectRef, candidateSha);
  const git = (...args) => execFileSync("git", args, { cwd: root, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  if (git("rev-parse", "--verify", candidateSha + "^{commit}").toString("utf8").trim() !== candidateSha) {
    throw new Error("The exact candidate commit could not be resolved.");
  }
  const read = (file) => git("show", candidateSha + ":" + file);
  const json = (file) => JSON.parse(read(file).toString("utf8"));
  const source = (bytes) => bytes.toString("utf8").replaceAll("\r\n", "\n");
  if (source(read("scripts/legal-successor/privacy-v1.4-publication.mjs")) !== source(readFileSync(fileURLToPath(import.meta.url)))) {
    throw new Error("The publisher differs from the exact candidate.");
  }
  const release = json("content/legal-privacy-v1.4-release.json");
  const runtime = json("content/legal-successor-release.json");
  if (hash(source(read("content/legal-corpus.json"))) !== corpusSha256 ||
      hash(source(read("content/legal-successor-release.json"))) !== runtimeSha256 ||
      hash(source(read("content/caster-programme-notice-v1.4.md"))) !== noticeSourceSha256) {
    throw new Error("The committed legal source, transition manifest or programme notice wording differs.");
  }
  if (release.effectiveAtUtc !== PRIVACY_V14_EFFECTIVE_AT || release.effectiveDate !== date ||
      !sameIdentity(PRIVACY_V14_SUCCESSOR, release.finalPrivacy) ||
      release.finalNotice?.publicPath !== notice.publicPath || release.finalNotice?.publicHtmlSha256 !== notice.sha256 ||
      runtime.status !== "Final" || runtime.effectiveDate !== date || runtime.documents?.length !== 1 ||
      !sameIdentity(PRIVACY_V14_SUCCESSOR, runtime.documents[0]) || runtime.predecessorDocuments?.length !== 2 ||
      !runtime.predecessorDocuments.some((value) => sameIdentity(predecessor, value)) ||
      !runtime.predecessorDocuments.some((value) => sameIdentity(PRIVACY_V14_PREDECESSORS[0], value))) {
    throw new Error("The approved Privacy date or exact runtime document identities differ.");
  }
  for (const document of [...PRIVACY_V14_PREDECESSORS, PRIVACY_V14_SUCCESSOR]) {
    const bytes = read("public" + document.publicPath);
    if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-" || hash(bytes) !== document.sha256) {
      throw new Error("A committed immutable legal PDF differs.");
    }
    if (document === PRIVACY_V14_SUCCESSOR) assertPdfEffectiveDate(bytes, "10 December 2026", "privacy");
  }
  if (hash(read("public" + notice.publicPath)) !== notice.sha256) {
    throw new Error("The committed programme notice differs.");
  }
  for (const [filename, sha256] of supersededAdvanceFiles) {
    if (hash(read("public" + pdfPath(filename))) !== sha256) {
      throw new Error("Previously published advance document bytes differ.");
    }
  }
}

export function buildPrivacyV14Sql({ projectRef, candidateSha, availability, apply = false, authorization }) {
  const { observedAtUtc, evidenceSha256 } = validatePrivacyV14Availability({ projectRef, candidateSha, availability });
  if (apply && authorization !== `APPROVE PRIVACY 1.4 PRODUCTION PUBLICATION ${candidateSha}`) {
    throw new Error("Explicit Production publication authorization for the exact candidate is required.");
  }
  const protectedRows = PRIVACY_V14_PREDECESSORS.filter(({ kind }) => kind !== "privacy").map((document) =>
    "(" + [document.kind, document.version, publicUrl(document), document.sha256].map(literal).join(", ") + ")",
  ).join(",\n        ");
  const historical = `select coalesce(jsonb_agg(
    case when d.document_kind = 'privacy' and d.version = '1.3'
      then to_jsonb(d) - 'status' - 'updated_at' else to_jsonb(d) end order by d.id), '[]'::jsonb)
    from public.legal_documents d where not (d.document_kind = 'privacy' and d.version = '1.4')`;
  const receiptHash = (table) => `select pg_catalog.sha256(pg_catalog.convert_to(
    coalesce(jsonb_agg(to_jsonb(a) order by a.id), '[]'::jsonb)::text, 'UTF8')) from public.${table} a`;
  return `-- Privacy 1.4 transaction for ${projectRef}, candidate ${candidateSha}.
-- Set the four independently verified session attestations in the same SQL session.
-- The availability SHA-256 is ${evidenceSha256}.
begin;
set local search_path = pg_catalog, public;
set local lock_timeout = '2s';
set local statement_timeout = '60s';
set local idle_in_transaction_session_timeout = '60s';
do $privacy_v14$
declare
  v_effective_at constant timestamptz := timestamptz ${literal(PRIVACY_V14_EFFECTIVE_AT)};
  v_published_at constant timestamptz := timestamptz ${literal(observedAtUtc)};
  v_previous public.legal_documents%rowtype;
  v_next public.legal_documents%rowtype;
  v_now timestamptz;
  v_history jsonb;
  v_account_receipts bytea;
  v_registration_receipts bytea;
  v_changed bigint;
begin
  if current_setting('ironclad.release_project_ref', true) is distinct from ${literal(projectRef)}
     or current_setting('ironclad.release_candidate_sha', true) is distinct from ${literal(candidateSha)}
     or current_setting('ironclad.release_app_verified_sha', true) is distinct from ${literal(candidateSha)}
     or current_setting('ironclad.release_privacy_availability_sha', true) is distinct from ${literal(evidenceSha256)} then
    raise exception 'Missing exact Production project, serving candidate or document availability attestation';
  end if;
  v_now := pg_catalog.clock_timestamp();
  if v_now < v_effective_at or v_published_at > v_effective_at or v_published_at > v_now then
    raise exception 'Privacy 1.4 is early or the publication timestamp is inconsistent';
  end if;
  if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended('ironclad:production-privacy-1.4', 0)) then
    raise exception 'Privacy 1.4 publication already in progress';
  end if;
  lock table public.legal_documents in share row exclusive mode;
  if (select count(*) from public.legal_documents where status = 'effective') <> 4 or exists (
    select 1 from (values ${protectedRows}) expected(kind, version, url, sha256)
    where not exists (
      select 1 from public.legal_documents d where d.document_kind = expected.kind
        and d.version = expected.version and d.immutable_url = expected.url and d.sha256 = expected.sha256
        and d.status = 'effective' and d.published_at <= d.effective_at and d.effective_at <= v_now
    )
  ) then raise exception 'The locked effective legal registry differs'; end if;

  select * into v_previous from public.legal_documents d
  where d.document_kind = 'privacy' and d.version = '1.3'
    and d.immutable_url = ${literal(publicUrl(predecessor))} and d.sha256 = ${literal(predecessor.sha256)}
    and d.published_at <= d.effective_at and d.effective_at < v_effective_at
  for update;
  if not found then raise exception 'The immutable Privacy 1.3 predecessor differs'; end if;
  select * into v_next from public.legal_documents d where d.document_kind = 'privacy' and d.version = '1.4';
  if found then
    if v_previous.status = 'superseded' and v_next.status = 'effective'
       and v_next.immutable_url = ${literal(publicUrl(PRIVACY_V14_SUCCESSOR))}
       and v_next.sha256 = ${literal(PRIVACY_V14_SUCCESSOR.sha256)}
       and v_next.published_at = v_published_at and v_next.effective_at = v_effective_at then
      raise notice 'Privacy 1.4 already effective with the exact verified publication evidence';
      return;
    end if;
    raise exception 'An existing Privacy 1.4 row differs from the approved publication evidence';
  end if;
  if v_previous.status <> 'effective' then raise exception 'Privacy 1.3 is not the current authoritative predecessor'; end if;

  lock table public.account_legal_acceptances, public.registration_acceptances in share mode;
  select (${historical}) into v_history;
  select (${receiptHash("account_legal_acceptances")}) into v_account_receipts;
  select (${receiptHash("registration_acceptances")}) into v_registration_receipts;

  update public.legal_documents set status = 'superseded' where id = v_previous.id and status = 'effective';
  get diagnostics v_changed = row_count;
  if v_changed <> 1 then raise exception 'Expected to supersede exactly one immutable Privacy predecessor'; end if;
  insert into public.legal_documents (document_kind,version,immutable_url,status,published_at,effective_at,sha256)
  values ('privacy','1.4',${literal(publicUrl(PRIVACY_V14_SUCCESSOR))},'effective',
    v_published_at,v_effective_at,${literal(PRIVACY_V14_SUCCESSOR.sha256)});

  if (select count(*) from public.legal_documents where status = 'effective') <> 4
     or not exists (select 1 from public.legal_documents where id = v_previous.id and status = 'superseded')
     or not exists (
       select 1 from public.legal_documents where document_kind = 'privacy' and version = '1.4' and status = 'effective'
         and immutable_url = ${literal(publicUrl(PRIVACY_V14_SUCCESSOR))}
         and sha256 = ${literal(PRIVACY_V14_SUCCESSOR.sha256)} and published_at = v_published_at and effective_at = v_effective_at
     )
     or (${historical}) is distinct from v_history
     or (${receiptHash("account_legal_acceptances")}) is distinct from v_account_receipts
     or (${receiptHash("registration_acceptances")}) is distinct from v_registration_receipts then
    raise exception 'Privacy 1.4 postcondition failed; legal or acceptance history differs';
  end if;
  raise notice 'Exact Privacy 1.4 transition verified; acceptance history unchanged';
end;
$privacy_v14$;
${apply ? "commit;" : "rollback;"}
`;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    "candidate-sha": { type: "string" }, "project-ref": { type: "string" }, availability: { type: "string" },
    out: { type: "string" }, apply: { type: "boolean" }, authorization: { type: "string" },
  } });
  const configuration = { projectRef: values["project-ref"], candidateSha: values["candidate-sha"] };
  if (positionals.length !== 1 || !["check", "prepare-sql"].includes(positionals[0])) {
    throw new Error("Use check or prepare-sql with --candidate-sha and --project-ref.");
  }
  validatePrivacyV14Candidate(configuration);
  if (positionals[0] === "check") {
    if (values.out || values.availability || values.apply || values.authorization) throw new Error("Check accepts candidate identity only.");
    console.log("Exact committed Privacy 1.4 candidate verified offline.");
  } else {
    if (!values.out || !values.availability || (!values.apply && values.authorization)) {
      throw new Error("Provide an independent availability JSON and an unused output path. Commit SQL requires explicit authorization.");
    }
    const availability = JSON.parse(readFileSync(values.availability, "utf8"));
    const sql = buildPrivacyV14Sql({ ...configuration, availability, apply: values.apply, authorization: values.authorization });
    writeFileSync(resolve(values.out), sql, { flag: "wx" });
    console.log(values.apply ? "Commit SQL prepared offline. Nothing executed." : "Rollback-only SQL prepared offline. Nothing executed.");
  }
}
