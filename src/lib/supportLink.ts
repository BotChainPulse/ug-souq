// Recover only known support URLs with accidental trailing punctuation/encoding artifacts.
// Never decode arbitrary routes into privileged destinations.
export function isMalformedSupportPath(pathname: string): boolean {
  try {
    return /^\/support[\uFFFD\u200B\uFEFF.!?,;:\u2026]+\/?$/i.test(decodeURIComponent(pathname))
  } catch {
    return false
  }
}
