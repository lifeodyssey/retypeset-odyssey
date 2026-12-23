const admonitionTypes = {
  note: 'NOTE',
  tip: 'TIP',
  important: 'IMPORTANT',
  warning: 'WARNING',
  caution: 'CAUTION',
}

const githubAdmonitionRegex = new RegExp(
  `^\\s*\\[!(${Object.values(admonitionTypes).join('|')})\\]\\s*`,
  'i',
)

// Extract text from directive label
function getLabelText(node) {
  return node?.children
    ?.map(child => child.type === 'text' ? child.value : '')
    .join('')
    .trim() || ''
}

// Admonition Blocks
function createAdmonition(node, ctx, type, title) {
  ctx.setField(node, 'data', {
    ...node.data,
    hName: 'blockquote',
    hProperties: {
      className: [`admonition-${type}`],
    },
  })

  ctx.prependChild(node, {
    type: 'paragraph',
    data: {
      hName: 'span',
      hProperties: {
        className: ['admonition-title'],
      },
    },
    children: [{ type: 'text', value: title }],
  })
}

// Collapsible Sections
function createFoldSection(node, ctx, title) {
  ctx.setField(node, 'data', {
    ...node.data,
    hName: 'details',
  })

  ctx.prependChild(node, {
    type: 'paragraph',
    data: {
      hName: 'summary',
    },
    children: [{ type: 'text', value: title }],
  })
}

// Gallery Containers
function createGallery(node, ctx) {
  ctx.setField(node, 'data', {
    ...node.data,
    hName: 'div',
    hProperties: {
      className: ['gallery-container'],
    },
  })
}

export function satteriContainerDirectives() {
  return {
    name: 'satteri-container-directives',
    containerDirective(node, ctx) {
      const type = node.name
      const labelNode = node.children?.[0]

      // Admonition Blocks
      if (Object.hasOwn(admonitionTypes, type)) {
        let title = admonitionTypes[type]

        if (labelNode?.data?.directiveLabel) {
          const customTitle = getLabelText(labelNode)
          if (customTitle) {
            title = customTitle
          }
          ctx.removeChildAt(node, 0)
        }

        createAdmonition(node, ctx, type, title)
        return
      }

      // Collapsible Sections
      if (type === 'fold') {
        const title = getLabelText(labelNode)
        if (!labelNode?.data?.directiveLabel || !title) {
          console.warn(':::fold syntax requires [title] brackets with non-empty content')
          return
        }

        ctx.removeChildAt(node, 0)
        createFoldSection(node, ctx, title)
        return
      }

      // Gallery Containers
      if (type === 'gallery') {
        if (labelNode?.data?.directiveLabel) {
          ctx.removeChildAt(node, 0)
        }

        createGallery(node, ctx)
      }
    },
    blockquote(node, ctx) {
      const firstTextNode = node.children?.[0]?.children?.[0]
      if (firstTextNode?.type !== 'text') {
        return
      }

      const match = firstTextNode.value.match(githubAdmonitionRegex)
      if (!match) {
        return
      }

      const type = match[1].toLowerCase()
      if (!Object.hasOwn(admonitionTypes, type)) {
        return
      }

      const title = admonitionTypes[type]
      ctx.setField(firstTextNode, 'value', firstTextNode.value.substring(match[0].length))
      createAdmonition(node, ctx, type, title)
    },
  }
}
