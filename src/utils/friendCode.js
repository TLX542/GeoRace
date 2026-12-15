/** "K7PQ2MXA" -> "K7PQ-2MXA" (easier to read out and copy). */
export function formatFriendCode(code) {
  return code ? `${code.slice(0, 4)}-${code.slice(4)}` : '';
}
