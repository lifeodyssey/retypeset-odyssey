import { visit } from 'unist-util-visit'

const GITHUB_REPO_REGEX = /^[\w.-]+\/[\w.-]+$/
const YOUTUBE_ID_REGEX = /^[\w-]{11}$/
const BILIBILI_ID_REGEX = /^BV[A-Za-z0-9]{10}$/
const CODEPEN_SEGMENT_REGEX = /^[\w.-]+$/
const SPOTIFY_ID_REGEX = /^[a-z0-9]+$/i

const TWEET_ALLOWED_HOSTS = new Set([
  'twitter.com',
  'www.twitter.com',
  'x.com',
  'www.x.com',
])

const SPOTIFY_ALLOWED_TYPES = new Set([
  'track',
  'album',
  'playlist',
  'artist',
  'episode',
  'show',
])

const GITHUB_ICON_PATH = 'M12 1C5.9225 1 1 5.9225 1 12C1 16.8675 4.14875 20.9787 8.52125 22.4362C9.07125 22.5325 9.2775 22.2025 9.2775 21.9137C9.2775 21.6525 9.26375 20.7862 9.26375 19.865C6.5 20.3737 5.785 19.1912 5.565 18.5725C5.44125 18.2562 4.905 17.28 4.4375 17.0187C4.0525 16.8125 3.5025 16.3037 4.42375 16.29C5.29 16.2762 5.90875 17.0875 6.115 17.4175C7.105 19.0812 8.68625 18.6137 9.31875 18.325C9.415 17.61 9.70375 17.1287 10.02 16.8537C7.5725 16.5787 5.015 15.63 5.015 11.4225C5.015 10.2262 5.44125 9.23625 6.1425 8.46625C6.0325 8.19125 5.6475 7.06375 6.2525 5.55125C6.2525 5.55125 7.17375 5.2625 9.2775 6.67875C10.1575 6.43125 11.0925 6.3075 12.0275 6.3075C12.9625 6.3075 13.8975 6.43125 14.7775 6.67875C16.8813 5.24875 17.8025 5.55125 17.8025 5.55125C18.4075 7.06375 18.0225 8.19125 17.9125 8.46625C18.6138 9.23625 19.04 10.2125 19.04 11.4225C19.04 15.6437 16.4688 16.5787 14.0213 16.8537C14.42 17.1975 14.7638 17.8575 14.7638 18.8887C14.7638 20.36 14.75 21.5425 14.75 21.9137C14.75 22.2025 14.9563 22.5462 15.5063 22.4362C19.8513 20.9787 23 16.8537 23 12C23 5.9225 18.0775 1 12 1Z'
const STARS_ICON_PATH = 'M8 .25a.75.75 0 0 1 .673.418l1.882 3.815 4.21.612a.75.75 0 0 1 .416 1.279l-3.046 2.97.719 4.192a.751.751 0 0 1-1.088.791L8 12.347l-3.766 1.98a.75.75 0 0 1-1.088-.79l.72-4.194L.818 6.374a.75.75 0 0 1 .416-1.28l4.21-.611L7.327.668A.75.75 0 0 1 8 .25Zm0 2.445L6.615 5.5a.75.75 0 0 1-.564.41l-3.097.45 2.24 2.184a.75.75 0 0 1 .216.664l-.528 3.084 2.769-1.456a.75.75 0 0 1 .698 0l2.77 1.456-.53-3.084a.75.75 0 0 1 .216-.664l2.24-2.183-3.096-.45a.75.75 0 0 1-.564-.41L8 2.694Z'
const FORKS_ICON_PATH = 'M5 5.372v.878c0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75v-.878a2.25 2.25 0 1 1 1.5 0v.878a2.25 2.25 0 0 1-2.25 2.25h-1.5v2.128a2.251 2.251 0 1 1-1.5 0V8.5h-1.5A2.25 2.25 0 0 1 3.5 6.25v-.878a2.25 2.25 0 1 1 1.5 0ZM5 3.25a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Zm6.75.75a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm-3 8.75a.75.75 0 1 0-1.5 0 .75.75 0 0 0 1.5 0Z'
const LICENSE_ICON_PATH = 'M8.75.75V2h.985c.304 0 .603.08.867.231l1.29.736c.038.022.08.033.124.033h2.234a.75.75 0 0 1 0 1.5h-.427l2.111 4.692a.75.75 0 0 1-.154.838l-.53-.53.529.531-.001.002-.002.002-.006.006-.006.005-.01.01-.045.04c-.21.176-.441.327-.686.45C14.556 10.78 13.88 11 13 11a4.498 4.498 0 0 1-2.023-.454 3.544 3.544 0 0 1-.686-.45l-.045-.04-.016-.015-.006-.006-.004-.004v-.001a.75.75 0 0 1-.154-.838L12.178 4.5h-.162c-.305 0-.604-.079-.868-.231l-1.29-.736a.245.245 0 0 0-.124-.033H8.75V13h2.5a.75.75 0 0 1 0 1.5h-6.5a.75.75 0 0 1 0-1.5h2.5V3.5h-.984a.245.245 0 0 0-.124.033l-1.289.737c-.265.15-.564.23-.869.23h-.162l2.112 4.692a.75.75 0 0 1-.154.838l-.53-.53.529.531-.001.002-.002.002-.006.006-.016.015-.045.04c-.21.176-.441.327-.686.45C4.556 10.78 3.88 11 3 11a4.498 4.498 0 0 1-2.023-.454 3.544 3.544 0 0 1-.686-.45l-.045-.04-.016-.015-.006-.006-.004-.004v-.001a.75.75 0 0 1-.154-.838L2.178 4.5H1.75a.75.75 0 0 1 0-1.5h2.234a.249.249 0 0 0 .125-.033l1.288-.737c.265-.15.564-.23.869-.23h.984V.75a.75.75 0 0 1 1.5 0Zm2.945 8.477c.285.135.718.273 1.305.273s1.02-.138 1.305-.273L13 6.327Zm-10 0c.285.135.718.273 1.305.273s1.02-.138 1.305-.273L3 6.327Z'

