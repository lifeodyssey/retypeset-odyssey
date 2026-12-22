import { parse } from 'node-html-parser'
import { visit } from 'unist-util-visit'
import { createImageDimensionsResolver } from '../utils/image-dimensions.mjs'

const RAW_HTML_TOKEN_RE = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi

function hasAttribute(attributes, attrName) {
  const target = attrName.toLowerCase()
  return Object.entries(attributes).some(
    ([key, value]) => key.toLowerCase() === target && value !== undefined && value !== null && value !== '',
  )
}

function getAttribute(attributes, attrName) {
  const target = attrName.toLowerCase()
  for (const [key, value] of Object.entries(attributes)) {
    if (key.toLowerCase() === target && value !== undefined && value !== null && value !== '') {
      return value
    }
  }
  return undefined
}

function parsePositiveNumber(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : null
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
      return null
    }
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
  }
  return null
}

function computeInjectedDimensions(attributes, resolved) {
  const existingWidth = getAttribute(attributes, 'width')
  const existingHeight = getAttribute(attributes, 'height')

  if (existingWidth !== undefined && existingHeight !== undefined) {
    return null
  }

  if (existingWidth === undefined && existingHeight === undefined) {
    return { width: resolved.width, height: resolved.height }
  }

  if (existingWidth !== undefined) {
    const parsedWidth = parsePositiveNumber(existingWidth)
    const height = parsedWidth !== null
      ? Math.max(1, Math.round(parsedWidth * (resolved.height / resolved.width)))
      : resolved.height
    return { height }
  }

  const parsedHeight = parsePositiveNumber(existingHeight)
  const width = parsedHeight !== null
    ? Math.max(1, Math.round(parsedHeight * (resolved.width / resolved.height)))
    : resolved.width
  return { width }
}

function collectRawHtmlImageSrcs(rawHtml, srcs) {
  if (!/<img\b/i.test(rawHtml)) {
    return false
  }
  let hasMissing = false
  rawHtml.replace(RAW_HTML_TOKEN_RE, (token) => {
    if (!/^<img\b/i.test(token)) {
      return token
    }
    const img = parse(token).querySelector('img')
    if (!img) {
      return token
    }
    if (hasAttribute(img.attributes, 'width') && hasAttribute(img.attributes, 'height')) {
      return token
    }
    const src = getAttribute(img.attributes, 'src')
    if (typeof src === 'string' && src.trim() !== '') {
      srcs.add(src)
      hasMissing = true
    }
    return token
  })
  return hasMissing
}

function applyRawHtmlDimensions(rawHtml, resolvedBySrc) {
  if (!/<img\b/i.test(rawHtml)) {
    return rawHtml
  }
  return rawHtml.replace(RAW_HTML_TOKEN_RE, (token) => {
    if (!/^<img\b/i.test(token)) {
      return token
    }
    const img = parse(token).querySelector('img')
    if (!img) {
      return token
    }
    if (hasAttribute(img.attributes, 'width') && hasAttribute(img.attributes, 'height')) {
      return token
    }
    const src = getAttribute(img.attributes, 'src')
    if (typeof src !== 'string') {
      return token
    }
    const resolved = resolvedBySrc.get(src)
    if (!resolved) {
      return token
    }
    const injected = computeInjectedDimensions(img.attributes, resolved)
    if (!injected) {
      return token
    }
    if (injected.width !== undefined) {
      img.setAttribute('width', String(injected.width))
    }
    if (injected.height !== undefined) {
      img.setAttribute('height', String(injected.height))
    }
    return img.toString()
  })
}

function applyImageLoadingAttributes(imgNode, isLeadImage) {
  imgNode.properties ??= {}
  const properties = imgNode.properties

  if (!hasAttribute(properties, 'loading')) {
    properties.loading = isLeadImage ? 'eager' : 'lazy'
  }

  if (isLeadImage && !hasAttribute(properties, 'fetchpriority')) {
    properties.fetchpriority = 'high'
  }

  if (!hasAttribute(properties, 'decoding')) {
    properties.decoding = 'async'
  }
}

function applyRawHtmlImageAttributes(rawHtml, getNextIsLeadImage) {
  if (!/<img\b/i.test(rawHtml)) {
    return rawHtml
  }

  return rawHtml.replace(RAW_HTML_TOKEN_RE, (token) => {
    if (!/^<img\b/i.test(token)) {
      return token
    }

    const isLeadImage = getNextIsLeadImage()
    const img = parse(token).querySelector('img')
    if (!img) {
      return token
    }

    if (!hasAttribute(img.attributes, 'loading')) {
      img.setAttribute('loading', isLeadImage ? 'eager' : 'lazy')
    }

    if (isLeadImage && !hasAttribute(img.attributes, 'fetchpriority')) {
      img.setAttribute('fetchpriority', 'high')
    }

    if (!hasAttribute(img.attributes, 'decoding')) {
      img.setAttribute('decoding', 'async')
    }

    return img.toString()
  })
}

