import { describe, it, expect } from 'vitest'
import { ChordProParser, HtmlDivFormatter } from 'chordsheetjs'
import { insertCreditsHtml, pdfHeaderWithCredits, songCredits, writerAsMeta } from '../credits'

const parse = (s: string) => new ChordProParser().parse(writerAsMeta(s))

describe('songCredits', () => {
  it('reads artist, writer and lyricist in that order', () => {
    const song = parse(
      '{t: T}\n{lyricist: Bernie Taupin}\n{writer: Elton John}\n{artist: Elton John}\n[C]Hi',
    )
    expect(songCredits(song)).toEqual([
      { kind: 'artist', text: 'Elton John' },
      { kind: 'writer', text: 'Written by Elton John' },
      { kind: 'lyricist', text: 'Lyrics by Bernie Taupin' },
    ])
  })

  it('joins repeated directives and skips missing ones', () => {
    const song = parse('{t: T}\n{artist: A}\n{artist: B}\n[C]Hi')
    expect(songCredits(song)).toEqual([{ kind: 'artist', text: 'A, B' }])
  })
})

describe('writerAsMeta', () => {
  it('rewrites only a whole-line writer directive', () => {
    expect(writerAsMeta('{writer: X}\n{ Writer : Y }\nmy {writer: Z} text')).toBe(
      '{meta: writer X}\n{meta: writer Y}\nmy {writer: Z} text',
    )
  })
})

describe('insertCreditsHtml', () => {
  it('puts the credits between the headings and the body, escaped', () => {
    const song = parse('{t: T}\n{st: S}\n{artist: <AC/DC>}\n[C]Hi')
    const out = insertCreditsHtml(new HtmlDivFormatter().format(song), songCredits(song))
    expect(out).toMatch(
      /<h2 class="subtitle">S<\/h2><div class="credits"><p class="credit artist">&lt;AC\/DC&gt;<\/p><\/div><div class="chord-sheet"/,
    )
  })

  it('returns the html untouched when there are no credits', () => {
    expect(insertCreditsHtml('<h1>x</h1>', [])).toBe('<h1>x</h1>')
  })
})

describe('pdfHeaderWithCredits', () => {
  const header = {
    height: 60,
    content: [
      { type: 'text', template: '%{title}', position: { x: 'left', y: 15 } },
      {
        type: 'text',
        template: 'By %{artist} %{subtitle}',
        style: { size: 10 },
        position: { x: 'left', y: 38 },
      },
    ],
  }

  it('adds one writer/lyricist line under the artist line', () => {
    const out = pdfHeaderWithCredits(header, [
      { kind: 'artist', text: 'A' },
      { kind: 'writer', text: 'Written by W' },
      { kind: 'lyricist', text: 'Lyrics by L' },
    ])
    expect(out.content).toHaveLength(3)
    expect(out.content[2]).toEqual({
      type: 'text',
      value: 'Written by W · Lyrics by L',
      style: { size: 10 },
      position: { x: 'left', y: 48 },
    })
    expect(out.height).toBe(60)
  })

  it('leaves the header alone with only an artist', () => {
    expect(pdfHeaderWithCredits(header, [{ kind: 'artist', text: 'A' }])).toBe(header)
  })
})
