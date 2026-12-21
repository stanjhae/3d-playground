// The ready-made prints, drawn from plain geometry: original to this
// project (CC0). Traditional motifs only (plaid, paisley, scallops, blooms);
// nothing here follows a brand's check, monogram or signature print.
import { P, circle, ellipse, path, place, poly, rect, rng, smoothClosed, starPoints } from '../graphics/draw.mjs'
import { SIZE, scatter, tiled } from './tile.mjs'

const ground = (fill) => rect(0, 0, SIZE, SIZE, `fill="${fill}"`)
const fill = (color) => `fill="${color}"`
const line = (color, width) => `fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"`

/** A leaf from its stem end up to its tip, `h` long and `w` wide. */
const leaf = (T, w, h) => path(T).M(0, 0).C(-w * 0.7, -h * 0.3, -w * 0.5, -h * 0.8, 0, -h).C(w * 0.5, -h * 0.8, w * 0.7, -h * 0.3, 0, 0).Z().d()

/** An open flower: `n` rounded petals round a middle. */
function flower(x, y, r, { petals = 5, petal, heart, vein, turn = 0 }) {
  let out = ''
  for (let i = 0; i < petals; i += 1) {
    const T = place(x, y, turn + (i * 360) / petals, r)
    out += P(path(T).M(0, 0).C(-0.62, -0.25, -0.62, -1, -0.12, -0.98).Q(0, -0.86, 0.12, -0.98).C(0.62, -1, 0.62, -0.25, 0, 0).Z().d(), fill(petal))
  }
  if (vein) {
    for (let i = 0; i < petals; i += 1) {
      const T = place(x, y, turn + (i * 360) / petals, r)
      out += P(path(T).M(0, -0.3).L(0, -0.68).d(), line(vein, Math.max(1.5, r * 0.05)))
    }
  }
  return out + circle(x, y, r * 0.24, fill(heart))
}

const bars = (list, along) =>
  list.map(([at, width, color, opacity = 1]) => (along ? rect(at, 0, width, SIZE, `fill="${color}" fill-opacity="${opacity}"`) : rect(0, at, SIZE, width, `fill="${color}" fill-opacity="${opacity}"`))).join('')

// ── Classic ──

