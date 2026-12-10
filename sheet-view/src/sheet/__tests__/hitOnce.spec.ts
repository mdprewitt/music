import { describe, it, expect } from 'vitest'
import { ChordProParser } from 'chordsheetjs'
import { bracketHitOnceChords } from '../hitOnce'

describe('bracketHitOnceChords', () => {
  it('adds square brackets to a bare hit-once chord', () => {
    expect(bracketHitOnceChords('[Dm] / / / | <G>')).toBe('[Dm] / / / | <[G]>')
    expect(bracketHitOnceChords('<Bb7> <F#m> <Csus4>')).toBe('<[Bb7]> <[F#m]> <[Csus4]>')
  })

  it('leaves an already-bracketed hit-once chord as it is', () => {
    expect(bracketHitOnceChords('| <[Bb7]>')).toBe('| <[Bb7]>')
  })

  it('leaves real markup, directives, comments and tab blocks alone', () => {
    const src = ['<b>bold</b> <Br>', '{c: hit <G>}', '# <G>', '{sot}', 'A |--<G>--', '{eot}'].join(
      '\n',
    )
    expect(bracketHitOnceChords(src)).toBe(src)
  })

  it('makes the parser see a chord', () => {
    const song = new ChordProParser().parse(bracketHitOnceChords('| <Bb7>'))
    const chords = song.lines.flatMap((l) => l.items).map((i) => ('chords' in i ? i.chords : ''))
    expect(chords).toContain('Bb7')
  })
})
