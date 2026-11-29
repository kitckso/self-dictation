/**
 * The font stack for Chinese dictation content.
 *
 * Free HK Kai is bundled (see styles.css), so it works on devices that cannot
 * install fonts. It comes first so Chinese always takes it; the rest are
 * fallbacks for a glyph the 4700-character font does not cover.
 */
export const HAN_FONT =
  '"Free HK Kai 4700", "Free HK Kai", "Noto Sans HK", "PingFang HK", sans-serif';