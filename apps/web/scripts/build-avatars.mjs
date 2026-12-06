#!/usr/bin/env node
/**
 * Builds the studio's two figures, public/models/avatars/{male,female}.glb,
 * from Quaternius's "Universal Base Characters" (CC0; the free Standard
 * download, https://quaternius.itch.io/universal-base-characters). See
 * public/third-party-notices.txt.
 *
 *   node scripts/build-avatars.mjs "<unzipped pack>/Universal Base Characters[Standard]"
 *
 * The pack's figures are restyled to the house look, not shipped as they come:
 * - their textures (skin painting, underwear, normal maps) are dropped for
 *   flat matte colours: a pale clay skin that sits with the studio's paper
 *   and ink, ink hair and brows, and a tone-on-tone base layer;
 * - their sculpted muscle is smoothed away (Taubin smoothing, which keeps
 *   volume), the face and hands only lightly, for a calm shop-mannequin body;
 * - each wears one neat hairstyle from the pack, bound to the same skeleton;
 * - the mesh is simplified to under 15k triangles and Draco-compressed.
 *
 * The rig and its T-pose rest are kept: `AvatarBody` poses the arms and legs
 * at runtime, as each garment's sleeves and trouser legs need (`armFrame`,
 * `legFrame` in avatar-geometry.ts), and scales the figure per preset.
 */
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { mergeDocuments, prune, dedup, simplify, draco, weld } from '@gltf-transform/functions'
import draco3d from 'draco3dgltf'
import { MeshoptSimplifier } from 'meshoptimizer'

import { io, readUntextured } from './avatars/load.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public/models/avatars')
const pack = process.argv[2]

if (!pack) {
  console.error('usage: node scripts/build-avatars.mjs "<unzipped pack>/Universal Base Characters[Standard]"')
  process.exit(1)
}

await MeshoptSimplifier.ready
io.registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
})

/** The house colours (linear-ish sRGB 0–1, as glTF wants them, converted below). */
const PALETTE = {
  // A pale clay: warm enough to read as skin, light enough to sit with paper (#fcfcfd) and ink (#0b0d12).
  skin: '#d9cabb',
  // The base layer, a shade under the skin: modest without drawing the eye.
  base: '#bfae9e',
  hair: '#2b2e35',
  brows: '#3a3d44',
  iris: '#2b2e35',
  sclera: '#f3f0ea',
}

/**
 * How much of the shoulders' height above the chest is taken off (0 keeps
 * it). The pack's shoulders stand 7 cm (male) and 4 cm (female) above the
 * procedural body's, which every garment's straps and shoulder seams were
 * seated on (`MODEL_SHOULDER_LIFT`): a calmer, sloping shoulder meets them.
 */
const SHOULDER_SLOPE = { male: 0.38, female: 0.3 }

/** The superhero figures' arms are slimmed towards the bone (1 keeps them). */
const ARM_SLIM = { male: 0.84, female: 0.93 }

const BUILDS = {
  male: { body: 'Superhero_Male_FullBody.gltf', hair: 'Hair_SimpleParted.gltf' },
  female: { body: 'Superhero_Female_FullBody.gltf', hair: 'Hair_Buns.gltf' },
}

/** Most triangles a figure may have (hair, brows and eyes included). */
const MAX_TRIANGLES = 15000

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function hexToLinear(hex) {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => srgbToLinear(v / 255))
}

function matte(doc, name, hex) {
  return doc
    .createMaterial(name)
    .setBaseColorFactor([...hexToLinear(hex), 1])
    .setRoughnessFactor(name === 'Eyes' ? 0.35 : 0.88)
    .setMetallicFactor(0)
}

/** Keeps only what a matte skinned figure draws with. */
function stripAttributes(prim) {
  for (const semantic of prim.listSemantics()) {
    if (!['POSITION', 'NORMAL', 'JOINTS_0', 'WEIGHTS_0'].includes(semantic)) {
      prim.setAttribute(semantic, null)
    }
  }
}

