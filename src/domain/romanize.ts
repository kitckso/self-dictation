import { pinyin } from "pinyin-pro";

/**
 * The Pinyin shown under a Mandarin Chunk while dictating.
 *
 * This is the Overlay from GLOSSARY.md: a reading aid for Mandarin, always
 * drawn rather than hidden behind a switch. Hanyu Pinyin with tone marks, so
 * the person can see the reading of what they heard.
 */
export function pinyinOf(text: string): string {
  return pinyin(text, { toneType: "symbol" });
}