const CLASSIC = [
  {
    id: 'autumn-plaid',
    label: 'Autumn plaid',
    tags: ['check', 'tartan', 'flannel', 'shirt', 'green', 'rust'],
    tile: 0.32,
    draw() {
      const sett = [[40, 120, '#2f5d4a', 0.75], [196, 22, '#f4e9d2', 0.8], [256, 120, '#a8472a', 0.7], [306, 20, '#2b2a33', 0.75], [430, 14, '#e0a83a', 0.95], [458, 14, '#e0a83a', 0.95]]
      return ground('#d9c19a') + bars(sett, true) + bars(sett.map(([at, width, color, opacity]) => [at, width, color, opacity * 0.72]), false)
    },
  },
  {
    id: 'harbour-stripe',
    label: 'Harbour stripe',
    tags: ['stripes', 'navy', 'red', 'nautical', 'summer'],
    tile: 0.3,
    draw: () => ground('#f7f1e3') + bars([[0, 96, '#1f3352'], [128, 20, '#c8452f'], [180, 20, '#c8452f'], [232, 72, '#8fb3c4'], [336, 20, '#1f3352'], [388, 92, '#e2b04a']], false),
  },
  {
    id: 'paisley',
    label: 'Paisley',
    tags: ['boteh', 'teardrop', 'scarf', 'teal', 'vintage'],
    tile: 0.34,
    draw() {
      const drop = (T) => path(T).M(0, 1).C(-0.75, 1, -0.95, 0.2, -0.6, -0.3).C(-0.3, -0.75, 0.2, -0.75, 0.62, -1.15).C(0.75, -0.6, 0.85, 0.05, 0.75, 0.4).C(0.65, 0.8, 0.4, 1, 0, 1).Z().d()
      const boteh = (turn, s, flip) => (x, y) => {
        const at = (k, dy = 0) => place(x, y + dy, turn, s * k * flip, s * k)
        const T = at(1)
        let dots = ''
        for (let i = 0; i < 9; i += 1) {
          const a = Math.PI * (0.02 + i * 0.12)
          const [px, py] = T(Math.cos(a) * 1.02, 0.2 + Math.sin(a) * 1.02)
          dots += circle(px, py, s * 0.06, fill('#f2d9a0'))
        }
        const [fx, fy] = T(0.02, 0.36)
        return P(drop(T), fill('#f2d9a0')) + P(drop(at(0.84)), fill('#b5482f')) + P(drop(at(0.62)), fill('#12454a')) + flower(fx, fy, s * 0.36, { petals: 6, petal: '#f2d9a0', heart: '#b5482f', turn }) + dots
      }
      const small = (x, y) => flower(x, y, 26, { petals: 5, petal: '#d98a3d', heart: '#f2d9a0' })
      return (
        ground('#1d646a') +
        tiled([
          { x: 128, y: 128, r: 150, draw: boteh(12, 92, 1) },
          { x: 384, y: 384, r: 150, draw: boteh(-168, 92, 1) },
          { x: 384, y: 112, r: 95, draw: boteh(-20, 56, -1) },
          { x: 128, y: 400, r: 95, draw: boteh(160, 56, -1) },
          { x: 256, y: 256, r: 30, draw: small },
          { x: 0, y: 0, r: 30, draw: small },
          { x: 256, y: 10, r: 30, draw: small },
          { x: 0, y: 266, r: 30, draw: small },
        ])
      )
    },
  },
  {
    id: 'tie-medallion',
    label: 'Tie medallion',
    tags: ['foulard', 'silk', 'burgundy', 'gold', 'small'],
    tile: 0.2,
    draw() {
      const medal = (x, y) =>
        P(poly(starPoints(8, 62, 46, -90), place(x, y)), fill('#d8ab54')) + circle(x, y, 40, fill('#203a5c')) + flower(x, y, 34, { petals: 8, petal: '#f3e6c8', heart: '#b23a3a' })
      const speck = (x, y) => P(poly([[0, -20], [13, 0], [0, 20], [-13, 0]], place(x, y)), fill('#d8ab54')) + circle(x, y, 5, fill('#203a5c'))
      return (
        ground('#6b1d2f') +
        tiled([
          { x: 128, y: 128, r: 64, draw: medal },
          { x: 384, y: 384, r: 64, draw: medal },
          { x: 384, y: 128, r: 22, draw: speck },
          { x: 128, y: 384, r: 22, draw: speck },
          { x: 256, y: 256, r: 22, draw: speck },
          { x: 0, y: 0, r: 22, draw: speck },
          { x: 256, y: 0, r: 22, draw: speck },
          { x: 0, y: 256, r: 22, draw: speck },
        ])
      )
    },
  },
  {
    id: 'bandana',
    label: 'Bandana',
    tags: ['western', 'red', 'cowboy', 'dots', 'scarf'],
    tile: 0.36,
    draw() {
      const W = '#fbf4ea'
      const K = '#231a1c'
      const rosette = (x, y) => {
        let ring = ''
        for (let i = 0; i < 12; i += 1) {
          ring += P(leaf(place(...place(x, y, i * 30)(0, -62), i * 30), 24, 46), fill(W))
          const [dx, dy] = place(x, y, i * 30 + 15)(0, -98)
          ring += circle(dx, dy, 7, fill(W))
        }
        return ring + circle(x, y, 54, fill(W)) + circle(x, y, 45, fill(K)) + flower(x, y, 42, { petals: 8, petal: W, heart: '#b3202c' })
      }
      const cross = (x, y) => {
        let out = ''
        for (let i = 0; i < 4; i += 1) {
          out += P(leaf(place(...place(x, y, i * 90)(0, -14), i * 90), 34, 62), fill(W)) + P(leaf(place(...place(x, y, i * 90)(0, -24), i * 90), 14, 36), fill(K))
          const [dx, dy] = place(x, y, i * 90 + 45)(0, -38)
          out += circle(dx, dy, 8, fill(W))
        }
        return out + circle(x, y, 11, fill(W))
      }
      return ground('#b3202c') + tiled([{ x: 256, y: 256, r: 110, draw: rosette }, { x: 0, y: 0, r: 110, draw: rosette }, { x: 256, y: 0, r: 80, draw: cross }, { x: 0, y: 256, r: 80, draw: cross }])
    },
  },
]

