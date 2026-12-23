export function satteriExternalLinks() {
  return {
    name: 'satteri-external-links',
    element: {
      filter: ['a'],
      visit(node, ctx) {
        const href = node.properties?.href
        if (typeof href === 'string' && /^(?:https?:|\/\/)/.test(href)) {
          ctx.setProperty(node, 'target', '_blank')
          ctx.setProperty(node, 'rel', ['noopener', 'noreferrer'])

          // Add Umami outbound link tracking
          ctx.setProperty(node, 'dataUmamiEvent', 'outbound-link-click')
          ctx.setProperty(node, 'dataUmamiEventUrl', href)
        }
      },
    },
  }
}
