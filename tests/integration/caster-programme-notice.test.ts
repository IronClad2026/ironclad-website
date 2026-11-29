import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import release from "@/content/legal-privacy-v1.4-release.json";
import { CASTER_PROGRAMME_NOTICE_PATH, casterProgrammeNoticeLabel } from "@/lib/caster/programme-notice";
import { SUPPORTED_LOCALES } from "@/lib/i18n/config";

const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

describe("approved Caster programme notice", () => {
  it("serves the dated approved wording and immutable Privacy 1.4 download", () => {
    expect(CASTER_PROGRAMME_NOTICE_PATH).toBe(release.finalNotice.publicPath);
    const source = readFileSync("content/caster-programme-notice-v1.4.md", "utf8").replaceAll("\r\n", "\n");
    const html = readFileSync(`public${CASTER_PROGRAMME_NOTICE_PATH}`, "utf8").replaceAll("\r\n", "\n");
    expect(digest(source)).toBe(release.finalNotice.sha256);
    expect(digest(html)).toBe(release.finalNotice.publicHtmlSha256);
    expect(digest(readFileSync(`public${release.finalPrivacy.publicPath}`))).toBe(release.finalPrivacy.sha256);
    const approved = source.trim().split(/\n\n+/).map(line => line.replace(/^# /, "").replaceAll("**", ""));
    const paragraphs = Array.from(html.matchAll(/<(?:h1|p)>(.*?)<\/(?:h1|p)>/g), match =>
      match[1].replaceAll(/<\/?strong>/g, "").replaceAll("&amp;", "&"));
    expect(paragraphs.slice(0, -1)).toEqual(approved);
    expect(paragraphs.at(-1)).toBe(`<a href="${release.finalPrivacy.publicPath}">Privacy Policy 1.4 (PDF)</a>`);
    expect(html).not.toMatch(/<script|invitation-token|__clerk/);
  });

  it("provides a stable token-free notice link and a label for each onboarding locale", () => {
    expect(CASTER_PROGRAMME_NOTICE_PATH).not.toMatch(/[?#]/);
    expect(SUPPORTED_LOCALES.map(casterProgrammeNoticeLabel).every(Boolean)).toBe(true);
  });
});