// ── Nature ──

const NATURE = [
  {
    id: 'meadow-flowers',
    label: 'Meadow flowers',
    tags: ['floral', 'ditsy', 'navy', 'small', 'spring'],
    tile: 0.28,
    draw() {
      const random = rng(41)
      const colours = [['#f0b7a4', '#a63d40'], ['#f6e7b4', '#c98a1b'], ['#9fc3d6', '#f6e7b4'], ['#e8735c', '#f6e7b4']]
      const radii = [...Array(11).fill(46), ...Array(14).fill(32), ...Array(46).fill(17)]
      const spots = scatter(radii, random, { gap: 5 })
      return (
        ground('#1e2c47') +
        tiled(
          spots.map((spot) => {
            const turn = random() * 360
            const [petal, heart] = colours[spot.index % colours.length]
            return {
              ...spot,
              draw: (x, y) =>
                spot.r > 20
                  ? flower(x, y, spot.r, { petals: spot.r > 40 ? 6 : 5, petal, heart, vein: spot.r > 40 ? heart : undefined, turn })
                  : P(leaf(place(...place(x, y, turn)(0, 16), turn), 15, 32), fill(spot.index % 3 ? '#6f9a6b' : '#a9bf7d')),
            }
          }),
        )
      )
    },
  },
  {
    id: 'big-blooms',
    label: 'Big blooms',
    tags: ['floral', 'poppy', 'pink', 'large', 'summer'],
    tile: 0.5,
    draw() {
      const random = rng(7)
      const bloom = (petal, shade, turn, s) => (x, y) => {
        let out = ''
        for (let i = 0; i < 3; i += 1) out += P(leaf(place(...place(x, y, turn + 40 + i * 120)(0, -s * 0.6), turn + 40 + i * 120), s * 0.5, s * 0.95), fill(i % 2 ? '#2f6b55' : '#4b8a64'))
        out += flower(x, y, s, { petals: 6, petal, heart: shade, turn })
        out += flower(x, y, s * 0.62, { petals: 6, petal: shade, heart: '#2b2430', turn: turn + 30 })
        for (let i = 0; i < 10; i += 1) {
          const [dx, dy] = place(x, y, i * 36)(0, -s * 0.25)
          out += circle(dx, dy, s * 0.035, fill('#f7d778'))
        }
        return out
      }
      const bud = (turn) => (x, y) => P(leaf(place(x, y + 10, turn), 34, 54), fill('#e2574c')) + P(leaf(place(x, y + 12, turn - 24), 18, 34), fill('#2f6b55')) + P(leaf(place(x, y + 12, turn + 24), 18, 34), fill('#4b8a64'))
      const spots = [
        { x: 130, y: 140, r: 210, draw: bloom('#e2574c', '#9d2b3f', 10, 120) },
        { x: 390, y: 360, r: 210, draw: bloom('#fff3e6', '#eb8f6a', 35, 124) },
        { x: 400, y: 96, r: 150, draw: bloom('#f0a34a', '#c9552f', 20, 78) },
        { x: 120, y: 412, r: 150, draw: bloom('#c65b86', '#7c2350', 50, 80) },
      ]
      const buds = [[262, 250], [262, 20], [10, 284], [250, 478]].map(([x, y]) => ({ x, y, r: 60, draw: bud(random() * 360) }))
      return ground('#f6c9c0') + tiled([...buds, ...spots])
    },
  },
  {
    id: 'palm-leaves',
    label: 'Palm leaves',
    tags: ['tropical', 'jungle', 'green', 'holiday', 'leaf'],
    tile: 0.42,
    draw() {
      const frond = (turn, s, dark, light) => (x, y) => {
        let out = ''
        for (let i = 0; i < 9; i += 1) {
          const t = i / 8
          const length = s * (0.62 - Math.abs(t - 0.35) * 0.55)
          for (const side of [-1, 1]) {
            const root = place(x, y, turn)(0, s * (0.75 - t * 1.45))
            out += P(leaf(place(root[0], root[1], turn + side * (78 - t * 50)), s * 0.2, length), fill(side > 0 ? dark : light))
          }
        }
        const T = place(x, y, turn)
        return out + P(path(T).M(0, s).L(0, -s * 0.72).d(), line(dark, s * 0.045)) + P(leaf(place(...T(0, -s * 0.62), turn), s * 0.16, s * 0.4), fill(light))
      }
      return (
        ground('#f5ecd8') +
        tiled([
          { x: 400, y: 60, r: 190, draw: frond(-150, 130, '#8fb58a', '#b7cfa3') },
          { x: 120, y: 330, r: 190, draw: frond(70, 130, '#8fb58a', '#b7cfa3') },
          { x: 130, y: 110, r: 220, draw: frond(-28, 160, '#1f5a47', '#2f7d5b') },
          { x: 380, y: 360, r: 220, draw: frond(32, 160, '#14463b', '#3a8a5f') },
        ])
      )
    },
  },
  {
    id: 'lemon-grove',
    label: 'Lemon grove',
    tags: ['fruit', 'citrus', 'yellow', 'blue', 'kitchen', 'summer'],
    tile: 0.36,
    draw() {
      const lemon = (turn, s) => (x, y) => {
        const T = place(x, y, turn, s)
        const body = path(T).M(0, -1).C(0.16, -0.94, 0.2, -0.84, 0.34, -0.74).C(0.86, -0.4, 0.86, 0.4, 0.34, 0.74).C(0.2, 0.84, 0.16, 0.94, 0, 0.98).C(-0.16, 0.94, -0.2, 0.84, -0.34, 0.74).C(-0.86, 0.4, -0.86, -0.4, -0.34, -0.74).C(-0.2, -0.84, -0.16, -0.94, 0, -1).Z().d()
        const shine = path(T).M(0.36, -0.42).C(0.56, -0.16, 0.56, 0.14, 0.42, 0.36).d()
        const tip = T(0, -0.98)
        return P(leaf(place(tip[0], tip[1], turn + 62), s * 0.42, s * 0.95), fill('#3c7a4e')) + P(leaf(place(tip[0], tip[1], turn - 50), s * 0.36, s * 0.8), fill('#5d9a5c')) + P(body, fill('#f4c531')) + P(shine, line('#fbe48c', s * 0.1))
      }
      const slice = (turn, s) => (x, y) => {
        let out = circle(x, y, s, fill('#f4c531')) + circle(x, y, s * 0.86, fill('#fff8dc'))
        for (let i = 0; i < 8; i += 1) {
          out += P(path(place(x, y, turn + i * 45, s)).M(0, -0.1).L(-0.24, -0.68).Q(0, -0.84, 0.24, -0.68).Z().d(), fill('#f8dc62'))
        }
        return out
      }
      const blossom = (x, y) => flower(x, y, 30, { petals: 5, petal: '#ffffff', heart: '#f4c531', turn: 20 })
      return (
        ground('#a9cfe0') +
        tiled([
          { x: 120, y: 130, r: 180, draw: lemon(24, 92) },
          { x: 380, y: 386, r: 180, draw: lemon(-148, 92) },
          { x: 376, y: 120, r: 70, draw: slice(10, 64) },
          { x: 120, y: 384, r: 70, draw: slice(30, 64) },
          { x: 256, y: 250, r: 34, draw: blossom },
          { x: 2, y: 256, r: 34, draw: blossom },
          { x: 256, y: 6, r: 34, draw: blossom },
        ])
      )
    },
  },
  {
    id: 'autumn-leaves',
    label: 'Autumn leaves',
    tags: ['leaf', 'woodland', 'orange', 'brown', 'fall'],
    tile: 0.34,
    draw() {
      const random = rng(23)
      const colours = ['#c9572b', '#e09a36', '#7c2f2a', '#a88a3c', '#5e6b3b']
      const spots = scatter([...Array(7).fill(78), ...Array(10).fill(50), ...Array(22).fill(22)], random, { gap: 2 })
      return (
        ground('#f3e4c9') +
        tiled(
          spots.map((spot) => {
            const turn = random() * 360
            const color = colours[spot.index % colours.length]
            return {
              ...spot,
              draw(x, y) {
                if (spot.r < 30) return ellipse(x, y, 10, 15, `${fill(color)} transform="rotate(${Math.round(turn)} ${x.toFixed(1)} ${y.toFixed(1)})"`)
                const s = spot.r
                const T = place(x, y, turn, s)
                let veins = path(T).M(0, 0.98).L(0, -0.7).d()
                for (const at of [0.35, 0.05, -0.25]) veins += path(T).M(0, at).L(0.26, at - 0.24).M(0, at).L(-0.26, at - 0.24).d()
                return P(leaf(place(...T(0, 0.8), turn), s * 1.1, s * 1.75), fill(color)) + P(veins, line('#f3e4c9', s * 0.045))
              },
            }
          }),
        )
      )
    },
  },
  {
    id: 'night-sky',
    label: 'Night sky',
    tags: ['moon', 'stars', 'celestial', 'navy', 'gold'],
    tile: 0.34,
    draw() {
      const random = rng(88)
      const spots = scatter([66, 66, ...Array(9).fill(30), ...Array(16).fill(15), ...Array(50).fill(5)], random, { gap: 9 })
      return (
        ground('#1b2142') +
        tiled(
          spots.map((spot) => {
            const turn = random() * 60 - 30
            return {
              ...spot,
              draw(x, y) {
                if (spot.r > 60) return P(path(place(x, y, turn, spot.r)).M(0.35, -0.94).C(-0.5, -1.1, -1.1, -0.5, -1, 0.1).C(-0.9, 0.85, -0.1, 1.2, 0.6, 0.8).C(-0.2, 0.75, -0.5, 0.2, -0.45, -0.15).C(-0.4, -0.5, -0.1, -0.85, 0.35, -0.94).Z().d(), fill('#f3d68a'))
                if (spot.r > 20) return P(poly(starPoints(5, spot.r, spot.r * 0.42, -90 + turn), place(x, y)), fill(spot.index % 2 ? '#f3d68a' : '#f7efe0'))
                if (spot.r > 10) return P(poly(starPoints(4, spot.r, spot.r * 0.24, -90), place(x, y)), fill('#9fb0e0'))
                return circle(x, y, 3.6, fill('#f7efe0'))
              },
            }
          }),
        )
      )
    },
  },
  {
    id: 'sea-scallops',
    label: 'Sea scallops',
    tags: ['waves', 'ocean', 'blue', 'shell', 'scallop'],
    tile: 0.3,
    draw() {
      const R = 64
      const rings = [[1, '#f5efe0'], [0.9, '#1f4e79'], [0.7, '#f5efe0'], [0.62, '#3f86a8'], [0.42, '#f5efe0'], [0.34, '#8fc1cb']]
      let out = ''
      // Each row sits over the one above it, so the rows are drawn from the top, starting above the tile.
      for (let row = -3; row <= 18; row += 1) {
        const y = row * (R / 2) + R / 2
        for (let x = (row % 2 ? R : 0) - R; x <= SIZE + R; x += R * 2) {
          if (y - R < SIZE) out += rings.map(([k, color]) => circle(x, y, R * k, fill(color))).join('')
        }
      }
      return ground('#1f4e79') + out
    },
  },
]