function dominantJoints(prim, jointNames) {
  const joints = prim.getAttribute('JOINTS_0')
  const weights = prim.getAttribute('WEIGHTS_0')
  const j = [0, 0, 0, 0]
  const w = [0, 0, 0, 0]
  const names = []
  for (let i = 0; i < joints.getCount(); i += 1) {
    joints.getElement(i, j)
    weights.getElement(i, w)
    let best = 0
    for (let k = 1; k < 4; k += 1) if (w[k] > w[best]) best = k
    names.push(jointNames[j[best]])
  }
  return names
}

/** How strongly each part is smoothed: the body fully, the face and hands lightly. */
function smoothStrength(joint) {
  if (/^Head$/.test(joint)) return 0.25
  if (/^(hand|index|middle|ring|pinky|thumb)/.test(joint)) return 0.15
  if (/^(foot|ball)/.test(joint)) return 0.5
  return 1
}

/**
 * Taubin smoothing (λ|μ), on vertices welded by position so UV seams stay
 * shut. Smooths the sculpted muscle away without shrinking the body.
 */
function smoothBody(prim, strengths, { iterations = 14, lambda = 0.5, mu = -0.53 } = {}) {
  const position = prim.getAttribute('POSITION')
  const count = position.getCount()
  const array = position.getArray()
  const key = new Map()
  const cluster = new Int32Array(count)
  let clusters = 0
  for (let i = 0; i < count; i += 1) {
    const k = `${array[i * 3].toFixed(5)},${array[i * 3 + 1].toFixed(5)},${array[i * 3 + 2].toFixed(5)}`
    let c = key.get(k)
    if (c === undefined) {
      c = clusters
      clusters += 1
      key.set(k, c)
    }
    cluster[i] = c
  }
  const neighbours = Array.from({ length: clusters }, () => new Set())
  const index = prim.getIndices().getArray()
  for (let t = 0; t < index.length; t += 3) {
    const a = cluster[index[t]]
    const b = cluster[index[t + 1]]
    const c = cluster[index[t + 2]]
    neighbours[a].add(b).add(c)
    neighbours[b].add(a).add(c)
    neighbours[c].add(a).add(b)
  }
  const p = new Float64Array(clusters * 3)
  const strength = new Float64Array(clusters)
  for (let i = 0; i < count; i += 1) {
    const c = cluster[i]
    p.set([array[i * 3], array[i * 3 + 1], array[i * 3 + 2]], c * 3)
    strength[c] = Math.max(strength[c], strengths[i])
  }
  const lists = neighbours.map((set) => [...set])
  const step = (factor) => {
    const next = new Float64Array(p)
    for (let c = 0; c < clusters; c += 1) {
      const list = lists[c]
      if (list.length === 0) continue
      let x = 0
      let y = 0
      let z = 0
      for (const n of list) {
        x += p[n * 3]
        y += p[n * 3 + 1]
        z += p[n * 3 + 2]
      }
      const f = factor * strength[c]
      next[c * 3] += f * (x / list.length - p[c * 3])
      next[c * 3 + 1] += f * (y / list.length - p[c * 3 + 1])
      next[c * 3 + 2] += f * (z / list.length - p[c * 3 + 2])
    }
    p.set(next)
  }
  for (let i = 0; i < iterations; i += 1) {
    step(lambda)
    step(mu)
  }
  for (let i = 0; i < count; i += 1) {
    const c = cluster[i]
    array[i * 3] = p[c * 3]
    array[i * 3 + 1] = p[c * 3 + 1]
    array[i * 3 + 2] = p[c * 3 + 2]
  }
  position.setArray(array)
}

