/**
 * The three.js classes the 3D views write as JSX elements (`<mesh>`,
 * `<directionalLight>`, ...), directly or through the drei components the
 * app uses.
 *
 * React Three Fiber's `<Canvas>` calls `extend(THREE)` with the whole
 * three namespace so that any element works, and that one call keeps every
 * class in three.js in the bundle: about 37 KiB gzip of loaders, helpers,
 * curves and materials nothing here draws. vite.config.ts swaps that call
 * for `extend()` with only these classes, in the build and in the dev
 * server's pre-bundled copy alike, so tests run what ships.
 *
 * Adding an element: add its class here. `three-catalogue.test.ts` scans
 * the source and the drei components for elements and fails when one is
 * missing, which would otherwise only show at runtime ("X is not part of
 * the THREE namespace").
 */
export const R3F_CATALOGUE = [
  'CircleGeometry',
  'DirectionalLight',
  'Group',
  'HemisphereLight',
  'Mesh',
  'MeshBasicMaterial',
  // drei's ContactShadows renders the shadow through its own camera.
  'OrthographicCamera',
  'PlaneGeometry',
  // drei's Html, for its occlusion plane.
  'ShaderMaterial',
] as const

/**
 * `extend(THREE)` rewritten to `extend({ Group: THREE.Group, ... })`. The
 * namespace import stays, so the rewrite needs nothing new resolved, and
 * static member access lets the bundler drop every other class.
 */
export function catalogueExtendCall({ classes }: { classes: readonly string[] }) {
  return `extend({ ${classes.map((name) => `${name}: THREE.${name}`).join(', ')} })`
}
