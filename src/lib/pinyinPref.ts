/**
 * Whether a Mandarin Run shows the Pinyin under each Chunk.
 *
 * A small preference kept in localStorage, like voice control: it has to be
 * known before the first Chunk is drawn, and losing it only costs the reading
 * aid. It is on by default — the person can switch it off.
 */
const PINYIN_KEY = "self-dictation.pinyin";

export function readPinyin(): boolean {
  try {
    return window.localStorage.getItem(PINYIN_KEY) !== "off";
  } catch {
    // Private browsing can refuse storage. Showing the aid is the default, so
    // it is also the safe answer when the preference cannot be read.
    return true;
  }
}

export function storePinyin(enabled: boolean): void {
  try {
    window.localStorage.setItem(PINYIN_KEY, enabled ? "on" : "off");
  } catch {
    // The switch still works for this visit; only remembering it failed.
  }
}