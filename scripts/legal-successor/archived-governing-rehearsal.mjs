// Synthetic replay only. The ordinary historical publisher must still refuse
// the Privacy 1.4 runtime corpus. Never use this adapter for a hosted operation.
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { buildProductionLegalSql, validateLegalArtifacts } from "../consolidated-legal/publication.mjs";

function withGoverningFixture(run) {
  const repository = process.cwd();
  const read = (file) => readFileSync(join(repository, file), "utf8");
  const archive = "content/legal-history/production-privacy-v1.3";
  const corpusPath = "content/legal-corpus.json";
  const corpus = JSON.parse(read(corpusPath));
  const privacyIndex = corpus.documents.findIndex(({ kind }) => kind === "privacy");
  if (privacyIndex < 0 || corpus.documents[privacyIndex].version !== "1.4") {
    throw new Error("A dated successor corpus is required for the historical rehearsal adapter.");
  }
  corpus.documents[privacyIndex] = JSON.parse(read(archive + ".json"));
  const delivery = read(archive + "-delivery.json");
  const fixture = mkdtempSync(join(resolve(tmpdir()), "ironclad-governing-rehearsal-"));
  const write = (file, data) => {
    const destination = join(fixture, file);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, data);
  };
  try {
    write(corpusPath, JSON.stringify(corpus));
    write("content/legal-document-delivery.json", delivery);
    for (const file of [
      "content/production-four-division-legal-release.json",
      "content/legal-history/production-rulebook-ppa-v3.1-corpus.json",
    ]) write(file, read(file));
    for (const { publicPath } of JSON.parse(delivery).documents) {
      if (!/^\/documents-rules-ppa\/ironclad-[a-z-]+-v\d+\.\d+\.pdf$/.test(publicPath)) {
        throw new Error("Invalid historical PDF fixture path.");
      }
      const file = "public" + publicPath;
      const target = join(fixture, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(repository, file), target);
    }
    return run(fixture);
  } finally {
    if (dirname(fixture) === resolve(tmpdir())) rmSync(fixture, { force: true, recursive: true });
  }
}

export function validateArchivedGoverningFixture() {
  return withGoverningFixture(validateLegalArtifacts);
}

export function buildArchivedGoverningFixtureSql(options) {
  return withGoverningFixture((fixture) => {
    const repository = process.cwd();
    process.chdir(fixture);
    try { return buildProductionLegalSql(options); }
    finally { process.chdir(repository); }
  });
}
