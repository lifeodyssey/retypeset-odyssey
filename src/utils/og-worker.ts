import type { CanvasKit, FontMgr, Image as SkImage } from 'canvaskit-wasm/full'
import type SharpType from 'sharp'
import type { LogicalSide, OgFontConfig, OGImageOptions, RGBColor } from './og-cache'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { isMainThread, parentPort, workerData } from 'node:worker_threads'

export const OG_IMAGE_WIDTH = 1200
export const OG_IMAGE_HEIGHT = 630

const EDGES: Record<'top' | 'bottom' | 'left' | 'right', readonly [number, number, number, number]> = {
  top: [0, 0, OG_IMAGE_WIDTH, 0],
  bottom: [0, OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT],
  left: [0, 0, 0, OG_IMAGE_HEIGHT],
  right: [OG_IMAGE_WIDTH, 0, OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT],
}

const DEFAULT_BORDER: { color: RGBColor, width: number, side: LogicalSide } = {
  color: [255, 255, 255],
  width: 0,
  side: 'inline-start',
}

const DEFAULT_TITLE_FONT: Required<OgFontConfig> = {
  color: [255, 255, 255],
  size: 70,
  lineHeight: 1,
  weight: 'Normal',
  families: ['Noto Sans'],
}

const DEFAULT_DESCRIPTION_FONT: Required<OgFontConfig> = {
  color: [255, 255, 255],
  size: 40,
  lineHeight: 1.3,
  weight: 'Normal',
  families: ['Noto Sans'],
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  nbsp: '\u00A0',
  copy: '\u00A9',
  reg: '\u00AE',
  mdash: '\u2014',
  ndash: '\u2013',
  hellip: '\u2026',
  lsquo: '\u2018',
  rsquo: '\u2019',
  ldquo: '\u201C',
  rdquo: '\u201D',
}

const HTML_ENTITY_RE = /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g

function decodeHtmlEntities(input: string): string {
  if (!input.includes('&')) {
    return input
  }
  return input.replace(HTML_ENTITY_RE, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const codePoint = Number.parseInt(entity.slice(2), 16)
      return Number.isNaN(codePoint) ? match : String.fromCodePoint(codePoint)
    }
    if (entity.startsWith('#')) {
      const codePoint = Number.parseInt(entity.slice(1), 10)
      return Number.isNaN(codePoint) ? match : String.fromCodePoint(codePoint)
    }
    return NAMED_HTML_ENTITIES[entity] ?? match
  })
}

const workerModuleUrl = (workerData as { moduleUrl?: string } | null | undefined)?.moduleUrl ?? import.meta.url
const moduleRequire = createRequire(workerModuleUrl)
const sharp = moduleRequire('sharp') as typeof SharpType

interface RasterLogoEntry {
  image: SkImage
  targetW: number
  targetH: number
}

let canvasKitPromise: Promise<CanvasKit> | undefined
const fontMgrCache = new Map<string, Promise<FontMgr | null>>()
const decodedImageCache = new Map<string, Promise<SkImage | null>>()
const rasterLogoCache = new Map<string, Promise<RasterLogoEntry | null>>()

function getCanvasKit(): Promise<CanvasKit> {
  if (!canvasKitPromise) {
    canvasKitPromise = (async () => {
      const canvasKitUrl = pathToFileURL(moduleRequire.resolve('canvaskit-wasm/full')).href
      const { default: init } = await import(canvasKitUrl) as { default: (opts: { locateFile: (file: string) => string }) => Promise<CanvasKit> }
      return init({
        locateFile: (file: string) => moduleRequire.resolve(`canvaskit-wasm/bin/full/${file}`),
      })
    })()
  }
  return canvasKitPromise
}