function normalizeLegacyAlt(imgNode) {
  const altText = imgNode.properties?.alt
  if (typeof altText === 'string' && altText.startsWith('_')) {
    imgNode.properties.alt = altText.slice(1)
  }
}

function createFigure(imgNode, isInGallery = false) {
  normalizeLegacyAlt(imgNode)

  const rawTitle = imgNode.properties?.title
  const captionText = typeof rawTitle === 'string' ? rawTitle.trim() : ''

  if (typeof rawTitle === 'string') {
    delete imgNode.properties.title
  }

  const hasCaption = captionText.length > 0
  if (!hasCaption && !isInGallery) {
    return imgNode
  }

  const children = [imgNode]

  if (hasCaption) {
    children.push({
      type: 'element',
      tagName: 'figcaption',
      properties: {},
      children: [{ type: 'text', value: captionText }],
    })
  }

  return {
    type: 'element',
    tagName: 'figure',
    properties: isInGallery ? { className: ['gallery-item'] } : {},
    children,
  }
}

export function rehypeImageProcessor(options = {}) {
  const shouldResolve = Boolean(options?.resolveDimensions || options?.resolver)
  const resolver = shouldResolve
    ? (options.resolver ?? createImageDimensionsResolver(options))
    : null

  return (tree, file) => {
    // Strip legacy `_` prefix from all <img> alt attributes (including inline or multi-image paragraphs)
    visit(tree, 'element', (node) => {
      if (node.tagName === 'img') {
        normalizeLegacyAlt(node)
      }
    })

    visit(tree, 'element', (node, index, parent) => {
      // Skip non-paragraph elements, empty paragraphs, and orphaned nodes
      if (node.tagName !== 'p' || !node.children || node.children.length === 0 || !parent) {
        return
      }

      // Collect images from paragraph
      const imgNodes = []
      for (const child of node.children) {
        if (child.tagName === 'img') {
          imgNodes.push(child)
        }
        else if (child.type !== 'text' || child.value.trim() !== '') {
          return // Skip paragraphs with non-image content
        }
      }

      if (imgNodes.length === 0) {
        return
      }

      const isInGallery = parent?.properties?.className?.includes('gallery-container')

      // Gallery container: convert images to figures
      if (isInGallery) {
        const figures = imgNodes.map(imgNode => createFigure(imgNode, true))
        parent.children.splice(index, 1, ...figures)
        return
      }

      // Single image: convert to figure in non-gallery containers
      if (imgNodes.length === 1) {
        const figure = createFigure(imgNodes[0], false)
        if (figure !== imgNodes[0]) {
          // Only replace if conversion happened
          node.tagName = 'figure'
          node.properties = figure.properties
          node.children = figure.children
        }
        return
      }

      // Multiple images: unwrap in non-gallery containers
      parent.children.splice(index, 1, ...imgNodes)
    })

    // Apply LCP-aware loading and decoding attributes to every <img> in document order
    let imageIndex = 0
    const nextIsLeadImage = () => imageIndex++ === 0
    const hastImgNodes = []
    const rawHtmlNodes = []
    const srcsToResolve = new Set()

    visit(tree, (node) => {
      if (node.type === 'element' && node.tagName === 'img') {
        applyImageLoadingAttributes(node, nextIsLeadImage())
        if (resolver) {
          const props = node.properties ?? {}
          if (!hasAttribute(props, 'width') || !hasAttribute(props, 'height')) {
            const src = getAttribute(props, 'src')
            if (typeof src === 'string' && src.trim() !== '') {
              hastImgNodes.push({ node, src })
              srcsToResolve.add(src)
            }
          }
        }
      }
      else if (node.type === 'raw' && typeof node.value === 'string') {
        node.value = applyRawHtmlImageAttributes(node.value, nextIsLeadImage)
        if (resolver && collectRawHtmlImageSrcs(node.value, srcsToResolve)) {
          rawHtmlNodes.push(node)
        }
      }
    })

    if (!resolver || srcsToResolve.size === 0) {
      return
    }

    const filePath = typeof file?.path === 'string'
      ? file.path
      : (Array.isArray(file?.history) && typeof file.history[0] === 'string' ? file.history[0] : undefined)

    return (async () => {
      const resolvedEntries = await Promise.all(
        [...srcsToResolve].map(async src => [src, await resolver.resolve(src, { filePath })]),
      )
      const resolvedBySrc = new Map()
      for (const [src, dims] of resolvedEntries) {
        if (dims) {
          resolvedBySrc.set(src, dims)
        }
      }

      for (const { node, src } of hastImgNodes) {
        const resolved = resolvedBySrc.get(src)
        if (!resolved) {
          continue
        }
        node.properties ??= {}
        const injected = computeInjectedDimensions(node.properties, resolved)
        if (!injected) {
          continue
        }
        if (injected.width !== undefined) {
          node.properties.width = injected.width
        }
        if (injected.height !== undefined) {
          node.properties.height = injected.height
        }
      }

      for (const node of rawHtmlNodes) {
        node.value = applyRawHtmlDimensions(node.value, resolvedBySrc)
      }

      await resolver.flush()
    })()
  }
}