function h(tagName, properties = {}, children = []) {
  return {
    type: 'element',
    tagName,
    properties,
    children,
  }
}

function text(value) {
  return {
    type: 'text',
    value,
  }
}

function svgIcon(className, size, d) {
  return h('svg', {
    className: [className],
    width: size,
    height: size,
    viewBox: `0 0 ${size} ${size}`,
    fill: 'currentColor',
    ariaHidden: 'true',
  }, [
    h('path', { d }),
  ])
}

function parseHttpsUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) {
      return null
    }
    return parsed
  }
  catch {
    return null
  }
}

function isSafePathSegment(segment, regex) {
  return segment !== '.' && segment !== '..' && regex.test(segment)
}

const embedHandlers = {
  // GitHub Repository Card
  github: (node) => {
    const repo = typeof node.attributes?.repo === 'string' ? node.attributes.repo : ''
    if (!repo) {
      console.warn(`Missing GitHub repository`)
      return false
    }

    const segments = repo.split('/')
    const [owner, name] = segments
    if (
      segments.length !== 2
      || !GITHUB_REPO_REGEX.test(repo)
      || owner === '.'
      || owner === '..'
      || name === '.'
      || name === '..'
    ) {
      console.warn(`Invalid GitHub repository format: "${repo}"`)
      return false
    }

    return {
      hName: 'a',
      hProperties: {
        href: `https://github.com/${repo}`,
        className: ['no-heti', 'gc-container'],
        target: '_blank',
        rel: ['noopener', 'noreferrer'],
        dataRepo: repo,
      },
      hChildren: [
        h('div', { className: ['gc-title-bar'] }, [
          h('div', {
            className: ['gc-owner-avatar'],
            style: 'background-size: cover; background-position: center;',
            ariaHidden: 'true',
          }),
          h('span', { className: ['gc-repo-title'] }, [
            h('span', {}, [
              text(owner),
              h('span', { className: ['gc-slash'], ariaHidden: 'true' }, [text('/')]),
              h('strong', {}, [text(name)]),
            ]),
          ]),
          svgIcon('gc-github-icon', 24, GITHUB_ICON_PATH),
        ]),
        h('p', { className: ['gc-repo-description'] }, [text('Loading repository data...')]),
        h('div', { className: ['gc-info-bar'] }, [
          svgIcon('gc-info-icon', 16, STARS_ICON_PATH),
          h('span', { className: ['sr-only'] }, [text(' Stars: ')]),
          h('span', { className: ['gc-stars-count'] }, [text('--')]),
          svgIcon('gc-info-icon', 16, FORKS_ICON_PATH),
          h('span', { className: ['sr-only'] }, [text(' Forks: ')]),
          h('span', { className: ['gc-forks-count'] }, [text('--')]),
          svgIcon('gc-info-icon', 16, LICENSE_ICON_PATH),
          h('span', { className: ['sr-only'] }, [text(' License: ')]),
          h('span', { className: ['gc-license-info'] }, [text('--')]),
        ]),
      ],
    }
  },

  // Youtube
  youtube: (node) => {
    const videoId = typeof node.attributes?.id === 'string' ? node.attributes.id : ''
    if (!videoId) {
      console.warn(`Missing YouTube video ID`)
      return false
    }

    if (!YOUTUBE_ID_REGEX.test(videoId)) {
      console.warn(`Invalid YouTube video ID: "${videoId}"`)
      return false
    }

    return {
      hName: 'figure',
      hProperties: {},
      hChildren: [
        h('lite-youtube', { videoid: videoId }),
      ],
    }
  },

  // Bilibili
  bilibili: (node) => {
    const bvid = typeof node.attributes?.id === 'string' ? node.attributes.id : ''
    if (!bvid) {
      console.warn(`Missing Bilibili video ID`)
      return false
    }

    if (!BILIBILI_ID_REGEX.test(bvid)) {
      console.warn(`Invalid Bilibili video ID: "${bvid}"`)
      return false
    }

    return {
      hName: 'figure',
      hProperties: {},
      hChildren: [
        h('iframe', {
          className: ['bilibili-player'],
          src: `//player.bilibili.com/player.html?isOutside=true&bvid=${bvid}&p=1&autoplay=0&muted=0`,
          title: 'Bilibili video player',
          allowFullScreen: true,
          loading: 'lazy',
        }),
      ],
    }
  },

  // Tweet Card
  tweet: (node) => {
    const url = typeof node.attributes?.url === 'string' ? node.attributes.url : ''
    if (!url) {
      console.warn(`Missing Tweet URL`)
      return false
    }

    const parsed = parseHttpsUrl(url)
    if (!parsed || !TWEET_ALLOWED_HOSTS.has(parsed.hostname)) {
      console.warn(`Invalid Tweet URL: "${url}"`)
      return false
    }

    parsed.hostname = 'twitter.com'
    const tweetUrl = parsed.toString()

    return {
      hName: 'figure',
      hProperties: {},
      hChildren: [
        h('blockquote', { className: ['twitter-tweet'], dataDnt: 'true' }, [
          h('a', { href: tweetUrl }, [text(`View post on X (${tweetUrl})`)]),
        ]),
      ],
    }
  },

  // CodePen
  codepen: (node) => {
    const url = typeof node.attributes?.url === 'string' ? node.attributes.url : ''
    if (!url) {
      console.warn(`Missing CodePen URL`)
      return false
    }

    const parsed = parseHttpsUrl(url)
    if (!parsed || parsed.hostname !== 'codepen.io') {
      console.warn(`Invalid CodePen URL: ${url}`)
      return false
    }

    const match = parsed.pathname.match(/^\/([^/]+)\/pen\/([^/]+)\/?$/)
    if (!match) {
      console.warn(`Invalid CodePen URL: ${url}`)
      return false
    }

    const [, user, slug] = match
    if (!isSafePathSegment(user, CODEPEN_SEGMENT_REGEX) || !isSafePathSegment(slug, CODEPEN_SEGMENT_REGEX)) {
      console.warn(`Invalid CodePen URL: ${url}`)
      return false
    }

    return {
      hName: 'figure',
      hProperties: {},
      hChildren: [
        h('iframe', {
          className: ['codepen-embed'],
          src: `https://codepen.io/${user}/embed/${slug}?default-tab=result`,
          title: 'CodePen Embed',
          loading: 'lazy',
        }),
      ],
    }
  },

  // Spotify
  spotify: (node) => {
    const url = typeof node.attributes?.url === 'string' ? node.attributes.url : ''
    if (!url) {
      console.warn(`Missing Spotify URL`)
      return false
    }

    const parsed = parseHttpsUrl(url)
    if (!parsed || parsed.hostname !== 'open.spotify.com') {
      console.warn(`Invalid Spotify URL: ${url}`)
      return false
    }

    const match = parsed.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/)
    if (!match) {
      console.warn(`Invalid Spotify URL: ${url}`)
      return false
    }

    const [, type, id] = match
    if (!SPOTIFY_ALLOWED_TYPES.has(type) || !SPOTIFY_ID_REGEX.test(id)) {
      console.warn(`Invalid Spotify URL: ${url}`)
      return false
    }

    const height = ['track', 'episode', 'show'].includes(type) ? 152 : 352

    return {
      hName: 'figure',
      hProperties: {},
      hChildren: [
        h('iframe', {
          className: ['spotify-embed'],
          src: `https://open.spotify.com/embed/${type}/${id}`,
          title: 'Spotify Embed',
          height,
          allow: 'autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture',
          loading: 'lazy',
        }),
      ],
    }
  },
}

export function remarkLeafDirectives() {
  return (tree) => {
    visit(tree, 'leafDirective', (node) => {
      if (!Object.hasOwn(embedHandlers, node.name)) {
        return
      }

      const handler = embedHandlers[node.name]
      const hastNode = handler(node)
      if (!hastNode) {
        return
      }

      node.data ??= {}
      node.data.hName = hastNode.hName
      node.data.hProperties = hastNode.hProperties
      node.data.hChildren = hastNode.hChildren
    })
  }
}