function getFontManager(fonts: readonly string[]): Promise<FontMgr | null> {
  const key = JSON.stringify(fonts)
  let cached = fontMgrCache.get(key)
  if (!cached) {
    cached = (async () => {
      const ck = await getCanvasKit()
      const buffers = await Promise.all(
        fonts.map(async (fontPath): Promise<ArrayBuffer | undefined> => {
          if (/^https?:\/\//i.test(fontPath)) {
            const response = await fetch(fontPath)
            if (!response.ok) {
              return undefined
            }
            return response.arrayBuffer()
          }
          const data = await readFile(fontPath)
          return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
        }),
      )
      const validBuffers = buffers.filter((b): b is ArrayBuffer => b !== undefined)
      if (validBuffers.length === 0) {
        return null
      }
      return ck.FontMgr.FromData(...validBuffers)
    })()
    fontMgrCache.set(key, cached)
  }
  return cached
}

function getDecodedImage(imagePath: string): Promise<SkImage | null> {
  let cached = decodedImageCache.get(imagePath)
  if (!cached) {
    cached = (async () => {
      const [ck, fileBuffer] = await Promise.all([
        getCanvasKit(),
        readFile(imagePath),
      ])
      const encoded = ck.MakeImageFromEncoded(fileBuffer)
      if (!encoded) {
        return null
      }
      // Rasterize once onto a CPU surface so subsequent drawImage calls blit
      // decoded pixels directly instead of re-decoding the lazy encoded image.
      const w = encoded.width()
      const h = encoded.height()
      const surface = ck.MakeSurface(w, h)
      if (!surface) {
        return encoded
      }
      try {
        surface.getCanvas().drawImage(encoded, 0, 0, null)
        return surface.makeImageSnapshot()
      }
      finally {
        surface.delete()
        encoded.delete()
      }
    })()
    decodedImageCache.set(imagePath, cached)
  }
  return cached
}

function getRasterizedLogo(
  logoPath: string,
  size?: [width?: number, height?: number],
): Promise<RasterLogoEntry | null> {
  const key = `${logoPath}|${size?.[0] ?? ''}|${size?.[1] ?? ''}`
  let cached = rasterLogoCache.get(key)
  if (!cached) {
    cached = (async () => {
      const [ck, decoded] = await Promise.all([
        getCanvasKit(),
        getDecodedImage(logoPath),
      ])
      if (!decoded) {
        return null
      }
      const logoW = decoded.width()
      const logoH = decoded.height()
      const targetW = size?.[0] ?? logoW
      const targetH = size?.[1] ?? (targetW / logoW) * logoH
      if (targetW === logoW && targetH === logoH) {
        return { image: decoded, targetW, targetH }
      }
      const surfaceW = Math.max(1, Math.ceil(targetW))
      const surfaceH = Math.max(1, Math.ceil(targetH))
      const surface = ck.MakeSurface(surfaceW, surfaceH)
      if (!surface) {
        return { image: decoded, targetW, targetH }
      }
      const paint = new ck.Paint()
      const filter = ck.ImageFilter.MakeMatrixTransform(
        ck.Matrix.scaled(targetW / logoW, targetH / logoH),
        { filter: ck.FilterMode.Linear },
        null,
      )
      try {
        paint.setImageFilter(filter)
        surface.getCanvas().drawImage(decoded, 0, 0, paint)
        return {
          image: surface.makeImageSnapshot(),
          targetW,
          targetH,
        }
      }
      finally {
        filter.delete()
        paint.delete()
        surface.delete()
      }
    })()
    rasterLogoCache.set(key, cached)
  }
  return cached
}

interface Deletable {
  delete: () => void
}

