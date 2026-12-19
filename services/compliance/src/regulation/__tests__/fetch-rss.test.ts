import { normalizeFeedForHash, parseRssItems } from '../fetch-rss'

describe('parseRssItems', () => {
  it('parses basic RSS items', () => {
    const xml = `<?xml version="1.0"?>
    <rss><channel>
      <item>
        <title><![CDATA[Test Title]]></title>
        <link>https://example.com/a</link>
        <pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate>
      </item>
      <item>
        <title>Second</title>
        <link>https://example.com/b</link>
      </item>
    </channel></rss>`
    const items = parseRssItems(xml)
    expect(items).toHaveLength(2)
    expect(items[0]?.title).toBe('Test Title')
    expect(items[0]?.link).toBe('https://example.com/a')
  })

  it('parses Atom <entry> feeds with href links and updated dates', () => {
    const atom = `<?xml version="1.0" encoding="utf-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <title>NCAA Transfer Portal Window Update</title>
        <link rel="alternate" href="https://www.ncaa.org/atom/entry-1" />
        <updated>2026-12-19T12:00:00Z</updated>
      </entry>
    </feed>`
    const items = parseRssItems(atom)
    expect(items).toHaveLength(1)
    expect(items[0]?.title).toBe('NCAA Transfer Portal Window Update')
    expect(items[0]?.link).toBe('https://www.ncaa.org/atom/entry-1')
    expect(items[0]?.pubDate).toBe('2026-12-19T12:00:00Z')
  })
})

describe('normalizeFeedForHash', () => {
  it('sorts lines for stable hashing', () => {
    const a = normalizeFeedForHash([
      { title: 'b', link: '2', pubDate: '' },
      { title: 'a', link: '1', pubDate: '' },
    ])
    const b = normalizeFeedForHash([
      { title: 'a', link: '1', pubDate: '' },
      { title: 'b', link: '2', pubDate: '' },
    ])
    expect(a).toBe(b)
  })
})
