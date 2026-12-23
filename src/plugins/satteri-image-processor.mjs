import { parse } from 'node-html-parser'

const RAW_HTML_TOKEN_RE = /<!--[\s\S]*?-->|<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi

function hasClass(node, targetClass) {
  const className = node?.properties?.className
  if (Array.isArray(className)) {
    return className.includes(targetClass)
  }
  if (typeof className === 'string') {
    return className.split(/\s+/).includes(targetClass)
  }
  return false
}

function hasAttribute(attributes, attrName) {
  if (!attributes) {
    return false
  }
  const target = attrName.toLowerCase()
  return Object.entries(attributes).some(
    ([key, value]) => key.toLowerCase() === target && value !== undefined && value !== null && value !== '',
  )
}

function cloneImgNode(imgNode, stripTitle = false) {
  const properties = { ...(imgNode.properties ?? {}) }
  if (typeof properties.alt === 'string' && properties.alt.startsWith('_')) {
    properties.alt = properties.alt.slice(1)
  }
  if (stripTitle && typeof properties.title === 'string') {
    delete properties.title
  }
  return {
    type: 'element',
    tagName: 'img',
    properties,
    children: [],
  }
}

function createFigure(imgNode, isInGallery = false) {
  const rawTitle = imgNode.properties?.title
  const captionText = typeof rawTitle === 'string' ? rawTitle.trim() : ''
  const hasCaption = captionText.length > 0

  if (!hasCaption && !isInGallery) {
    return null
  }

  const cleanImg = cloneImgNode(imgNode, true)
  const children = [cleanImg]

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

export function satteriImageProcessor() {
  return () => {
    let imageIndex = 0
    const nextIsLeadImage = () => imageIndex++ === 0

    return [
      {
        name: 'satteri-image-processor-structure',
        element: {
          filter: ['p'],
          visit(node, ctx) {
            if (!node.children || node.children.length === 0) {
              return
            }

            const imgNodes = []
            for (const child of node.children) {
              if (child.type === 'element' && child.tagName === 'img') {
                imgNodes.push(child)
              }
              else if (child.type !== 'text' || child.value.trim() !== '') {
                return
              }
            }

            if (imgNodes.length === 0) {
              return
            }

            const parent = ctx.parent(node)
            const isInGallery = hasClass(parent, 'gallery-container')

            if (isInGallery) {
              const figures = imgNodes.map(imgNode => createFigure(imgNode, true))
              ctx.replaceNode(node, figures)
              return
            }

            if (imgNodes.length === 1) {
              const figure = createFigure(imgNodes[0], false)
              if (figure) {
                ctx.replaceNode(node, figure)
              }
              else if (typeof imgNodes[0].properties?.title === 'string') {
                ctx.setProperty(imgNodes[0], 'title', null)
              }
              return
            }

            ctx.replaceNode(node, imgNodes.map(imgNode => cloneImgNode(imgNode, false)))
          },
        },
      },
      {
        name: 'satteri-image-processor-attributes',
        element: {
          filter: ['img'],
          visit(node, ctx) {
            const props = node.properties ?? {}
            const altText = props.alt
            if (typeof altText === 'string' && altText.startsWith('_')) {
              ctx.setProperty(node, 'alt', altText.slice(1))
            }

            const isLeadImage = nextIsLeadImage()
            if (!hasAttribute(props, 'loading')) {
              ctx.setProperty(node, 'loading', isLeadImage ? 'eager' : 'lazy')
            }

            if (isLeadImage && !hasAttribute(props, 'fetchpriority')) {
              ctx.setProperty(node, 'fetchpriority', 'high')
            }

            if (!hasAttribute(props, 'decoding')) {
              ctx.setProperty(node, 'decoding', 'async')
            }
          },
        },
        raw(node, ctx) {
          if (typeof node.value !== 'string') {
            return
          }
          const updated = applyRawHtmlImageAttributes(node.value, nextIsLeadImage)
          if (updated !== node.value) {
            ctx.setField(node, 'value', updated)
          }
        },
      },
    ]
  }
}