export async function renderOgImageBytes(options: OGImageOptions): Promise<Uint8Array> {
  const {
    title,
    description = '',
    dir = 'ltr',
    bgGradient = [[0, 0, 0]],
    bgImage,
    border: borderConfig = {},
    padding = 60,
    logo,
    font: fontConfig = {},
    fonts = [],
  } = options

  const [ck, fontMgr, rasterLogo, decodedBg] = await Promise.all([
    getCanvasKit(),
    getFontManager(fonts),
    logo?.path ? getRasterizedLogo(logo.path, logo.size) : Promise.resolve(null),
    bgImage?.path ? getDecodedImage(bgImage.path) : Promise.resolve(null),
  ])

  const border = { ...DEFAULT_BORDER, ...borderConfig }
  const titleFont = { ...DEFAULT_TITLE_FONT, ...fontConfig.title }
  const descFont = { ...DEFAULT_DESCRIPTION_FONT, ...fontConfig.description }
  const isRtl = dir === 'rtl'

  const margin: Record<LogicalSide, number> = {
    'block-start': padding,
    'block-end': padding,
    'inline-start': padding,
    'inline-end': padding,
  }
  margin[border.side] += border.width

  const disposables: Deletable[] = []
  const track = <T extends Deletable>(obj: T): T => {
    disposables.push(obj)
    return obj
  }

  let pixels: Uint8Array
  try {
    const surface = ck.MakeSurface(OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT)
    if (!surface) {
      throw new Error('Failed to create CanvasKit surface')
    }
    track(surface)

    const canvas = surface.getCanvas()

    // Draw background gradient (or fast-path clear for solid backgrounds).
    if (bgGradient.length === 1) {
      canvas.clear(ck.Color(...bgGradient[0]))
    }
    else if (bgGradient.length > 1) {
      const bgRect = ck.XYWHRect(0, 0, OG_IMAGE_WIDTH, OG_IMAGE_HEIGHT)
      const bgPaint = track(new ck.Paint())
      const bgShader = track(
        ck.Shader.MakeLinearGradient(
          [0, 0],
          [0, OG_IMAGE_HEIGHT],
          bgGradient.map(rgb => ck.Color(...rgb)),
          null,
          ck.TileMode.Clamp,
        ),
      )
      bgPaint.setShader(bgShader)
      canvas.drawRect(bgRect, bgPaint)
    }

    // Draw border.
    if (border.width) {
      const borderPaint = track(new ck.Paint())
      borderPaint.setStyle(ck.PaintStyle.Stroke)
      borderPaint.setColor(ck.Color(...border.color))
      borderPaint.setStrokeWidth(border.width * 2)
      const borders: Record<LogicalSide, readonly [number, number, number, number]> = {
        'block-start': EDGES.top,
        'block-end': EDGES.bottom,
        'inline-start': isRtl ? EDGES.right : EDGES.left,
        'inline-end': isRtl ? EDGES.left : EDGES.right,
      }
      const [x0, y0, x1, y1] = borders[border.side]
      canvas.drawLine(x0, y0, x1, y1, borderPaint)
    }

    // Draw optional background image.
    if (bgImage && decodedBg) {
      let { position = 'center', fit = 'none' } = bgImage
      if (typeof position === 'string') {
        position = [position, position]
      }
      const bgW = decodedBg.width()
      const bgH = decodedBg.height()
      let targetW = bgW
      let targetH = bgH
      if (fit === 'fill') {
        targetW = OG_IMAGE_WIDTH
        targetH = OG_IMAGE_HEIGHT
      }
      else if (fit === 'cover') {
        const ratio = bgW / OG_IMAGE_WIDTH < bgH / OG_IMAGE_HEIGHT
          ? OG_IMAGE_WIDTH / bgW
          : OG_IMAGE_HEIGHT / bgH
        targetW = bgW * ratio
        targetH = bgH * ratio
      }
      else if (fit === 'contain') {
        const ratio = bgW / OG_IMAGE_WIDTH > bgH / OG_IMAGE_HEIGHT
          ? OG_IMAGE_WIDTH / bgW
          : OG_IMAGE_HEIGHT / bgH
        targetW = bgW * ratio
        targetH = bgH * ratio
      }
      const [blockAlign, inlineAlign] = position
      const targetX = inlineAlign === 'start'
        ? 0
        : inlineAlign === 'end'
          ? OG_IMAGE_WIDTH - targetW
          : (OG_IMAGE_WIDTH - targetW) / 2
      const targetY = blockAlign === 'start'
        ? 0
        : blockAlign === 'end'
          ? OG_IMAGE_HEIGHT - targetH
          : (OG_IMAGE_HEIGHT - targetH) / 2
      const srcRect = ck.XYWHRect(0, 0, bgW, bgH)
      const destRect = ck.XYWHRect(targetX, targetY, targetW, targetH)
      const bgImgPaint = track(new ck.Paint())
      canvas.drawImageRect(decodedBg, srcRect, destRect, bgImgPaint)
    }

    // Draw cached pre-scaled raster logo.
    let logoHeight = 0
    if (logo && rasterLogo) {
      logoHeight = rasterLogo.targetH
      const imageLeft = isRtl
        ? OG_IMAGE_WIDTH - margin['inline-start'] - rasterLogo.targetW
        : margin['inline-start']
      canvas.drawImage(rasterLogo.image, imageLeft, margin['block-start'], null)
    }

    // Draw title & description paragraph.
    if (fontMgr) {
      const makeTextStyle = (cfg: Required<OgFontConfig>) => ({
        color: ck.Color(...cfg.color),
        fontFamilies: cfg.families,
        fontSize: cfg.size,
        fontStyle: { weight: ck.FontWeight[cfg.weight] },
        heightMultiplier: cfg.lineHeight,
      })

      const paragraphStyle = new ck.ParagraphStyle({
        textAlign: isRtl ? ck.TextAlign.Right : ck.TextAlign.Left,
        textStyle: makeTextStyle(titleFont),
        textDirection: isRtl ? ck.TextDirection.RTL : ck.TextDirection.LTR,
      })
      const paragraphBuilder = track(ck.ParagraphBuilder.Make(paragraphStyle, fontMgr))
      paragraphBuilder.addText(decodeHtmlEntities(title))
      paragraphBuilder.pushStyle(new ck.TextStyle({ fontSize: padding / 3, heightMultiplier: 1 }))
      paragraphBuilder.addText('\n\n')
      paragraphBuilder.pushStyle(new ck.TextStyle(makeTextStyle(descFont)))
      paragraphBuilder.addText(decodeHtmlEntities(description))

      const paragraph = track(paragraphBuilder.build())
      const paraWidth = OG_IMAGE_WIDTH - margin['inline-start'] - margin['inline-end'] - padding
      paragraph.layout(paraWidth)

      const paraLeft = isRtl
        ? OG_IMAGE_WIDTH - margin['inline-start'] - paragraph.getMaxWidth()
        : margin['inline-start']
      const minTop = margin['block-start'] + logoHeight + (logoHeight ? padding : 0)
      const maxTop = minTop + (logoHeight ? padding : 0)
      const naturalTop = OG_IMAGE_HEIGHT - margin['block-end'] - paragraph.getHeight()
      const paraTop = Math.max(minTop, Math.min(maxTop, naturalTop))
      canvas.drawParagraph(paragraph, paraLeft, paraTop)
    }

    const rawPixels = canvas.readPixels(0, 0, {
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: ck.ColorSpace.SRGB,
    })
    if (!(rawPixels instanceof Uint8Array)) {
      throw new TypeError('Failed to read RGBA pixels from CanvasKit surface')
    }
    pixels = rawPixels
  }
  finally {
    for (let i = disposables.length - 1; i >= 0; i--) {
      disposables[i].delete()
    }
  }

  const pngBuffer = await sharp(pixels, {
    raw: {
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      channels: 4,
    },
  })
    .png({ compressionLevel: 2 })
    .toBuffer()

  return new Uint8Array(pngBuffer.buffer, pngBuffer.byteOffset, pngBuffer.byteLength)
}

interface WorkerRequest {
  id: number
  options: OGImageOptions
}

interface WorkerResponse {
  id: number
  bytes?: Uint8Array
  error?: string
}

if (!isMainThread && parentPort) {
  const port = parentPort
  port.on('message', async (message: WorkerRequest) => {
    try {
      const bytes = await renderOgImageBytes(message.options)
      const transferable = new Uint8Array(bytes)
      const response: WorkerResponse = { id: message.id, bytes: transferable }
      port.postMessage(response, [transferable.buffer])
    }
    catch (error) {
      const response: WorkerResponse = {
        id: message.id,
        error: error instanceof Error ? error.stack ?? error.message : String(error),
      }
      port.postMessage(response)
    }
  })
}
