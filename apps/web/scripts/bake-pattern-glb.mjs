// Bake a garment template's GLB from its pattern recipe (roadmap D0).
//
// A pattern recipe (`src/lib/pattern/templates.ts`) is draped on the
// neutral body by the same pure-TS cloth solver the studio runs in its
// worker (`drape-job.ts`), built into a scene by `pattern-scene.ts` (fabric
// UVs in `uv`, print UVs in `uv1` from each panel's frame), exported as a
// GLB with three's GLTFExporter (`uv1` becomes TEXCOORD_1), and then goes
// through the same slim steps as a real model:
//
//   1. scripts/simplify-parts.mjs   weld (and, with --body-ratio, simplify)
//   2. Draco, as every shipped model (in node: `compress` below)
//   3. scripts/build-template.mjs   "printUv": "keep": checks the print UVs,
//                                   writes the manifest (regions from the
//                                   frames, sha256, bounds, panel centres)
//
// The atlas packs the panel frames (millimetres) at one shared scale, so a
// mark of the same size reads the same size on every panel. The drape stays
// in the mannequin's frame (floor at y = 0), not seated on an older model.
//
// The output is deterministic: the same recipe, solver and tools give the
// same bytes, so a re-run leaves the sha256 as it was.
//
//   pnpm bake:pattern --template tee-crew-short --version 5
//   pnpm bake:pattern --template tee-crew-short --version 5 \
//     --glb public/models/<id>.glb --manifest src/lib/templates/<id>.ts
//
// By default it writes to .bake/<id>@<version>/ (git-ignored, never shipped).
// See docs/template-manifest.md, "Baked from a pattern".
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { dedup, draco, prune } from '@gltf-transform/functions'
import draco3d from 'draco3dgltf'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

import { bodyColliders } from '../src/lib/cloth/colliders.ts'
import { DRAPE_ENGINE_VERSION, SOLVER_VERSION, simulateCloth } from '../src/lib/cloth/solver.ts'
import { FABRICS, clothFromPattern } from '../src/lib/pattern/build-cloth.ts'
import { expandPieces } from '../src/lib/pattern/mirror.ts'
import { buildPatternScene } from '../src/lib/pattern/pattern-scene.ts'
import { patternFinishFor, patternPanelLabelsFor, patternTemplateFor } from '../src/lib/pattern/templates.ts'
import { resolveTemplate } from '../src/lib/template-manifest.ts'
import { atlasRects, packPanels } from './atlas-pack.mjs'
import { WRAP_ANCHORS, bakeColliders, closeSeams, clothNormals, creasedNormals, hemLevel, mirrorPartners, orientOutward, ribRidges, seamBendLinks, smoothCloth, smoothFreeEdges, subdividePieces, symmetrize, trimBelow, wrapAroundBody, zipSeams } from './pattern-bake-finish.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** Canonical sleeves name the wearer's side, render panels the camera's (as `build-template.mjs`). */
const RENDER_SIDE = { left: 'right', right: 'left' }

// GLTFExporter reads its binary through FileReader, which node lacks.
class NodeFileReader {
  result = null
  onloadend = null

