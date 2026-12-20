import { parse } from 'node-html-parser'
import { visit } from 'unist-util-visit'

const RAW_HTML_TOKEN_RE = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi

function hasAttribute(attributes, attrName) {
  const target = attrName.toLowerCase()
  return Object.entries(attributes).some(
    ([key, value]) => key.toLowerCase() === target && value !== undefined && value !== null && value !== '',
  )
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

export function rehypeImageProcessor() {
  return (tree) => {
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

    visit(tree, (node) => {
      if (node.type === 'element' && node.tagName === 'img') {
        applyImageLoadingAttributes(node, nextIsLeadImage())
      }
      else if (node.type === 'raw' && typeof node.value === 'string') {
        node.value = applyRawHtmlImageAttributes(node.value, nextIsLeadImage)
      }
    })
  }
}