/** Area-weighted smooth normals, shared across seams (welded by position). */
function smoothNormals(prim) {
  const position = prim.getAttribute('POSITION').getArray()
  const index = prim.getIndices().getArray()
  const count = position.length / 3
  const key = new Map()
  const cluster = new Int32Array(count)
  for (let i = 0; i < count; i += 1) {
    const k = `${position[i * 3].toFixed(5)},${position[i * 3 + 1].toFixed(5)},${position[i * 3 + 2].toFixed(5)}`
    if (!key.has(k)) key.set(k, key.size)
    cluster[i] = key.get(k)
  }
  const n = new Float64Array(key.size * 3)
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]]
    const ux = position[b * 3] - position[a * 3]
    const uy = position[b * 3 + 1] - position[a * 3 + 1]
    const uz = position[b * 3 + 2] - position[a * 3 + 2]
    const vx = position[c * 3] - position[a * 3]
    const vy = position[c * 3 + 1] - position[a * 3 + 1]
    const vz = position[c * 3 + 2] - position[a * 3 + 2]
    const nx = uy * vz - uz * vy
    const ny = uz * vx - ux * vz
    const nz = ux * vy - uy * vx
    for (const v of [a, b, c]) {
      const k = cluster[v] * 3
      n[k] += nx
      n[k + 1] += ny
      n[k + 2] += nz
    }
  }
  const normals = new Float32Array(count * 3)
  for (let i = 0; i < count; i += 1) {
    const k = cluster[i] * 3
    const len = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1
    normals[i * 3] = n[k] / len
    normals[i * 3 + 1] = n[k + 1] / len
    normals[i * 3 + 2] = n[k + 2] / len
  }
  prim.getAttribute('NORMAL').setArray(normals)
}

/**
 * Draws each arm in towards its bone (the T-pose arm runs along x, level
 * with its shoulder joint), as far as the skin hangs from the arm's bones, so
 * the shoulder blends in.
 */
function slimArms({ prim, skin, jointNames, slim }) {
  const joints = prim.getAttribute('JOINTS_0')
  const weights = prim.getAttribute('WEIGHTS_0')
  const position = prim.getAttribute('POSITION')
  const axis = {}
  for (const joint of skin.listJoints()) {
    if (/^upperarm_/.test(joint.getName())) {
      const [x, y, z] = joint.getWorldTranslation()
      axis[Math.sign(x)] = { y, z }
    }
  }
  const j = [0, 0, 0, 0]
  const w = [0, 0, 0, 0]
  const p = [0, 0, 0]
  for (let i = 0; i < position.getCount(); i += 1) {
    joints.getElement(i, j)
    weights.getElement(i, w)
    let arm = 0
    for (let k = 0; k < 4; k += 1) {
      if (/^(upperarm|lowerarm)_/.test(jointNames[j[k]])) arm += w[k]
    }
    if (arm === 0) continue
    position.getElement(i, p)
    const line = axis[Math.sign(p[0])]
    if (!line) continue
    const f = 1 - (1 - slim) * arm
    position.setElement(i, [p[0], line.y + (p[1] - line.y) * f, line.z + (p[2] - line.z) * f])
  }
}

/**
 * Lowers the shoulders: between the neck and the arm, the skin above the
 * chest (y 1.36 m) is drawn down by `slope` of its height. Over the top of
 * the arm the level it's drawn towards rises to the arm's own middle (the
 * shoulder joint's height), so the deltoid is only flattened a little, and
 * the effect fades out down the upper arm.
 */
function slopeShoulders({ prim, skin, slope }) {
  const position = prim.getAttribute('POSITION')
  const joint = skin.listJoints().find((entry) => /^upperarm_/.test(entry.getName())).getWorldTranslation()
  const p = [0, 0, 0]
  const ramp = (value, from, to) => Math.min(1, Math.max(0, (value - from) / (to - from)))
  const ease = (t) => t * t * (3 - 2 * t)
  for (let i = 0; i < position.getCount(); i += 1) {
    position.getElement(i, p)
    const x = Math.abs(p[0])
    const base = 1.36 + (joint[1] - 1.36) * ease(ramp(x, Math.abs(joint[0]) - 0.07, Math.abs(joint[0]) + 0.02))
    if (p[1] <= base) continue
    const across = ease(ramp(x, 0.07, 0.12)) * (1 - ease(ramp(x, Math.abs(joint[0]) + 0.04, Math.abs(joint[0]) + 0.2)))
    if (across === 0) continue
    position.setElement(i, [p[0], base + (p[1] - base) * (1 - slope * across), p[2]])
  }
}

/**
 * Brings the female figure's bust in by a quarter, from a plane just in
 * front of the breastbone, fading out round it: the pack's superhero bust is
 * fuller than a shop mannequin's, and fuller than the garments are cut for.
 */
