export function satteriHasMath() {
  return (factoryCtx) => {
    if (factoryCtx.data?.astro?.frontmatter) {
      factoryCtx.data.astro.frontmatter.hasMath = false
    }

    return {
      name: 'satteri-has-math',
      math(_node, ctx) {
        if (ctx.data?.astro?.frontmatter) {
          ctx.data.astro.frontmatter.hasMath = true
        }
      },
      inlineMath(_node, ctx) {
        if (ctx.data?.astro?.frontmatter) {
          ctx.data.astro.frontmatter.hasMath = true
        }
      },
      code(node, ctx) {
        if (node.lang === 'math' && ctx.data?.astro?.frontmatter) {
          ctx.data.astro.frontmatter.hasMath = true
        }
      },
    }
  }
}
