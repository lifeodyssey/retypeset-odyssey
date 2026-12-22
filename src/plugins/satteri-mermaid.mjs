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

export function satteriMermaid() {
  return {
    name: 'satteri-mermaid',
    element: {
      filter: ['pre'],
      visit(node, ctx) {
        const codeChild = node.children?.find(child => child.type === 'element' && child.tagName === 'code')
        if (!codeChild) {
          return
        }

        if (!hasClass(codeChild, 'language-mermaid') && codeChild.data?.lang !== 'mermaid') {
          return
        }

        const diagram = ctx.textContent(codeChild).replace(/\n$/, '')
        ctx.replaceNode(node, {
          type: 'element',
          tagName: 'pre',
          properties: {
            className: ['mermaid'],
          },
          children: [
            {
              type: 'text',
              value: diagram,
            },
          ],
        })
      },
    },
  }
}
