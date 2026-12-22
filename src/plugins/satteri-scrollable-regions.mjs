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

export function satteriScrollableRegions() {
  return {
    name: 'satteri-scrollable-regions',
    element: [
      {
        filter: ['table'],
        visit(node, ctx) {
          const parent = ctx.parent(node)
          if (hasClass(parent, 'table-scroll-wrapper')) {
            return
          }

          ctx.wrapNode(node, {
            type: 'element',
            tagName: 'div',
            properties: {
              'className': ['table-scroll-wrapper'],
              'tabIndex': 0,
              'role': 'region',
              'aria-label': 'Scrollable table',
            },
            children: [],
          })
        },
      },
      {
        filter: ['span', 'div'],
        visit(node, ctx) {
          if (!hasClass(node, 'katex-display')) {
            return
          }

          const props = node.properties ?? {}
          if (props.tabIndex === undefined && props.tabindex === undefined) {
            ctx.setProperty(node, 'tabIndex', 0)
          }
          if (props.role === undefined) {
            ctx.setProperty(node, 'role', 'region')
          }
          if (
            props['aria-label'] === undefined
            && props.ariaLabel === undefined
            && props['aria-labelledby'] === undefined
            && props.ariaLabelledBy === undefined
          ) {
            ctx.setProperty(node, 'aria-label', 'Scrollable equation')
          }
        },
      },
    ],
  }
}
