import type { Language } from '../src/i18n/config.ts'
import type { FeedPostLike } from '../src/utils/feed-helpers.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getLatestFeedDate, injectAtomXmlLang } from '../src/utils/feed-helpers.ts'

function makePost(published: string, updated?: string): FeedPostLike {
  return {
    data: {
      published: new Date(published),
      ...(updated ? { updated: new Date(updated) } : {}),
    },
  }
}

test('getLatestFeedDate picks the newest updated ?? published date across all posts', () => {
  const posts: FeedPostLike[] = [
    makePost('2026-10-16T00:00:00Z'),
    makePost('2025-02-01T00:00:00Z', '2026-11-05T12:30:00Z'),
    makePost('2026-08-20T00:00:00Z', '2026-09-01T00:00:00Z'),
  ]

  const latest = getLatestFeedDate(posts)
  assert.equal(latest.toISOString(), '2026-11-05T12:30:00.000Z')
})

test('getLatestFeedDate uses published when posts do not specify updated', () => {
  const posts: FeedPostLike[] = [
    { data: { published: '2026-08-20T00:00:00Z' } },
    { data: { published: new Date('2026-10-16T00:00:00Z') } },
    { data: { published: '2024-01-01T00:00:00Z' } },
  ]

  const latest = getLatestFeedDate(posts)
  assert.equal(latest.toISOString(), '2026-10-16T00:00:00.000Z')
})

test('getLatestFeedDate falls back to current date when posts list is empty', () => {
  const fixedFallback = new Date('2026-12-20T00:00:00Z')
  assert.equal(getLatestFeedDate([], () => fixedFallback).toISOString(), fixedFallback.toISOString())

  const before = Date.now()
  const result = getLatestFeedDate([])
  const after = Date.now()
  assert.ok(result instanceof Date)
  assert.ok(result.valueOf() >= before && result.valueOf() <= after)
})

test('injectAtomXmlLang adds canonical BCP-47 xml:lang to root Atom feed element', () => {
  const baseAtom = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    '  <id>https://zhenjia.dev/</id>',
    '  <title>Test</title>',
    '</feed>',
  ].join('\n')

  const cases: Array<[Language, string]> = [
    ['zh', 'zh'],
    ['en', 'en'],
    ['ja', 'ja'],
    ['zh-tw', 'zh-TW'],
  ]

  for (const [lang, expected] of cases) {
    const xml = injectAtomXmlLang(baseAtom, lang)
    assert.match(xml, new RegExp(`<feed xmlns="http://www\\.w3\\.org/2005/Atom" xml:lang="${expected}">`))
    assert.equal(xml.match(/xml:lang=/g)?.length, 1)
  }
})

test('injectAtomXmlLang replaces an existing xml:lang attribute without duplicating it', () => {
  const existing = '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en"><id>https://zhenjia.dev/</id></feed>'
  const updated = injectAtomXmlLang(existing, 'zh-tw')
  assert.equal(
    updated,
    '<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="zh-TW"><id>https://zhenjia.dev/</id></feed>',
  )
})
