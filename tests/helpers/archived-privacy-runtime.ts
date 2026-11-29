import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

export function withArchivedPrivacy13Runtime<T>(run: (directory: string) => T): T {
  const directory = mkdtempSync(join(tmpdir(), "ironclad-privacy13-"));
  const read = (name: string) => readFileSync(name, "utf8");
  const write = (name: string, data: string | Buffer) => {
    const destination = join(directory, name);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, data);
  };
  try {
    const archived = "content/legal-history/production-privacy-v1.3";
    const deliveryBytes = read(`${archived}-delivery.json`);
    const delivery = JSON.parse(deliveryBytes) as { documents: {publicPath: string}[] };
    const corpus = JSON.parse(read("content/legal-corpus.json"));
    const privacy = JSON.parse(read(`${archived}.json`));
    corpus.documents = corpus.documents.map((document: {kind: string}) => document.kind === "privacy" ? privacy : document);
    const readinessName = "docs/p03-privacy-readiness.json";
    const readiness = JSON.parse(read(readinessName)) as { artifacts: {path: string}[] };
    const files = new Set([
      readinessName,
      ...readiness.artifacts.map(artifact => artifact.path),
      "content/production-four-division-legal-release.json",
      "content/legal-history/production-rulebook-ppa-v3.1-corpus.json",
      "docs/p03-retention-decision.json",
      ...delivery.documents.map(document => `public${document.publicPath}`),
    ]);
    const archivedAssertions = new Map([
      ["tests/unit/legal-p03-privacy-readiness.test.ts", "tests/fixtures/archived-privacy-runtime/privacy-v1.3-readiness-test.txt"],
      ["tests/unit/p03-release/privacy-readiness.test.ts", "tests/fixtures/archived-privacy-runtime/privacy-v1.3-readiness-gate-test.txt"],
    ]);
    for (const file of files) {
      if (file === "content/legal-document-delivery.json") continue;
      write(file, readFileSync(archivedAssertions.get(file) ?? file));
    }
    write("content/legal-document-delivery.json", deliveryBytes);
    write("content/legal-successor-release.json", read(`${archived}-transition.json`));
    write("content/legal-corpus.json", JSON.stringify(corpus));
    return run(directory);
  } finally {
    if (dirname(resolve(directory)) === resolve(tmpdir()) && basename(directory).startsWith("ironclad-privacy13-")) {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}
