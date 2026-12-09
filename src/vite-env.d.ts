/// <reference types="vite/client" />

declare module 'virtual:build-meta' {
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

  export const buildMeta: BuildMeta
  export default buildMeta
}