  readAsArrayBuffer(blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = buffer
      this.onloadend?.()
    })
  }

  readAsDataURL(blob) {
    void blob.arrayBuffer().then((buffer) => {
      this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buffer).toString('base64')}`
      this.onloadend?.()
    })
  }
}

globalThis.FileReader ??= NodeFileReader

/**
 * A shipped model drapes finer than the studio's live drape (about 2,200
 * particles, quick on a phone): at 12 mm the armholes, necklines and hems
 * are smooth curves instead of 25–40 mm zigzags.
 */
export const BAKE_SPACING_MM = 12

/** A finer cloth takes longer to come to rest. */
const BAKE_MAX_SECONDS = 16

/**
 * The solver makes one pass over its links per substep, so a finer cloth
 * is a stretchier one at the same rate: at 12 mm and the live drape's 600
 * a second the dress sagged 10 cm. More substeps hold its length.
 */
const BAKE_SUBSTEPS = Number(process.env.BAKE_SUBSTEPS ?? 2400)

/** How far the cloth's stretch links are from their rest length, on average (1 is exact). */
function meanStretch({ positions, input }) {
  let sum = 0
  let count = 0

  for (let k = 0; k < input.rest.length; k += 1) {
    if (input.compliance[k] > 5e-6) continue
    const a = input.links[k * 2] * 3
    const b = input.links[k * 2 + 1] * 3
    sum += Math.hypot(positions[a] - positions[b], positions[a + 1] - positions[b + 1], positions[a + 2] - positions[b + 2]) / input.rest[k]
    count += 1
  }

  return sum / count
}

/**
 * Drape a recipe on the neutral body, synchronously, with the studio's own
 * solver, then finish it for shipping (`pattern-bake-finish.mjs`): pieces
 * wound to face out, the drape made symmetric, free edges and cloth
 * smoothed, seams closed, and normals shared across them.
 */
export function drapeRecipe({ pattern, spacing = BAKE_SPACING_MM, finish = {} }) {
  // The bake makes its own dress form from the flat drape body, and wraps its own rows.
  const pieces = expandPieces({ pattern })
  // Trousers and shorts (every piece from the hips down, sewn up an inseam) take the form's seat and thighs.
  const legs = pieces.every((piece) => /^(hip|leg)-/.test(piece.place.anchor)) && pattern.seams.some((seam) => /^inseam/.test(seam.id))
  const built = clothFromPattern({ pattern, colliders: bakeColliders({ colliders: bodyColliders({ shape: 'flat' }), legs }), spacing, shape: 'flat' })
  // An outer layer stands off an inner one (a jacket over trousers). A
  // bodice sewn to its own skirt is one garment, not two layers: held 8 mm
  // apart, the waist seam could never close (the dress's 12 mm gap).
  const lower = new Set(pieces.flatMap((piece, index) => (/^(hip|leg)-/.test(piece.place.anchor) ? [index] : [])))
  const sewnAcross = pattern.seams.some((seam) => {
    const a = pieces.findIndex((piece) => piece.id === seam.a.piece)
    const b = pieces.findIndex((piece) => piece.id === seam.b.piece)
    return lower.has(a) !== lower.has(b)
  })
  const facing = new Map(pieces.flatMap((piece, index) => (piece.place.wrap === 'plane' && WRAP_ANCHORS[piece.place.anchor] ? [[index, WRAP_ANCHORS[piece.place.anchor]]] : [])))
  const across = seamBendLinks({
    flat: built.flat,
    triangles: built.triangles,
    stitches: built.input.stitches,
    pieceOf: built.pieceOf,
    bendOf: (index) => FABRICS[pieces[index].fabric ?? 'jersey'].bend,
  })
  const input = {
    ...built.input,
    links: Uint32Array.from([...built.input.links, ...across.links]),
    rest: Float64Array.from([...built.input.rest, ...across.rest]),
    compliance: Float64Array.from([...built.input.compliance, ...across.compliance]),
    positions: wrapAroundBody({ positions: built.input.positions, pieceOf: built.pieceOf, facing }),
    ...(sewnAcross ? { layerOffset: undefined } : {}),
  }
  const result = simulateCloth(input, { maxSeconds: BAKE_MAX_SECONDS, substepsPerSecond: BAKE_SUBSTEPS })
  const stitches = built.input.stitches
  const { indices } = orientOutward({ positions: result.positions, indices: built.triangles, pieceOf: built.pieceOf })
  const partners = mirrorPartners({ start: built.input.positions, flat: built.flat, pieceOf: built.pieceOf, indices: built.triangles })
  let positions = symmetrize({ positions: result.positions, flat: built.flat, indices, pieceOf: built.pieceOf, partners }).positions
  const closed = closeSeams({ positions, stitches })
  positions = smoothFreeEdges({ positions: closed.positions, indices, stitches })
  positions = smoothCloth({ positions, indices, stitches })
  // Smoothing can tip the drape a hair off true; one more mirror pass keeps it exact.
  positions = symmetrize({ positions, flat: built.flat, indices, pieceOf: built.pieceOf, partners }).positions
  positions = closeSeams({ positions, stitches }).positions
  // A level hem: trimmed at one height all round, as a dressmaker would.
  const level = hemLevel({ positions, indices, stitches, pieceOf: built.pieceOf, pieces: new Set(facing.keys()) })
  const trimmed = level === null ? { positions, flat: built.flat, pieceOf: built.pieceOf, indices } : trimBelow({ positions, flat: built.flat, indices, pieceOf: built.pieceOf, height: level })
  const detailed = finishDetail({ trimmed, pieceIds: built.pieceIds, finish })
  const out = Float32Array.from(detailed.positions)

  return {
    positions: out,
    normals: detailed.normals ?? clothNormals({ positions: out, indices: detailed.indices }),
    indices: detailed.indices,
    flat: Float32Array.from(detailed.flat),
    pieceOf: Uint16Array.from(detailed.pieceOf),
    pieceIds: built.pieceIds,
    solverVersion: SOLVER_VERSION,
    engineVersion: DRAPE_ENGINE_VERSION,
    settled: result.settled,
    seconds: result.seconds,
    stitchGap: closed.widestGap,
    stretch: meanStretch({ positions: result.positions, input: built.input }),
  }
}

/**
 * A recipe's own finish (`Recipe.finish`): rib pieces split finer and
 * ridged, then the named seams creased. Without one the drape is as it was.
 */
function finishDetail({ trimmed, pieceIds, finish }) {
  const indexOf = (id) => {
    const at = pieceIds.indexOf(id)
    if (at === -1) throw new Error(`The recipe's finish names a piece it lacks: ${id}`)
    return at
  }
  let mesh = trimmed
  const ribs = new Set((finish.ribs ?? []).map(indexOf))

  if (ribs.size > 0) {
    mesh = subdividePieces({ ...mesh, pieces: ribs })
    mesh = { ...mesh, positions: ribRidges({ ...mesh, pieces: ribs }) }
  }

  if (!finish.creases?.length) {
    return mesh
  }

  const pairs = finish.creases.map(([a, b]) => [indexOf(a), indexOf(b)])
  const creases = new Set(pairs.map(([a, b]) => `${a}|${b}`))
  // A gathered or finer side leaves hairline cracks at the seam: close them with cloth.
  const zipped = zipSeams({ positions: mesh.positions, indices: mesh.indices, pieceOf: mesh.pieceOf, pairs })
  const { positions, normals } = creasedNormals({ positions: mesh.positions, indices: zipped.indices, pieceOf: mesh.pieceOf, creases, onSeam: zipped.onSeam, ...(finish.creaseDepthMm === undefined ? {} : { depthMm: finish.creaseDepthMm }) })
  return { ...mesh, indices: zipped.indices, positions, normals }
}

