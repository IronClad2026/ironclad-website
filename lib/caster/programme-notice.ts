import { resolveLocale, type Locale } from "@/lib/i18n/config";

export const CASTER_PROGRAMME_NOTICE_PATH = "/documents-rules-ppa/ironclad-caster-programme-notice-december-seven-v1.4.html";

const labels: Record<Locale, string> = {
  en: "Caster Programme notice",
  fr: "Notice du programme de casters",
  es: "Aviso del Programa de Casters",
  it: "Informativa sul programma Caster",
  "pt-BR": "Aviso do Programa de Casters",
  ko: "캐스터 프로그램 안내",
  ru: "Уведомление о программе комментаторов",
  "zh-CN": "解说员计划说明",
};

export function casterProgrammeNoticeLabel(locale: string) {
  return labels[resolveLocale(locale)];
}