function softenBust(prim) {
  const position = prim.getAttribute('POSITION')
  const p = [0, 0, 0]
  const plane = 0.03
  for (let i = 0; i < position.getCount(); i += 1) {
    position.getElement(i, p)
    if (p[2] <= plane) continue
    const dy = Math.abs(p[1] - 1.27) / 0.1
    const dx = Math.abs(p[0]) / 0.17
    if (dy >= 1 || dx >= 1) continue
    const fade = (1 - dy * dy) * (1 - dx * dx * dx * dx)
    position.setElement(i, [p[0], p[1], plane + (p[2] - plane) * (1 - 0.25 * fade)])
  }
}

/** Gives each eyeball a dark iris looking ahead (+z) in a pale white. */
function paintEyes({ doc, rootNode }) {
  const iris = hexToLinear(PALETTE.iris)
  const sclera = hexToLinear(PALETTE.sclera)
  for (const mesh of rootNode.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== 'Eyes') continue
      const position = prim.getAttribute('POSITION')
      const count = position.getCount()
      const centre = { [-1]: [0, 0, 0, 0], 1: [0, 0, 0, 0] }
      const p = [0, 0, 0]
      for (let i = 0; i < count; i += 1) {
        position.getElement(i, p)
        const c = centre[p[0] < 0 ? -1 : 1]
        c[0] += p[0]
        c[1] += p[1]
        c[2] += p[2]
        c[3] += 1
      }
      const colors = new Float32Array(count * 3)
      for (let i = 0; i < count; i += 1) {
        position.getElement(i, p)
        const c = centre[p[0] < 0 ? -1 : 1]
        const d = [p[0] - c[0] / c[3], p[1] - c[1] / c[3], p[2] - c[2] / c[3]]
        const len = Math.hypot(...d) || 1
        colors.set(d[2] / len > 0.82 ? iris : sclera, i * 3)
      }
      prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(colors).setBuffer(rootNode.listBuffers()[0]))
    }
  }
}

/**
 * Where the base layer is worn, in the T-pose rest (metres, y up, facing +z):
 * a brief for both, a bandeau over the bust for the female figure.
 */
function wearsBaseLayer({ build, x, y, z, joint }) {
  const torso = /^(pelvis|spine|thigh)/.test(joint)
  if (!torso) return false
  const crotch = build === 'female' ? 0.86 : 0.87
  if (/^thigh/.test(joint)) {
    // The brief's legs cut up over the hip, high at the side.
    return y > crotch - 0.03 + Math.min(0.09, Math.abs(x) * 0.5)
  }
  if (y < (build === 'female' ? 1.02 : 1.0) && y > crotch - 0.05) return true
  return build === 'female' && y > 1.24 && y < 1.33 && (z > -0.02 || Math.abs(x) > 0.1)
}

