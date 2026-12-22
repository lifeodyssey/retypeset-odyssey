import katex from 'katex'
import { htmlToHast } from 'satteri'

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

function isMathCode(node) {
  return (
    node?.type === 'element'
    && node.tagName === 'code'
    && (
      hasClass(node, 'language-math')
      || hasClass(node, 'math-inline')
      || hasClass(node, 'math-display')
      || node.data?.lang === 'math'
    )
  )
}

function renderKatexNodes(mathText, displayMode) {
  const html = katex.renderToString(mathText, {
    displayMode,
    throwOnError: false,
  })
  const hast = htmlToHast(html, { fragment: true })
  return hast.children ?? []
}

export function satteriKatex() {
  return (factoryCtx) => {
    if (!factoryCtx.source.includes('$') && !/math/i.test(factoryCtx.source)) {
      return null
    }

    return {
      name: 'satteri-katex',
      element: [
        {
          filter: ['pre'],
          visit(node, ctx) {
            if (ctx.data?.astro?.frontmatter?.hasMath === false) {
              return
            }

            const codeChild = node.children?.find(child => child.type === 'element' && child.tagName === 'code')
            if (!isMathCode(codeChild)) {
              return
            }

            const mathText = ctx.textContent(codeChild).replace(/\n$/, '')
            const rendered = renderKatexNodes(mathText, true)
            if (rendered.length > 0) {
              ctx.replaceNode(node, rendered)
            }
          },
        },
        {
          filter: ['code'],
          visit(node, ctx) {
            if (ctx.data?.astro?.frontmatter?.hasMath === false) {
              return
            }

            const parent = ctx.parent(node)
            if (parent?.type === 'element' && parent.tagName === 'pre') {
              return
            }

            if (!isMathCode(node)) {
              return
            }

            const displayMode = hasClass(node, 'math-display')
            const mathText = ctx.textContent(node)
            const rendered = renderKatexNodes(mathText, displayMode)
            if (rendered.length > 0) {
              ctx.replaceNode(node, rendered)
            }
          },
        },
      ],
    }
  }
}