const PANEL_ORDER = ['front', 'back', 'left', 'right']
const panelRank = (id) => (PANEL_ORDER.includes(id) ? PANEL_ORDER.indexOf(id) : PANEL_ORDER.length)

/** Print panels from the pattern frames, packed into the atlas at one shared scale. */
export function framePanels({ pattern, frames, atlas, labels = {} }) {
  // The tee's order (front, back, then the sleeves), then any other panels as the recipe lists them.
  const ids = Object.keys(frames).sort((a, b) => panelRank(a) - panelRank(b))
  const { placed } = packPanels({ boxes: ids.map((id) => frames[id]), size: atlas })
  const rects = atlasRects({ placed, size: atlas })
  return ids.map((id, index) => ({
    id,
    label: labels[id] ?? pattern.pieces.find((piece) => piece.panel === id)?.label ?? id,
    renderPanel: RENDER_SIDE[id] ?? id,
    mesh: 'body-pattern',
    uv: rects[index],
    frame: frames[id],
  }))
}

/** The draped recipe as GLB bytes, before the slim steps. */
export async function bakeRawGlb({ templateId, version, atlas = 2048, spacing, color = '#ffffff' }) {
  const template = patternTemplateFor({ templateId, templateVersion: version })
  if (!template) throw new Error(`No pattern recipe for ${templateId}@${version} (src/lib/pattern/templates.ts)`)

  const { pattern, frames } = template
  const mesh = drapeRecipe({ pattern, spacing, finish: patternFinishFor({ templateId, templateVersion: version }) })
  const panels = framePanels({ pattern, frames, atlas, labels: patternPanelLabelsFor({ templateId, templateVersion: version }) })
  const render = { pattern, renderPanels: Object.fromEntries(panels.map((panel) => [panel.id, panel.renderPanel])) }
  const panelUv = Object.fromEntries(panels.map((panel) => [panel.renderPanel, panel.uv]))
  const scene = buildPatternScene({ mesh, render, panelUv, color, seat: [0, 0, 0] })
  scene.updateMatrixWorld(true)

  const glb = await new GLTFExporter().parseAsync(scene, { binary: true })
  return { glb: new Uint8Array(glb), panels, settled: mesh.settled, seconds: mesh.seconds, vertices: mesh.positions.length / 3, stretch: mesh.stretch, stitchGap: mesh.stitchGap }
}

