import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

const VIRTUAL_ID = 'virtual:build-meta'
const RESOLVED_VIRTUAL_ID = `\0${VIRTUAL_ID}`

export interface LeanTheoremMeta {
  name: string
  section: string
  doc: string
  line: number
}

export interface BuildMeta {
  commit: string
  commitShort: string
  builtAt: string
  wasm: {
    path: string
    bytes: number
    sha256: string
  }
  lean: {
    file: string
    toolchain: string
    sorryCount: number
    theorems: LeanTheoremMeta[]
  }
}

function readGitCommit(root: string): { commit: string; commitShort: string } {
  const envSha = process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.GITHUB_SHA
  if (envSha && /^[0-9a-f]{7,40}$/i.test(envSha)) {
    return { commit: envSha, commitShort: envSha.slice(0, 7) }
  }
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    return { commit, commitShort: commit.slice(0, 7) }
  } catch {
    return { commit: 'unknown', commitShort: 'dev' }
  }
}

function readWasmMeta(root: string): BuildMeta['wasm'] {
  const wasmFile = resolve(root, 'public/sim.wasm')
  if (!existsSync(wasmFile)) {
    return { path: '/sim.wasm', bytes: 0, sha256: '' }
  }
  const buf = readFileSync(wasmFile)
  const sha256 = createHash('sha256').update(buf).digest('hex')
  return {
    path: '/sim.wasm',
    bytes: buf.byteLength,
    sha256,
  }
}

function parseLeanProofs(root: string): BuildMeta['lean'] {
  const leanFile = resolve(root, 'lean/PortfolioProofs.lean')
  const toolchainFile = resolve(root, 'lean/lean-toolchain')
  const toolchain = existsSync(toolchainFile)
    ? readFileSync(toolchainFile, 'utf8').trim()
    : 'lean4'

  if (!existsSync(leanFile)) {
    return { file: 'lean/PortfolioProofs.lean', toolchain, sorryCount: 0, theorems: [] }
  }

  const source = readFileSync(leanFile, 'utf8')
  const lines = source.split(/\r?\n/)
  const theorems: LeanTheoremMeta[] = []

  let currentSection = 'PortfolioProofs'
  let pendingDoc = ''
  let inDocComment = false
  let blockCommentDepth = 0
  let docBuffer: string[] = []
  let sorryCount = 0

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]
    const trimmed = raw.trim()

    // Track nested /- ... -/ block comments (excluding /-- doc comments and /-! section headers)
    // and strip -- line comments before counting real `sorry` tokens.
    let codePortion = ''
    let j = 0
    let depth = blockCommentDepth
    while (j < raw.length) {
      if (depth === 0 && raw[j] === '-' && raw[j + 1] === '-') {
        break
      }
      if (raw[j] === '/' && raw[j + 1] === '-') {
        depth += 1
        j += 2
        continue
      }
      if (depth > 0 && raw[j] === '-' && raw[j + 1] === '/') {
        depth -= 1
        j += 2
        continue
      }
      if (depth === 0) {
        codePortion += raw[j]
      }
      j += 1
    }
    blockCommentDepth = depth

    if (/\bsorry\b/.test(codePortion)) {
      sorryCount += 1
    }

    const sectionMatch = trimmed.match(/^\/-!\s*##\s*(.+?)\s*-\/$/)
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim()
      pendingDoc = ''
      continue
    }

    if (inDocComment) {
      const endIdx = trimmed.indexOf('-/')
      if (endIdx !== -1) {
        const beforeEnd = trimmed.slice(0, endIdx).trim()
        if (beforeEnd) docBuffer.push(beforeEnd)
        pendingDoc = docBuffer.join(' ').replace(/\s+/g, ' ').trim()
        docBuffer = []
        inDocComment = false
      } else if (trimmed) {
        docBuffer.push(trimmed)
      }
      continue
    }

    if (trimmed.startsWith('/--')) {
      const rest = trimmed.slice(3)
      const endIdx = rest.indexOf('-/')
      if (endIdx !== -1) {
        pendingDoc = rest.slice(0, endIdx).replace(/\s+/g, ' ').trim()
      } else {
        inDocComment = true
        docBuffer = rest.trim() ? [rest.trim()] : []
      }
      continue
    }

    const theoremMatch = trimmed.match(/^(private\s+)?theorem\s+([A-Za-z0-9_']+)/)
    if (theoremMatch) {
      const isPrivate = Boolean(theoremMatch[1])
      const name = theoremMatch[2]
      if (!isPrivate) {
        theorems.push({
          name,
          section: currentSection,
          doc: pendingDoc || currentSection,
          line: i + 1,
        })
      }
      pendingDoc = ''
    }
  }

  return {
    file: 'lean/PortfolioProofs.lean',
    toolchain,
    sorryCount,
    theorems,
  }
}

function collectBuildMeta(root: string): BuildMeta {
  const { commit, commitShort } = readGitCommit(root)
  return {
    commit,
    commitShort,
    builtAt: new Date().toISOString(),
    wasm: readWasmMeta(root),
    lean: parseLeanProofs(root),
  }
}

export function buildMetaPlugin(): Plugin {
  let root = process.cwd()

  return {
    name: 'vite-build-meta',
    configResolved(config) {
      root = config.root
    },
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID
      return null
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return null
      const meta = collectBuildMeta(root)
      return `export const buildMeta = ${JSON.stringify(meta, null, 2)};\nexport default buildMeta;\n`
    },
  }
}
