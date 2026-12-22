import { parse } from 'node-html-parser'

const IMAGE_ZOOM_EXCLUDED_TAGS = new Set(['a', 'button'])
const RAW_TAG_TOKEN_RE = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<(\/)?([a-z][\w:-]*)(?=\s|\/?>)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi
const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
])

function splitClasses(value) {
  if (Array.isArray(value)) {
    return value.flatMap(item => (typeof item === 'string' ? item.split(/\s+/) : [])).filter(Boolean)
  }
  if (typeof value === 'string') {
    return value.split(/\s+/).filter(Boolean)
  }
  return []
}

function getHastClasses(properties) {
  if (!properties) {
    return []
  }
  return [
    ...splitClasses(properties.className),
    ...splitClasses(properties.class),
  ]
}

function getMdxJsxClasses(attributes) {
  if (!Array.isArray(attributes)) {
    return []
  }

  const classes = []
  for (const attr of attributes) {
    if (attr?.type !== 'mdxJsxAttribute') {
      continue
    }
    if (attr.name !== 'class' && attr.name !== 'className') {
      continue
    }
    if (typeof attr.value === 'string') {
      classes.push(...splitClasses(attr.value))
    }
    else if (
      attr.value?.type === 'mdxJsxAttributeValueExpression'
      && typeof attr.value.value === 'string'
    ) {
      for (const match of attr.value.value.matchAll(/['"`]([^'"`]+)['"`]/g)) {
        classes.push(...splitClasses(match[1]))
      }
    }
  }
  return classes
}

function hasClass(classes, target) {
  return classes.includes(target)
}

function parseRawClassAttribute(attrSource) {
  if (!attrSource || !/\bclass\s*=/i.test(attrSource)) {
    return []
  }
  const match = attrSource.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i)
  if (!match) {
    return []
  }
  return splitClasses(match[1] ?? match[2] ?? match[3] ?? '')
}

/**
 * Update a sibling-scoped stack of unclosed raw HTML tags so split raw wrappers
 * like `<div class="no-heti">\n\n![img](x.png)\n\n</div>` or `<a href="...">![img](x.png)</a>`
 * accurately exclude descendant Markdown/HAST `<img>` elements from image zoom.
 */
function updateRawTagStack(rawHtml, stack) {
  RAW_TAG_TOKEN_RE.lastIndex = 0
  let match = RAW_TAG_TOKEN_RE.exec(rawHtml)
  while (match !== null) {
    const [, isClosing, rawTagName, attrSource = ''] = match
    const isSelfClosing = attrSource.trimEnd().endsWith('/')
    if (rawTagName) {
      const tagName = rawTagName.toLowerCase()
      if (isClosing) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].tagName === tagName) {
            stack.splice(i, 1)
            break
          }
        }
      }
      else if (!isSelfClosing && !VOID_HTML_TAGS.has(tagName)) {
        const classes = parseRawClassAttribute(attrSource)
        const excludesImg = IMAGE_ZOOM_EXCLUDED_TAGS.has(tagName) || hasClass(classes, 'no-heti')
        stack.push({ tagName, excludesImg })
      }
    }
    match = RAW_TAG_TOKEN_RE.exec(rawHtml)
  }
}

export function rehypeWidgetFeatures() {
  return (tree, file) => {
    const flags = {
      hasCodeCopy: false,
      hasGithubCard: false,
      hasMediaEmbed: false,
      hasImageZoom: false,
    }

    const allDetected = () =>
      flags.hasCodeCopy && flags.hasGithubCard && flags.hasMediaEmbed && flags.hasImageZoom

    function inspectElement(tagName, classes, inExcludedImgContext) {
      if (hasClass(classes, 'code-copy-button')) {
        flags.hasCodeCopy = true
      }
      if (hasClass(classes, 'gc-container')) {
        flags.hasGithubCard = true
      }
      if (
        (tagName === 'pre' && hasClass(classes, 'mermaid'))
        || tagName === 'lite-youtube'
        || hasClass(classes, 'twitter-tweet')
        || hasClass(classes, 'gallery-container')
      ) {
        flags.hasMediaEmbed = true
      }

      const excludesImg = inExcludedImgContext
        || IMAGE_ZOOM_EXCLUDED_TAGS.has(tagName)
        || hasClass(classes, 'no-heti')

      if (tagName === 'img' && !excludesImg) {
        flags.hasImageZoom = true
      }

      return excludesImg
    }

    function inspectRawHtml(rawHtml, inExcludedImgContext) {
      if (!rawHtml || !rawHtml.includes('<')) {
        return
      }

      const root = parse(rawHtml, {
        comment: false,
        blockTextElements: {
          script: true,
          noscript: false,
          style: true,
          pre: false,
        },
      })

      if (!flags.hasCodeCopy && root.querySelector('.code-copy-button')) {
        flags.hasCodeCopy = true
      }
      if (!flags.hasGithubCard && root.querySelector('.gc-container')) {
        flags.hasGithubCard = true
      }
      if (
        !flags.hasMediaEmbed
        && root.querySelector('pre.mermaid, lite-youtube, .twitter-tweet, .gallery-container')
      ) {
        flags.hasMediaEmbed = true
      }
      if (!flags.hasImageZoom && !inExcludedImgContext) {
        const imgs = root.querySelectorAll('img')
        for (const img of imgs) {
          if (!img.closest('a, button, .no-heti')) {
            flags.hasImageZoom = true
            break
          }
        }
      }
    }

    function walkChildren(children, inExcludedImgContext) {
      if (!Array.isArray(children) || children.length === 0 || allDetected()) {
        return
      }

      const rawTagStack = []

      for (const child of children) {
        if (allDetected()) {
          return
        }

        const effectiveExcluded = inExcludedImgContext || rawTagStack.some(entry => entry.excludesImg)

        if (child.type === 'raw' && typeof child.value === 'string') {
          inspectRawHtml(child.value, effectiveExcluded)
          updateRawTagStack(child.value, rawTagStack)
          continue
        }

        walkNode(child, effectiveExcluded)
      }
    }

    function walkNode(node, inExcludedImgContext) {
      if (!node || allDetected()) {
        return
      }

      if (node.type === 'element') {
        const tagName = typeof node.tagName === 'string' ? node.tagName.toLowerCase() : ''
        const classes = getHastClasses(node.properties)
        const nextExcluded = inspectElement(tagName, classes, inExcludedImgContext)
        walkChildren(node.children, nextExcluded)
        return
      }

      if (node.type === 'mdxJsxFlowElement' || node.type === 'mdxJsxTextElement') {
        const tagName = typeof node.name === 'string' ? node.name.toLowerCase() : ''
        const classes = getMdxJsxClasses(node.attributes)
        const nextExcluded = inspectElement(tagName, classes, inExcludedImgContext)
        walkChildren(node.children, nextExcluded)
        return
      }

      if (node.type === 'raw' && typeof node.value === 'string') {
        inspectRawHtml(node.value, inExcludedImgContext)
        return
      }

      if (Array.isArray(node.children)) {
        walkChildren(node.children, inExcludedImgContext)
      }
    }

    walkNode(tree, false)

    file.data ??= {}
    file.data.astro ??= {}
    file.data.astro.frontmatter ??= {}
    const frontmatter = file.data.astro.frontmatter

    for (const [key, detected] of Object.entries(flags)) {
      if (typeof frontmatter[key] !== 'boolean') {
        frontmatter[key] = detected
      }
    }
  }
}
