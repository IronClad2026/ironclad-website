import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/content/legal-document-delivery.json";
import { resolveLegalDocumentDownloadUrl } from "@/lib/legal-document-delivery";
import type { RegistrationDocumentKind } from "@/lib/legal-document-types";

describe("verified legal PDF delivery", () => {
  it("binds governing PDF delivery and preserved advance PDFs to exact bytes", () => {
    expect(manifest.documents).toHaveLength(13);
    expect(new Set(manifest.documents.map((document) => `${document.kind}:${document.version}`)).size).toBe(13);
    const archivedAdvancePdfs = {
      "ironclad-privacy-policy-v1.4.pdf": "ea954d5cc1d488524fd1cb67d3a7e691d1f50273e60d6412be4eb5956fc5e5f2",
      "ironclad-privacy-policy-december-seven-v1.4.pdf": "88384e7c2bc303138176509f19679b24c4802e85bdd5cf67347c8e8c1e0b1ac5",
    };
    const governingPdfs = manifest.documents.map((document) => document.publicPath.split("/").at(-1));
    expect([...governingPdfs, ...Object.keys(archivedAdvancePdfs)].sort()).toEqual(
      readdirSync("public/documents-rules-ppa").filter((name) => name.endsWith(".pdf")).sort(),
    );
    for (const [filename, sha256] of Object.entries(archivedAdvancePdfs)) {
      const archivedBytes = readFileSync(resolve("public/documents-rules-ppa", filename));
      expect(createHash("sha256").update(archivedBytes).digest("hex")).toBe(sha256);
    }
    for (const document of manifest.documents) {
      const bytes = readFileSync(resolve("public", `.${document.publicPath}`));
      expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(document.sha256);
      expect(resolveLegalDocumentDownloadUrl({ ...document, kind: document.kind as RegistrationDocumentKind })).toBe(document.publicPath);
    }
  });

  it("fails closed for unknown versions, mismatched hashes and mismatched kinds", () => {
    const document = { ...manifest.documents[0], kind: "rulebook" as const };
    expect(resolveLegalDocumentDownloadUrl({ ...document, version: "99.0" })).toBeNull();
    expect(resolveLegalDocumentDownloadUrl({ ...document, sha256: "a".repeat(64) })).toBeNull();
    expect(resolveLegalDocumentDownloadUrl({ ...document, sha256: document.sha256.toUpperCase() })).toBeNull();
    expect(resolveLegalDocumentDownloadUrl({ ...document, kind: "ppa" })).toBeNull();
    expect(resolveLegalDocumentDownloadUrl({ ...document, version: "3.0/../../other" })).toBeNull();
  });
});
