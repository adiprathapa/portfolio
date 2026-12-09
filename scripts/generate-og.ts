// Build-time editorial 1200x630 PNG Open Graph card compositor.
// Renders deterministic SVG -> PNG cards via @resvg/resvg-js with bundled
// Poppins TTF fonts and caches outputs by content SHA-256.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Resvg } from '@resvg/resvg-js'
import { TYPE_LABELS, type Project } from '../src/data/projects.ts'
import { formatDateRange } from '../src/data/format.ts'

export const OG_WIDTH = 1200
export const OG_HEIGHT = 630

const TEMPLATE_VERSION = 'v1'
const SITE_LABEL = 'adiprathapa.space'
const AUTHOR_LABEL = 'Adi Prathapa'
const MAX_TECH_PILLS = 5

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_CACHE_DIR = path.join(ROOT_DIR, 'node_modules', '.cache', 'og-cards')

const POPPINS_FONT_FILES = [
  '400Regular/Poppins_400Regular.ttf',
  '500Medium/Poppins_500Medium.ttf',
  '600SemiBold/Poppins_600SemiBold.ttf',
  '700Bold/Poppins_700Bold.ttf',
].map((rel) => path.join(ROOT_DIR, 'node_modules', '@expo-google-fonts', 'poppins', rel))

export function ogImagePath(slug: string): string {
  return `/og/${slug}.png`
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** Rough width estimate in px for Poppins at a given font size. */
function estimateTextWidth(text: string, fontSize: number, letterSpacing = 0): number {
  let units = 0
  for (const ch of text) {
    if ('ilI1|!.,:;\'"` '.includes(ch)) units += 0.34
    else if ('fjrt()-/'.includes(ch)) units += 0.42
    else if ('MWm@%'.includes(ch)) units += 0.86
    else if (ch >= 'A' && ch <= 'Z') units += 0.68
    else units += 0.57
  }
  return units * fontSize + Math.max(0, text.length - 1) * letterSpacing
}

function wrapText(text: string, maxWidthPx: number, fontSize: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/)
  const lines: string[] = []
  let current = ''

  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    const candidate = current ? `${current} ${word}` : word
    if (estimateTextWidth(candidate, fontSize) <= maxWidthPx || !current) {
      current = candidate
    } else {
      lines.push(current)
      if (lines.length === maxLines - 1) {
        const remaining = words.slice(i).join(' ')
        lines.push(truncateToWidth(remaining, maxWidthPx, fontSize))
        return lines
      }
      current = word
    }
  }
  if (current) lines.push(truncateToWidth(current, maxWidthPx, fontSize))
  return lines.slice(0, maxLines)
}

function truncateToWidth(text: string, maxWidthPx: number, fontSize: number): string {
  if (estimateTextWidth(text, fontSize) <= maxWidthPx) return text
  let trimmed = text
  while (trimmed.length > 1 && estimateTextWidth(`${trimmed}…`, fontSize) > maxWidthPx) {
    trimmed = trimmed.slice(0, -1).trimEnd()
  }
  return `${trimmed}…`
}

/** Normalize hex color (fall back to brand blue if invalid). */
function safeHex(color: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#0671A4'
}