/**
 * Draco, as every shipped model, done here rather than through the
 * gltf-transform CLI (`compress-models.sh` fetches it with npx): the same
 * library the repo already installs, so a bake runs offline. A baked GLB has
 * no textures, and its print UVs (which no material samples) are kept.
 */
async function compress(file) {
  const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
    })
  const document = await io.read(file)
  await document.transform(dedup(), prune({ keepAttributes: true }), draco())
  await io.write(file, document)
}

function run(command, args) {
  execFileSync(command, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] })
}

async function main() {
  const { values } = parseArgs({
    options: {
      template: { type: 'string' },
      version: { type: 'string' },
      glb: { type: 'string' },
      manifest: { type: 'string' },
      garment: { type: 'string' },
      color: { type: 'string' },
      atlas: { type: 'string', default: '2048' },
      spacing: { type: 'string' },
      'body-ratio': { type: 'string', default: '1' },
      'no-compress': { type: 'boolean', default: false },
    },
  })

  if (!values.template || !values.version) {
    console.error(
      'Usage: bake-pattern-glb.mjs --template <id> --version <n> [--glb <out.glb>] [--manifest <out.ts>]\n' +
        '         [--garment <id>] [--color #hex] [--atlas 2048] [--spacing mm] [--body-ratio 1] [--no-compress]',
    )
    process.exit(1)
  }

  const templateId = values.template
  const version = Number(values.version)
  const recipe = `${templateId}@${version}`
  const scratch = join('.bake', recipe)
  const glbPath = values.glb ?? join(scratch, `${templateId}-v${version}.glb`)
  const manifestPath = values.manifest ?? join(scratch, `${templateId}-v${version}.ts`)
  // A template already in the archive keeps its garment and colour.
  const known = resolveTemplate({ id: templateId, version })
  const garmentId = values.garment ?? (known.ok ? known.manifest.garmentId : null)
  if (!garmentId) throw new Error(`${recipe} has no garment yet: pass --garment <id>`)
  const color = values.color ?? (known.ok ? known.manifest.material.color : '#ffffff')
  const atlas = Number(values.atlas)

  const glbOut = resolve(root, glbPath)
  const manifestOut = resolve(root, manifestPath)
  mkdirSync(dirname(glbOut), { recursive: true })
  mkdirSync(dirname(manifestOut), { recursive: true })
  const work = mkdtempSync(join(tmpdir(), 'bake-pattern-'))

  let baked
  try {
    // 1. Drape, build and export.
    baked = await bakeRawGlb({ templateId, version, atlas, spacing: values.spacing ? Number(values.spacing) : undefined, color })
    if (!baked.settled) console.warn(`warning: the drape did not settle in ${baked.seconds.toFixed(1)} s`)
    const raw = join(work, 'raw.glb')
    writeFileSync(raw, baked.glb)

    // 2. The slim steps every model takes.
    const slim = join(work, 'slim.glb')
    run('node', ['scripts/simplify-parts.mjs', '--src', raw, '--out', slim, '--body-ratio', values['body-ratio']])
    if (!values['no-compress']) await compress(slim)

    // 3. Manifest: regions from the frames, sha256 and bounds from the GLB.
    const spec = {
      $comment: `Baked by scripts/bake-pattern-glb.mjs from the ${recipe} pattern recipe.`,
      printUv: 'keep',
      recipe,
      templateId,
      version,
      garmentId,
      glb: slim,
      out: glbOut,
      // Served from public/ when shipped; a scratch bake is served from the repo root in dev.
      file: `/${relative(root, glbOut).replace(/^public\//, '')}`,
      manifest: manifestOut,
      generator: `scripts/bake-pattern-glb.mjs (${recipe})`,
      source: `the ${recipe} pattern recipe`,
      atlas,
      color,
      panels: baked.panels,
    }
    const specPath = join(work, 'pieces.json')
    writeFileSync(specPath, `${JSON.stringify(spec, null, 2)}\n`)
    run('node', ['scripts/build-template.mjs', '--pieces', specPath])
  } finally {
    rmSync(work, { recursive: true, force: true })
  }

  console.log(JSON.stringify({ recipe, glb: glbPath, manifest: manifestPath, vertices: baked.vertices, settled: baked.settled, seconds: baked.seconds, stretch: baked.stretch, stitchGap: baked.stitchGap }))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main()
}
