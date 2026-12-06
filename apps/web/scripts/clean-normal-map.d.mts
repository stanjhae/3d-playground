// Typings for the helpers the unit tests use (src/lib/pattern-bake-finish.test.ts).
type GlbJson = { bufferViews: Array<{ byteOffset?: number; byteLength: number; buffer?: number }>; buffers: Array<{ byteLength: number }>; [key: string]: unknown }

export function readGlb(bytes: Uint8Array): { json: GlbJson; bin: Uint8Array }
export function replaceBufferView(input: { json: GlbJson; bin: Uint8Array; viewIndex: number; replacement: Uint8Array }): Uint8Array
export function stitchNormals(input: { rgba: ArrayLike<number>; width: number; height: number; low?: number; high?: number; strength?: number }): Uint8Array
