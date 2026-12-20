import { visit } from 'unist-util-visit'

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

export function rehypeScrollableRegions() {
  return (tree) => {
    visit(tree, 'element', (node, index, parent) => {
      if (node.tagName === 'table' && parent && typeof index === 'number') {
        if (node._hasScrollWrapper || hasClass(parent, 'table-scroll-wrapper')) {
          return
        }

        node._hasScrollWrapper = true
        parent.children[index] = {
          type: 'element',
          tagName: 'div',
          properties: {
            'className': ['table-scroll-wrapper'],
            'tabIndex': 0,
            'role': 'region',
            'aria-label': 'Scrollable table',
          },
          children: [node],
        }
        return
      }

      if (hasClass(node, 'katex-display')) {
        node.properties ??= {}
        if (node.properties.tabIndex === undefined && node.properties.tabindex === undefined) {
          node.properties.tabIndex = 0
        }
        if (node.properties.role === undefined) {
          node.properties.role = 'region'
        }
        if (
          node.properties['aria-label'] === undefined
          && node.properties.ariaLabel === undefined
          && node.properties['aria-labelledby'] === undefined
          && node.properties.ariaLabelledBy === undefined
        ) {
          node.properties['aria-label'] = 'Scrollable equation'
        }
      }
    })
  }
}