async function buildFigure(build) {
  const spec = BUILDS[build]
  const doc = await readUntextured(join(pack, 'Base Characters/Godot - UE', spec.body))
  const rootNode = doc.getRoot()
  const skin = rootNode.listSkins()[0]
  const jointNames = skin.listJoints().map((joint) => joint.getName())

  // The hairstyle, rigged to the same skeleton by name.
  const hairDoc = await readUntextured(join(pack, 'Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)', spec.hair))
  const hairJointNames = hairDoc.getRoot().listSkins()[0].listJoints().map((joint) => joint.getName())
  const hairMeshes = new Set(hairDoc.getRoot().listMeshes())
  mergeDocuments(doc, hairDoc)
  const hairSkin = rootNode.listSkins().find((entry) => entry !== skin)
  const armature = rootNode.listScenes()[0].listChildren().find((node) => node.listChildren().some((child) => child.getSkin() === skin))

  const materials = {
    Skin: matte(doc, 'Skin', PALETTE.skin),
    Hair: matte(doc, 'Hair', PALETTE.hair),
    Brows: matte(doc, 'Brows', PALETTE.brows),
    Eyes: matte(doc, 'Eyes', '#ffffff'),
  }

  for (const node of rootNode.listNodes()) {
    const mesh = node.getMesh()
    if (!mesh) continue
    const isHair = node.getSkin() === hairSkin || [...hairMeshes].some((m) => m.getName() === mesh.getName() && node.getSkin() !== skin)
    for (const prim of mesh.listPrimitives()) {
      const was = prim.getMaterial()?.getName() ?? ''
      stripAttributes(prim)
      if (isHair) {
        // Re-point the hair's joints at the body's skin.
        const joints = prim.getAttribute('JOINTS_0')
        const j = [0, 0, 0, 0]
        for (let i = 0; i < joints.getCount(); i += 1) {
          joints.getElement(i, j)
          joints.setElement(i, j.map((value) => Math.max(0, jointNames.indexOf(hairJointNames[value]))))
        }
        prim.setMaterial(materials.Hair)
      } else if (/Eyes/.test(was)) {
        prim.setMaterial(materials.Eyes)
      } else if (/Hair/.test(was)) {
        prim.setMaterial(materials.Brows)
      } else {
        prim.setMaterial(materials.Skin)
      }
    }
    if (isHair) {
      node.setSkin(skin)
      armature.addChild(node)
      node.setName('Hair')
    } else if (node.getSkin() === skin && mesh.listPrimitives()[0].getMaterial() === materials.Skin) {
      node.setName('Body')
      mesh.setName('Body')
    }
  }

  // Drop the hair file's own skeleton.
  for (const scene of rootNode.listScenes().slice(1)) scene.dispose()
  for (const node of rootNode.listScenes()[0].listChildren()) {
    if (node !== armature) node.dispose()
  }
  hairSkin?.listJoints().forEach((joint) => joint.dispose())
  hairSkin?.dispose()

  await doc.transform(weld(), prune(), dedup())

  // Restyle the body: smooth the muscle away, then the base layer.
  const body = rootNode.listMeshes().find((mesh) => mesh.getName() === 'Body')
  const prim = body.listPrimitives()[0]
  const joints = dominantJoints(prim, jointNames)
  smoothBody(prim, joints.map(smoothStrength))
  slimArms({ prim, skin, jointNames, slim: ARM_SLIM[build] })
  if (build === 'female') softenBust(prim)
  slopeShoulders({ prim, skin, slope: SHOULDER_SLOPE[build] })
  smoothNormals(prim)
  paintEyes({ doc, rootNode })

  const position = prim.getAttribute('POSITION')
  const colors = new Float32Array(position.getCount() * 3)
  const skinColor = hexToLinear(PALETTE.skin)
  const baseColor = hexToLinear(PALETTE.base)
  const p = [0, 0, 0]
  for (let i = 0; i < position.getCount(); i += 1) {
    position.getElement(i, p)
    const tone = wearsBaseLayer({ build, x: p[0], y: p[1], z: p[2], joint: joints[i] }) ? baseColor : skinColor
    // Multiplied with the material's own colour, which is white for the body.
    colors.set(tone, i * 3)
  }
  prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(colors).setBuffer(rootNode.listBuffers()[0]))
  materials.Skin.setBaseColorFactor([1, 1, 1, 1])

  // Within budget: simplify the body until the whole figure fits.
  const triangles = () => rootNode.listMeshes().reduce((sum, mesh) => sum + mesh.listPrimitives().reduce((s, entry) => s + entry.getIndices().getCount() / 3, 0), 0)
  const others = triangles() - prim.getIndices().getCount() / 3
  const ratio = Math.min(1, (MAX_TRIANGLES * 0.97 - others) / (prim.getIndices().getCount() / 3))
  if (ratio < 1) {
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.002, lockBorder: true }))
  }

  await doc.transform(prune(), draco({ method: 'edgebreaker', quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8 }))

  // One buffer, as a GLB holds.
  const [buffer, ...extra] = rootNode.listBuffers()
  for (const accessor of rootNode.listAccessors()) accessor.setBuffer(buffer)
  for (const entry of extra) entry.dispose()

  mkdirSync(out, { recursive: true })
  const file = join(out, `${build}.glb`)
  await io.write(file, doc)
  console.log(`${build}: ${triangles()} triangles → ${file}`)
  for (const node of rootNode.listNodes().filter((entry) => entry.getMesh())) {
    console.log(`  ${node.getName()}: ${node.getMesh().listPrimitives().map((entry) => `${entry.getMaterial()?.getName()} ${entry.getIndices().getCount() / 3}`).join(', ')}${node.getSkin() ? ' (skinned)' : ''}`)
  }
}

for (const build of Object.keys(BUILDS)) {
  await buildFigure(build)
}
