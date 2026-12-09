/**
 * Types for the Khronos glTF Validator (`gltf-validator`, untyped), which
 * `garment-glb-validator.test.ts` runs; it is not in the app bundle.
 */

declare module 'gltf-validator' {
  export type ValidatorMessage = { code: string; message: string; severity: 0 | 1 | 2 | 3; pointer?: string; offset?: number }
  export type ValidatorReport = {
    validatorVersion: string
    issues: { numErrors: number; numWarnings: number; numInfos: number; numHints: number; messages: ValidatorMessage[]; truncated: boolean }
    info?: Record<string, unknown>
  }
  export function validateBytes(data: Uint8Array, options?: { uri?: string; format?: 'glb' | 'gltf'; maxIssues?: number; ignoredIssues?: string[]; severityOverrides?: Record<string, number> }): Promise<ValidatorReport>
  export function version(): string
}
