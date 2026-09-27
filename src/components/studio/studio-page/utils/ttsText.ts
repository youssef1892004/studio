/**
 * Strips everything that is not an Arabic letter/digit/diacritic, a Latin letter/digit,
 * whitespace or one of the Arabic punctuation marks («،» «.» «؟») before sending text to TTS.
 */
export function sanitizeTtsText(text: string): string {
  return text.replace(
    /[^\u0621-\u064A\u0660-\u0669\u064B-\u0652a-zA-Z0-9\s،.؟]/g,
    "",
  );
}