// ── Geometric ──

const GEOMETRIC = [
  {
    id: 'rainbow-arches',
    label: 'Rainbow arches',
    tags: ['retro', 'seventies', 'curves', 'orange', 'warm'],
    tile: 0.3,
    draw() {
      const bands = ['#7a2e2b', '#c9552f', '#e8a23d', '#f3d9a4', '#4f8a86']
      const arch = (x, y) => bands.map((color, i) => P(`M${x - 116 + i * 22} ${y + 128}V${y}A${116 - i * 22} ${116 - i * 22} 0 0 1 ${x + 116 - i * 22} ${y}V${y + 128}Z`, fill(color))).join('') + P(`M${x - 8} ${y + 128}V${y}A8 8 0 0 1 ${x + 8} ${y}V${y + 128}Z`, fill('#fbf1dd'))
      const cells = [[128, 128], [384, 128], [0, 384], [256, 384]]
      return ground('#fbf1dd') + tiled(cells.map(([x, y]) => ({ x, y, r: 180, draw: arch })))
    },
  },
  {
    id: 'patchwork',
    label: 'Patchwork',
    tags: ['quilt', 'triangles', 'colourful', 'craft', 'geometric'],
    tile: 0.4,
    draw() {
      const random = rng(5)
      const colours = ['#e4572e', '#17494d', '#f3a712', '#a8c686', '#f6ead2', '#669bbc', '#8f2d56']
      const n = 4
      const s = SIZE / n
      let out = ''
      let last = -1
      const pick = () => {
        let next = Math.floor(random() * colours.length)
        while (next === last) next = (next + 1) % colours.length
        last = next
        return colours[next]
      }
      for (let j = 0; j < n; j += 1) {
        for (let i = 0; i < n; i += 1) {
          const x = i * s
          const y = j * s
          const lean = random() < 0.5
          out += rect(x, y, s, s, fill(pick()))
          out += P(poly(lean ? [[x, y], [x + s, y], [x, y + s]] : [[x, y], [x + s, y], [x + s, y + s]]), fill(pick()))
        }
      }
      return out
    },
  },
  {
    id: 'petal-grid',
    label: 'Petal grid',
    tags: ['mid-century', 'leaves', 'mustard', 'teal', 'retro'],
    tile: 0.3,
    draw() {
      const s = 128
      const grounds = ['#f4ead5', '#e3b23c']
      const petals = ['#1f6f70', '#f4ead5', '#c8553d', '#1f6f70']
      let out = ''
      for (let j = 0; j < 4; j += 1) {
        for (let i = 0; i < 4; i += 1) {
          const x = i * s
          const y = j * s
          const odd = (i + j) % 2
          const color = odd ? '#1f6f70' : petals[(i + j * 2) % 4 === 1 ? 2 : (i * 2 + j) % 4 === 0 ? 2 : 0]
          out += rect(x, y, s, s, fill(grounds[odd]))
          const [x0, y0, x1, y1, sweep] = odd ? [x, y, x + s, y + s, 1] : [x + s, y, x, y + s, 1]
          out += P(`M${x0} ${y0}A${s} ${s} 0 0 ${sweep} ${x1} ${y1}A${s} ${s} 0 0 ${sweep} ${x0} ${y0}Z`, fill(color))
          out += P(`M${x0} ${y0}L${x1} ${y1}`, line(grounds[odd], 5))
        }
      }
      return out
    },
  },
  {
    id: 'terrazzo',
    label: 'Terrazzo',
    tags: ['stone', 'chips', 'speckle', 'modern', 'abstract'],
    tile: 0.36,
    draw() {
      const random = rng(64)
      const colours = ['#d9785f', '#2f4858', '#e7b65c', '#86a89a', '#b9a7a0', '#efb8a8']
      const spots = scatter([...Array(13).fill(40), ...Array(26).fill(24), ...Array(90).fill(10)], random, { gap: 3 })
      return (
        ground('#f4f0e8') +
        tiled(
          spots.map((spot) => {
            const n = 5 + Math.floor(random() * 2)
            const start = random() * 360
            const points = Array.from({ length: n }, (_, i) => {
              const reach = spot.r * (0.66 + random() * 0.34)
              return place(0, 0, start + (i * 360) / n)(0, -reach)
            })
            return { ...spot, draw: (x, y) => P(poly(points, place(x, y)), fill(colours[spot.index % colours.length])) }
          }),
        )
      )
    },
  },
  {
    id: 'tumbling-blocks',
    label: 'Tumbling blocks',
    tags: ['cubes', 'isometric', 'optical', 'blue', '3d'],
    tile: 0.24,
    draw() {
      // Two cubes across and down the tile, stretched a hair so a square tile holds a whole repeat.
      const w = 64
      const q = SIZE / 12
      const cube = (x, y) =>
        P(poly([[0, -2 * q], [w, -q], [0, 0], [-w, -q]], place(x, y)), fill('#e8d9b8')) +
        P(poly([[-w, -q], [0, 0], [0, 2 * q], [-w, q]], place(x, y)), fill('#c56a43')) +
        P(poly([[w, -q], [0, 0], [0, 2 * q], [w, q]], place(x, y)), fill('#24435c'))
      const cubes = []
      for (let row = 0; row < 4; row += 1) {
        for (let i = 0; i < 4; i += 1) cubes.push({ x: i * 2 * w + (row % 2 ? w : 0), y: row * 3 * q, r: 100, draw: cube })
      }
      return ground('#24435c') + tiled(cubes)
    },
  },
]

