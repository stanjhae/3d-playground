# A tank top's front and back, drawn for the importer's tests, laid out the
# way a FreeSewing draft exports to SVG: millimetres, y down, Bézier paths,
# the allowance a `sa` path round the `fabric` one, notches a `#notch` symbol.
import math, sys

def tank(neck):
    # Sew line, y up: segments as ('L', p) or ('C', h1, h2, p), starting at hemL.
    return [(-240, 0), [
        ('L', (240, 0)),
        ('L', (235, 380)),
        ('C', (190, 400), (160, 470), (160, 560)),
        ('L', (80, 590)),
        ('C', (60, neck - 10), (40, neck), (0, neck)),
        ('C', (-40, neck), (-60, neck - 10), (-80, 590)),
        ('L', (-160, 560)),
        ('C', (-160, 470), (-190, 400), (-235, 380)),
        ('L', (-240, 0)),
    ]]

def flatten(start, segs):
    pts = [start]
    cur = start
    for s in segs:
        if s[0] == 'L':
            pts.append(s[1]); cur = s[1]
        else:
            _, h1, h2, p = s
            for i in range(1, 17):
                t = i / 16; u = 1 - t
                pts.append((u**3*cur[0]+3*u*u*t*h1[0]+3*u*t*t*h2[0]+t**3*p[0], u**3*cur[1]+3*u*u*t*h1[1]+3*u*t*t*h2[1]+t**3*p[1]))
            cur = p
    return pts[:-1]

def offset(ring, d):
    n = len(ring); out = []
    for i in range(n):
        a, b, c = ring[i - 1], ring[i], ring[(i + 1) % n]
        def nrm(p, q):
            dx, dy = q[0] - p[0], q[1] - p[1]; l = math.hypot(dx, dy)
            return (dy / l, -dx / l)
        n1, n2 = nrm(a, b), nrm(b, c)
        dot = 1 + n1[0] * n2[0] + n1[1] * n2[1]
        out.append((b[0] + d * (n1[0] + n2[0]) / dot, b[1] + d * (n1[1] + n2[1]) / dot))
    return out

H = 620
def sv(p):  # y up to the page's y down
    return f"{p[0]:g},{H - p[1]:g}"

parts = []
for key, name, neck, x in (('front', 'Front', 470, 260), ('back', 'Back', 565, 780)):
    start, segs = tank(neck)
    d = 'M ' + sv(start) + ' ' + ' '.join(('L ' + sv(s[1])) if s[0] == 'L' else ('C ' + ' '.join(sv(q) for q in s[1:])) for s in segs[:-1]) + ' z'
    sa = offset(flatten(start, segs), 10)
    sad = 'M ' + ' L '.join(f"{p[0]:.2f},{H - p[1]:.2f}" for p in sa) + ' z'
    notches = ''.join(f'\n      <use xlink:href="#notch" x="{p[0]:g}" y="{H - p[1]:g}" color="currentColor"></use>' for p in ((235, 380), (-235, 380)))
    parts.append(f'''  <g id="fs-stack-tank.{key}" transform="translate({x}, 20)">
    <g id="fs-part-tank.{key}">
      <path d="{sad}" class="fabric sa"></path>
      <path d="{d}" class="fabric"></path>
      <path d="M 0,{H - 120} L 0,{H - 420}" class="note grainline" marker-start="url(#grainlineFrom)" marker-end="url(#grainlineTo)"></path>{notches}
      <text x="0" y="{H - 300}" class="text-4xl fill-note center"><tspan>{1 if key == 'front' else 2}</tspan></text>
      <text x="0" y="{H - 250}" class="text-lg fill-current font-bold center title"><tspan>{name}</tspan></text>
      <text x="0" y="{H - 220}" class="text-sm fill-current center"><tspan>Cut 1 from fabric</tspan></text>
    </g>
  </g>''')

sys.stdout.write(f'''<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Drawn for the importer's tests in FreeSewing's SVG layout; not a FreeSewing design. -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:freesewing="http://freesewing.org/namespaces/freesewing" freesewing:version="3.0.0" width="1060mm" height="660mm" viewBox="0 0 1060 660">
  <style type="text/css"><![CDATA[
    path.fabric {{ stroke: #212121; stroke-width: 0.6; fill: none; }}
    path.sa {{ stroke-dasharray: 2 2; }}
  ]]></style>
  <defs>
    <g id="notch"><circle cy="0" cx="0" r="1.4" class="fill-note"></circle><circle cy="0" cx="0" r="2.8" class="note"></circle></g>
    <marker orient="auto" refY="0" refX="0" id="grainlineFrom"><path class="note fill-note" d="M 0,0 L 10,-2 L 10,2 z"></path></marker>
    <marker orient="auto" refY="0" refX="0" id="grainlineTo"><path class="note fill-note" d="M 0,0 L -10,-2 L -10,2 z"></path></marker>
  </defs>
  <g id="fs-container">
{chr(10).join(parts)}
  </g>
</svg>
''')
