import { isAboutContentFile } from './rehype-demote-headings.mjs'

const DEMOTED_TAG = {
  h1: 'h2',
  h2: 'h3',
  h3: 'h4',
  h4: 'h5',
  h5: 'h6',
  h6: 'h6',
}

export function satteriDemoteHeadings() {
  return (factoryCtx) => {
    if (factoryCtx.fileURL && isAboutContentFile({ path: factoryCtx.fileURL })) {
      return null
    }

    let hasH1 = false

    return [
      {
        name: 'satteri-demote-headings-detect',
        element: {
          filter: ['h1'],
          visit() {
            hasH1 = true
          },
        },
      },
      {
        name: 'satteri-demote-headings',
        element: {
          filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
          visit(node, ctx) {
            if (!hasH1) {
              return
            }

            const nextTag = DEMOTED_TAG[node.tagName]
            if (nextTag && nextTag !== node.tagName) {
              ctx.setField(node, 'tagName', nextTag)
            }
          },
        },
      },
    ]
  }
}
