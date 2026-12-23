import { fileURLToPath } from 'node:url'
import { getAriaLabels, resolveVFileLocale } from '../i18n/aria.mjs'

const copyIcon = {
  type: 'element',
  tagName: 'svg',
  properties: {
    'className': ['icon-copy'],
    'viewBox': '0 0 24 24',
    'fill': 'currentColor',
    'aria-hidden': 'true',
  },
  children: [
    {
      type: 'element',
      tagName: 'path',
      properties: { d: 'M6.9.8v18h14.5V.8zm12.8 16h-11v-14h11z' },
      children: [],
    },
    {
      type: 'element',
      tagName: 'path',
      properties: { d: 'M4.3 21.2V5.6l-1.7.5v17.1h14.3l.6-2z' },
      children: [],
    },
  ],
}

const checkIcon = {
  type: 'element',
  tagName: 'svg',
  properties: {
    'className': ['icon-check'],
    'viewBox': '0 0 24 24',
    'fill': 'currentColor',
    'aria-hidden': 'true',
  },
  children: [
    {
      type: 'element',
      tagName: 'path',
      properties: { d: 'm23.1 6.4-1.3-1.3L9.4 16.6l-6.3-5.4-1.2 1.2L9.4 20z' },
      children: [],
    },
  ],
}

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

function resolveCtxLocale(ctx, defaultLocale) {
  const path = ctx.fileURL
    ? (ctx.fileURL.protocol === 'file:' ? fileURLToPath(ctx.fileURL) : ctx.fileURL.pathname)
    : ''
  return resolveVFileLocale({ data: ctx.data, path }, defaultLocale)
}

export function satteriCodeCopyButton(options = {}) {
  const { defaultLocale = 'en' } = options

  return {
    name: 'satteri-code-copy-button',
    element: {
      filter: ['pre'],
      visit(node, ctx) {
        const firstChild = node.children?.[0]
        if (!firstChild || firstChild.type !== 'element' || firstChild.tagName !== 'code') {
          return
        }

        const parent = ctx.parent(node)
        if (hasClass(parent, 'code-block-wrapper')) {
          return
        }

        const locale = resolveCtxLocale(ctx, defaultLocale)
        const copyLabel = getAriaLabels(locale).ariaCopyCode

        ctx.replaceNode(node, {
          type: 'element',
          tagName: 'div',
          properties: { className: ['code-block-wrapper'] },
          children: [
            {
              type: 'element',
              tagName: 'button',
              properties: {
                'className': ['code-copy-button'],
                'type': 'button',
                'aria-label': copyLabel,
              },
              children: [copyIcon, checkIcon],
            },
            node,
          ],
        })
      },
    },
  }
}
