/** Types for js-aruco2 (untyped CommonJS): the parts `markers.ts` uses. */
declare module 'js-aruco2' {
  export type ArucoCorner = { x: number; y: number }
  export type ArucoMarker = { id: number; corners: ArucoCorner[]; hammingDistance: number }
  export type ArucoImage = { width: number; height: number; data: Uint8ClampedArray | Uint8Array }

  const aruco: {
    AR: {
      Detector: new (config?: { dictionaryName?: string; maxHammingDistance?: number }) => { detect(image: ArucoImage): ArucoMarker[] }
      Dictionary: new (name: string) => { codeList: string[]; markSize: number; tau: number }
    }
  }
  export default aruco
}
