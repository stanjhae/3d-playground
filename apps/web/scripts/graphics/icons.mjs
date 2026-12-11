// Plain shapes (Phase 4.3): one solid black each, so the studio's
// recolour (`GraphicRecolour.tsx`) shows a single swatch and the shape
// takes any ink. Drawn here from geometry, so they are original to this
// project, like the rest of the library.
import { P, circle, place, poly, ringPath, starPoints } from './draw.mjs'

const BLACK = '#000000'
const FILL = `fill="${BLACK}"`
const CUT = `fill="${BLACK}" fill-rule="evenodd"`
const at = (x, y) => [240 + x, 240 + y]

export const ICONS = [
  {
    id: 'icon-star',
    label: 'Star',
    tags: ['star', 'five point', 'plain', 'solid', 'icon'],
    draw: () => ({ body: P(poly(starPoints(5, 220, 92).map(([x, y]) => at(x, y + 18))), FILL) }),
  },
  {
    id: 'icon-globe',
    label: 'Globe',
    tags: ['globe', 'world', 'earth', 'planet', 'plain', 'icon'],
    draw() {
      const r = 200
      // Meridians as ellipses narrowing toward the middle, and three parallels.
      const meridians = [0.62, 0.24].map((k) => `<ellipse cx="240" cy="240" rx="${r * k}" ry="${r}"/>`).join('')
      const parallels = [-0.5, 0, 0.5]
        .map((k) => {
          const y = 240 + r * k
          const half = Math.sqrt(r * r - (r * k) ** 2)
          return `<path d="M${240 - half} ${y}H${240 + half}"/>`
        })
        .join('')
      return {
        body:
          `<g fill="none" stroke="${BLACK}" stroke-width="18">${meridians}<path d="M240 40V440"/>${parallels}</g>` +
          P(ringPath(240, 240, r + 14) + ringPath(240, 240, r - 4, true), CUT),
      }
    },
  },
  {
    id: 'icon-sparkle',
    label: 'Sparkle',
    tags: ['sparkle', 'twinkle', 'shine', 'glint', 'star', 'plain', 'icon'],
    draw() {
      // A four-point glint with curved sides, and a small one beside it.
      const glint = (cx, cy, r) => {
        const pinch = r * 0.16
        return `M${cx} ${cy - r}Q${cx + pinch} ${cy - pinch} ${cx + r} ${cy}Q${cx + pinch} ${cy + pinch} ${cx} ${cy + r}Q${cx - pinch} ${cy + pinch} ${cx - r} ${cy}Q${cx - pinch} ${cy - pinch} ${cx} ${cy - r}Z`
      }
      return { body: P(glint(210, 260, 190) + glint(380, 100, 70), FILL) }
    },
  },
  {
    id: 'icon-checker',
    label: 'Checker',
    tags: ['checker', 'check', 'chequer', 'racing', 'grid', 'plain', 'icon'],
    draw() {
      const n = 5
      const size = 400 / n
      let d = ''
      for (let row = 0; row < n; row += 1) {
        for (let column = 0; column < n; column += 1) {
          if ((row + column) % 2) continue
          const [x, y] = [40 + column * size, 40 + row * size]
          d += `M${x} ${y}h${size}v${size}h${-size}Z`
        }
      }
      // A frame round the board, so the light squares read as part of it.
      const frame = `M28 28H452V452H28ZM40 40V440H440V40Z`
      return { body: P(d, FILL) + P(frame, CUT) }
    },
  },
  {
    id: 'icon-flower',
    label: 'Flower',
    tags: ['flower', 'daisy', 'bloom', 'petals', 'floral', 'plain', 'icon'],
    draw() {
      const petals = Array.from({ length: 6 }, (_, i) => {
        const [x, y] = place(240, 240, i * 60)(0, -122)
        return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="62" ry="96" transform="rotate(${i * 60} ${x.toFixed(1)} ${y.toFixed(1)})"/>`
      }).join('')
      return { body: `<g ${FILL}>${petals}</g>` + circle(240, 240, 46, FILL) }
    },
  },
  {
    id: 'icon-ring',
    label: 'Ring',
    tags: ['ring', 'circle', 'hoop', 'round', 'plain', 'icon'],
    draw: () => ({ body: P(ringPath(240, 240, 210) + ringPath(240, 240, 150, true), CUT) }),
  },
  {
    id: 'icon-flame',
    label: 'Flame',
    tags: ['flame', 'fire', 'hot', 'blaze', 'plain', 'icon'],
    draw() {
      const outer = 'M240 20C268 108 372 168 372 300C372 386 312 452 240 452C168 452 108 386 108 300C108 236 140 194 170 162C172 214 192 240 214 250C204 170 214 92 240 20Z'
      const inner = 'M240 238C258 290 310 318 310 370C310 410 280 436 240 436C200 436 170 410 170 370C170 334 192 314 208 300C212 330 224 344 238 350C232 316 230 276 240 238Z'
      return { body: P(outer + inner, CUT) }
    },
  },
  {
    id: 'icon-burst',
    label: 'Burst',
    tags: ['burst', 'starburst', 'badge', 'explosion', 'sale', 'plain', 'icon'],
    draw: () => ({ body: P(poly(starPoints(18, 224, 168).map(([x, y]) => at(x, y))), FILL) }),
  },
  {
    id: 'icon-chevrons',
    label: 'Chevrons',
    tags: ['chevrons', 'chevron', 'arrows', 'stripes', 'sport', 'plain', 'icon'],
    draw() {
      // Three stacked chevrons pointing up.
      const chevron = (top) => {
        const [half, rise, thick] = [200, 120, 58]
        const tip = [240, top]
        const s = thick / Math.cos(Math.atan2(rise, half))
        return poly([
          tip,
          [240 + half, top + rise],
          [240 + half, top + rise + s],
          [240, top + s],
          [240 - half, top + rise + s],
          [240 - half, top + rise],
        ])
      }
      return { body: P([40, 150, 260].map(chevron).join(''), FILL) }
    },
  },
].map((g) => ({ width: 480, height: 480, ...g, category: 'shapes' }))
