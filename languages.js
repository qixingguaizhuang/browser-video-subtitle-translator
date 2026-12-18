export const languages = {
  en: { label: "English", nllb: "eng_Latn", whisper: ["english", "en"] },
  zh: { label: "Chinese (Simplified)", nllb: "zho_Hans", whisper: ["chinese", "zh", "zh-cn"] },
  ja: { label: "Japanese", nllb: "jpn_Jpan", whisper: ["japanese", "ja"] },
  ko: { label: "Korean", nllb: "kor_Hang", whisper: ["korean", "ko"] },
  es: { label: "Spanish", nllb: "spa_Latn", whisper: ["spanish", "es"] },
  fr: { label: "French", nllb: "fra_Latn", whisper: ["french", "fr"] },
  de: { label: "German", nllb: "deu_Latn", whisper: ["german", "de"] },
  it: { label: "Italian", nllb: "ita_Latn", whisper: ["italian", "it"] },
  pt: { label: "Portuguese", nllb: "por_Latn", whisper: ["portuguese", "pt"] },
  ru: { label: "Russian", nllb: "rus_Cyrl", whisper: ["russian", "ru"] },
  ar: { label: "Arabic", nllb: "arb_Arab", whisper: ["arabic", "ar"] },
  hi: { label: "Hindi", nllb: "hin_Deva", whisper: ["hindi", "hi"] },
  id: { label: "Indonesian", nllb: "ind_Latn", whisper: ["indonesian", "id"] },
  vi: { label: "Vietnamese", nllb: "vie_Latn", whisper: ["vietnamese", "vi"] },
  th: { label: "Thai", nllb: "tha_Thai", whisper: ["thai", "th"] }
};

export function detectNllbSource(language) {
  const normalized = language?.toLowerCase().replaceAll("_", "-");
  if (!normalized) return undefined;
  return Object.values(languages).find(({ whisper }) =>
    whisper.some((alias) => alias === normalized)
  )?.nllb;
}