export function renderProjectOgSvg(project: Project): string {
  const accent = safeHex(project.brand.color)
  const typeLabel = TYPE_LABELS[project.type].toUpperCase()
  const dateRange = formatDateRange(project.start, project.end)

  // Card geometry
  const cardX = 44
  const cardY = 38
  const cardW = OG_WIDTH - cardX * 2
  const cardH = OG_HEIGHT - cardY * 2
  const padX = 96
  const rightX = OG_WIDTH - padX
  const contentW = rightX - padX

  // Category badge sizing
  const badgeFontSize = 14
  const badgeTextW = estimateTextWidth(typeLabel, badgeFontSize, 1.3)
  const badgeW = Math.ceil(badgeTextW + 30)
  const badgeH = 32
  const badgeX = padX
  const badgeY = 82

  // Title wrapping & sizing
  const titleFontSize = project.title.length > 22 ? 50 : 58
  const titleLineHeight = project.title.length > 22 ? 60 : 68
  const titleLines = wrapText(project.title, contentW - 20, titleFontSize, 2)
  const titleStartY = titleLines.length > 1 ? 184 : 204

  // Tagline wrapping
  const taglineFontSize = 26
  const taglineLineHeight = 38
  const taglineLines = wrapText(project.tagline, contentW - 24, taglineFontSize, 3)
  const taglineStartY = titleStartY + (titleLines.length - 1) * titleLineHeight + 48

  // Role row
  const roleY = Math.min(436, taglineStartY + (taglineLines.length - 1) * taglineLineHeight + 52)
  const roleLabel = 'ROLE'
  const roleText = truncateToWidth(project.role, contentW - 110, 19)

  // Tech pills (bottom-left, leaving room on bottom-right for author + slug)
  const footerDividerY = 478
  const pillY = 508
  const pillH = 38
  const pillFontSize = 15
  const maxTechWidth = 735
  const pills: { label: string; x: number; w: number }[] = []
  let cursorX = padX

  for (const tech of project.tech.slice(0, MAX_TECH_PILLS)) {
    const w = Math.ceil(estimateTextWidth(tech, pillFontSize) + 28)
    if (cursorX - padX + w > maxTechWidth && pills.length > 0) break
    pills.push({ label: tech, x: cursorX, w })
    cursorX += w + 10
  }

  const titleSvg = titleLines
    .map(
      (line, idx) =>
        `<text x="${padX}" y="${titleStartY + idx * titleLineHeight}" font-family="Poppins, sans-serif" font-size="${titleFontSize}" font-weight="700" fill="#0F172A" letter-spacing="-0.8">${escapeXml(line)}</text>`,
    )
    .join('\n    ')

  const taglineSvg = taglineLines
    .map(
      (line, idx) =>
        `<text x="${padX}" y="${taglineStartY + idx * taglineLineHeight}" font-family="Poppins, sans-serif" font-size="${taglineFontSize}" font-weight="400" fill="#334155">${escapeXml(line)}</text>`,
    )
    .join('\n    ')

  const pillsSvg = pills
    .map(
      (pill) => `
    <g>
      <rect x="${pill.x}" y="${pillY}" width="${pill.w}" height="${pillH}" rx="19" fill="#F1F5F9" stroke="#CBD5E1" stroke-width="1" />
      <text x="${pill.x + pill.w / 2}" y="${pillY + 24}" text-anchor="middle" font-family="Poppins, sans-serif" font-size="${pillFontSize}" font-weight="500" fill="#1E293B">${escapeXml(pill.label)}</text>
    </g>`,
    )
    .join('')

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">
  <defs>
    <linearGradient id="bg-grad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#F6FAFD" />
      <stop offset="55%" stop-color="#EBF3F9" />
      <stop offset="100%" stop-color="#DFECF5" />
    </linearGradient>
    <radialGradient id="accent-wash" cx="92%" cy="10%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.14" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
    <clipPath id="card-clip">
      <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="20" />
    </clipPath>
  </defs>

  <!-- Canvas -->
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#bg-grad)" />
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#accent-wash)" />

  <!-- Editorial card -->
  <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="20" fill="#FFFFFF" fill-opacity="0.88" stroke="#CBD5E1" stroke-opacity="0.75" stroke-width="1.25" />

  <!-- Accent strip clipped cleanly to the card's left edge -->
  <g clip-path="url(#card-clip)">
    <rect x="${cardX}" y="${cardY}" width="10" height="${cardH}" fill="${accent}" />
  </g>

  <!-- Header row: category pill + date range + site domain -->
  <rect x="${badgeX}" y="${badgeY}" width="${badgeW}" height="${badgeH}" rx="16" fill="${accent}" fill-opacity="0.10" stroke="${accent}" stroke-opacity="0.30" stroke-width="1" />
  <text x="${badgeX + badgeW / 2}" y="${badgeY + 21}" text-anchor="middle" font-family="Poppins, sans-serif" font-size="${badgeFontSize}" font-weight="600" fill="${accent}" letter-spacing="1.3">${escapeXml(typeLabel)}</text>

  <text x="${badgeX + badgeW + 18}" y="${badgeY + 21}" font-family="Poppins, sans-serif" font-size="16" font-weight="500" fill="#64748B">${escapeXml(dateRange)}</text>

  <text x="${rightX}" y="${badgeY + 21}" text-anchor="end" font-family="Poppins, sans-serif" font-size="18" font-weight="600" fill="#0671A4">${SITE_LABEL}</text>

  <!-- Title & tagline -->
  <g>
    ${titleSvg}
    ${taglineSvg}
  </g>

  <!-- Role row -->
  <g>
    <rect x="${padX}" y="${roleY - 12}" width="10" height="10" rx="2.5" fill="${accent}" />
    <text x="${padX + 20}" y="${roleY - 2}" font-family="Poppins, sans-serif" font-size="13" font-weight="600" fill="#64748B" letter-spacing="1.2">${roleLabel}</text>
    <text x="${padX + 74}" y="${roleY - 1}" font-family="Poppins, sans-serif" font-size="19" font-weight="500" fill="#1E293B">${escapeXml(roleText)}</text>
  </g>

  <!-- Footer hairline -->
  <line x1="${padX}" y1="${footerDividerY}" x2="${rightX}" y2="${footerDividerY}" stroke="#CBD5E1" stroke-opacity="0.85" stroke-width="1" />

  <!-- Tech stack pills -->
  <g>${pillsSvg}
  </g>

  <!-- Author & route signature -->
  <text x="${rightX}" y="525" text-anchor="end" font-family="Poppins, sans-serif" font-size="17" font-weight="600" fill="#0F172A">${AUTHOR_LABEL}</text>
  <text x="${rightX}" y="548" text-anchor="end" font-family="Poppins, sans-serif" font-size="14" font-weight="400" fill="#64748B">/projects/${escapeXml(project.slug)}</text>
</svg>
`
}

function contentHash(project: Project): string {
  const payload = JSON.stringify({
    v: TEMPLATE_VERSION,
    slug: project.slug,
    title: project.title,
    tagline: project.tagline,
    role: project.role,
    type: project.type,
    start: project.start,
    end: project.end ?? null,
    accent: project.brand.color,
    tech: project.tech.slice(0, MAX_TECH_PILLS),
  })
  return crypto.createHash('sha256').update(payload).digest('hex')
}

function resolveFontConfig(): { fontFiles: string[]; loadSystemFonts: boolean } {
  const existing = POPPINS_FONT_FILES.filter((f) => fs.existsSync(f))
  if (existing.length > 0) {
    return { fontFiles: existing, loadSystemFonts: false }
  }
  return { fontFiles: [], loadSystemFonts: true }
}

export function generateProjectOgCards(
  projectList: readonly Project[],
  outDir: string,
  cacheDir: string = DEFAULT_CACHE_DIR,
): { generated: number; cached: number } {
  const ogOutDir = path.join(outDir, 'og')
  fs.mkdirSync(ogOutDir, { recursive: true })
  fs.mkdirSync(cacheDir, { recursive: true })

  const fontConfig = resolveFontConfig()
  let generated = 0
  let cached = 0

  for (const project of projectList) {
    const hash = contentHash(project)
    const cacheFile = path.join(cacheDir, `${project.slug}-${hash.slice(0, 16)}.png`)
    const destFile = path.join(ogOutDir, `${project.slug}.png`)

    if (fs.existsSync(cacheFile)) {
      fs.copyFileSync(cacheFile, destFile)
      cached++
      continue
    }

    const svg = renderProjectOgSvg(project)
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: OG_WIDTH },
      font: {
        fontFiles: fontConfig.fontFiles,
        loadSystemFonts: fontConfig.loadSystemFonts,
        defaultFontFamily: 'Poppins',
      },
    })
    const pngData = resvg.render()
    const pngBuffer = pngData.asPng()

    fs.writeFileSync(cacheFile, pngBuffer)
    fs.writeFileSync(destFile, pngBuffer)
    generated++
  }

  return { generated, cached }
}
