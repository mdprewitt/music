/**
 * Hit-once chords: a chord in single angle brackets (`<G>`, `<[Bb7]>`) means
 * "hit that chord once". Charts write it both ways; the bare form would reach
 * the parser as lyric text, so before parsing we add the square brackets to
 * make the chord a real chord (shown above the line, transposed with the key,
 * clickable for its diagram). The angle brackets stay as lyric text.
 *
 * Directive (`{…}`) and comment (`#`) lines and tab blocks are left alone.
 */
const BARE_HIT_ONCE = /<([A-G][#b]?(?:m|maj|min|dim|aug|sus|add)?\d*)>/g
const TAB_START = /^\s*\{\s*(?:sot|start_of_tab)\b/i
const TAB_END = /^\s*\{\s*(?:eot|end_of_tab)\b/i

export function bracketHitOnceChords(text: string): string {
  let inTab = false
  return text
    .split('\n')
    .map((line) => {
      if (TAB_START.test(line)) inTab = true
      else if (TAB_END.test(line)) inTab = false
      const trimmed = line.trimStart()
      if (inTab || trimmed.startsWith('{') || trimmed.startsWith('#')) return line
      return line.replace(BARE_HIT_ONCE, '<[$1]>')
    })
    .join('\n')
}