// ── Street ──

const STREET = [
  {
    id: 'street-flames',
    label: 'Street flames',
    tags: ['fire', 'hot rod', 'black', 'orange', 'skate'],
    tile: 0.36,
    draw() {
      const flame = (T) => path(T).M(0, 1).C(-0.7, 1, -0.85, 0.35, -0.6, -0.05).C(-0.52, 0.2, -0.38, 0.26, -0.3, 0.18).C(-0.5, -0.4, -0.1, -0.75, -0.12, -1.2).C(0.3, -0.9, 0.36, -0.5, 0.28, -0.12).C(0.42, -0.16, 0.48, -0.32, 0.46, -0.5).C(0.85, 0, 0.8, 1, 0, 1).Z().d()
      const fire = (s, flip, turn = 0) => (x, y) => P(flame(place(x, y, turn, s * flip, s)), fill('#d42a1e')) + P(flame(place(x, y + s * 0.12, turn, s * 0.74 * flip, s * 0.8)), fill('#f47b20')) + P(flame(place(x, y + s * 0.3, turn, s * 0.44 * flip, s * 0.54)), fill('#fbd145'))
      return (
        ground('#15151a') +
        tiled([
          { x: 128, y: 140, r: 160, draw: fire(112, 1) },
          { x: 384, y: 396, r: 160, draw: fire(112, -1) },
          { x: 384, y: 128, r: 90, draw: fire(60, -1, 8) },
          { x: 128, y: 384, r: 90, draw: fire(60, 1, -8) },
        ])
      )
    },
  },
  {
    id: 'skate-check',
    label: 'Skate check',
    tags: ['checker', 'checkerboard', 'ska', 'pink', 'bold'],
    tile: 0.26,
    draw() {
      const s = 64
      let out = ground('#f7f4ee')
      for (let j = 0; j < 8; j += 1) {
        for (let i = 0; i < 8; i += 1) {
          if ((i + j) % 2) continue
          const color = (i + j * 3) % 8 === 0 ? '#ff5d8f' : (i * 3 + j) % 8 === 2 ? '#26c6b5' : '#17171c'
          out += rect(i * s, j * s, s, s, fill(color))
        }
      }
      return out
    },
  },
  {
    id: 'lightning',
    label: 'Lightning',
    tags: ['bolt', 'thunder', 'purple', 'yellow', 'electric'],
    tile: 0.3,
    draw() {
      const points = [[0.2, -1], [-0.55, 0.12], [-0.06, 0.12], [-0.28, 1], [0.58, -0.22], [0.06, -0.22], [0.5, -1]]
      const bolt = (s, turn, color, shade) => (x, y) => P(poly(points, place(x + s * 0.1, y + s * 0.1, turn, s)), fill(shade)) + P(poly(points, place(x, y, turn, s)), fill(color))
      return (
        ground('#4a2a86') +
        tiled([
          { x: 128, y: 128, r: 130, draw: bolt(100, 8, '#ffd83d', '#1f1140') },
          { x: 384, y: 384, r: 130, draw: bolt(100, -12, '#ffd83d', '#1f1140') },
          { x: 384, y: 120, r: 75, draw: bolt(56, -10, '#7de2e8', '#1f1140') },
          { x: 128, y: 376, r: 75, draw: bolt(56, 14, '#7de2e8', '#1f1140') },
        ])
      )
    },
  },
  {
    id: 'street-camo',
    label: 'Street camo',
    tags: ['camouflage', 'army', 'grey', 'blue', 'utility'],
    tile: 0.5,
    draw() {
      const random = rng(31)
      const layer = (color, count, r) =>
        tiled(
          Array.from({ length: count }, () => {
            const reach = r * (0.75 + random() * 0.5)
            const points = Array.from({ length: 9 }, (_, i) => {
              const out = reach * (0.5 + random() * 0.55)
              return place(0, 0, i * 40)(0, -out).map((value, axis) => value * (axis ? 0.72 : 1.35))
            })
            const turn = random() * 50 - 25
            return {
              x: random() * SIZE,
              y: random() * SIZE,
              r: reach * 1.6,
              draw: (x, y) => P(smoothClosed(points.map(([px, py]) => place(x, y, turn)(px, py))), fill(color)),
            }
          }),
        )
      return ground('#8d99a3') + layer('#c9ced0', 8, 84) + layer('#4d6073', 10, 80) + layer('#20262f', 8, 62)
    },
  },
  {
    id: 'paint-splash',
    label: 'Paint splash',
    tags: ['splatter', 'graffiti', 'neon', 'black', 'art'],
    tile: 0.42,
    draw() {
      const random = rng(12)
      const colours = ['#ff3d7f', '#2ee6c5', '#ffd23d', '#4d7cff', '#f7f4ee']
      const spots = scatter([...Array(5).fill(92), ...Array(9).fill(46), ...Array(60).fill(12)], random, { gap: 2 })
      return (
        ground('#17171c') +
        tiled(
          spots.map((spot) => {
            const color = colours[spot.index % colours.length]
            if (spot.r < 20) {
              const r = 3 + random() * 8
              return { ...spot, draw: (x, y) => circle(x, y, r, fill(color)) }
            }
            const arms = 11
            const points = []
            const drops = []
            for (let i = 0; i < arms; i += 1) {
              const a = (i / arms) * 360 + random() * 14
              const long = random() < 0.45
              const tip = spot.r * (long ? 0.72 + random() * 0.14 : 0.56 + random() * 0.08)
              points.push(place(0, 0, a - 9)(0, -spot.r * 0.46), place(0, 0, a - 2.5)(0, -tip), place(0, 0, a + 2.5)(0, -tip), place(0, 0, a + 9)(0, -spot.r * 0.46))
              if (long) drops.push([...place(0, 0, a)(0, -spot.r * 0.94), spot.r * 0.055])
            }
            return { ...spot, draw: (x, y) => P(smoothClosed(points.map(([px, py]) => [x + px, y + py])), fill(color)) + drops.map(([dx, dy, r]) => circle(x + dx, y + dy, r, fill(color))).join('') }
          }),
        )
      )
    },
  },
]

export const PRINT_GROUPS = [
  { id: 'classic', label: 'Classic', prints: CLASSIC },
  { id: 'nature', label: 'Nature', prints: NATURE },
  { id: 'geometric', label: 'Geometric', prints: GEOMETRIC },
  { id: 'street', label: 'Street', prints: STREET },
]
