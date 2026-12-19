import { EXIT, visit } from 'unist-util-visit'

export function remarkHasMath() {
  return (tree, { data }) => {
    let hasMath = false

    visit(tree, (node) => {
      if (
        node.type === 'math'
        || node.type === 'inlineMath'
        || (node.type === 'code' && node.lang === 'math')
      ) {
        hasMath = true
        return EXIT
      }
    })

    data.astro.frontmatter.hasMath = hasMath
  }
}
