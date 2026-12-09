# A two-piece A-line skirt, drawn for the importer's tests, written the way
# Seamly2D's AAMA export lays a DXF out (R12, a BLOCK per piece, inches).
import math, sys
INCH = 25.4
SA = 3 / 8 * INCH  # 3/8" allowance

def bez(p0, p1, p2, p3, n):
    out = []
    for i in range(1, n + 1):
        t = i / n
        u = 1 - t
        out.append((u**3*p0[0]+3*u*u*t*p1[0]+3*u*t*t*p2[0]+t**3*p3[0], u**3*p0[1]+3*u*u*t*p1[1]+3*u*t*t*p2[1]+t**3*p3[1]))
    return out

def skirt(waist_dip):
    # Sew line, mm, y up, counter-clockwise: hem, right side up over the hip, waist, left side down.
    hemL, hemR = (-280, 0), (280, 0)
    hipR, waistR = (225, 420), (180, 600)
    ring = [hemL, hemR, hipR]
    ring += bez(hipR, (215, 500), (195, 560), waistR, 6)
    ring += bez(waistR, (60, 600 - waist_dip), (-60, 600 - waist_dip), (-180, 600), 8)
    ring += bez((-180, 600), (-195, 560), (-215, 500), (-225, 420), 6)
    return ring, [0, 1, 8, 16]  # turn points: hem and waist corners

def offset(ring, d):
    n = len(ring)
    out = []
    for i in range(n):
        a, b, c = ring[i - 1], ring[i], ring[(i + 1) % n]
        def nrm(p, q):
            dx, dy = q[0] - p[0], q[1] - p[1]
            l = math.hypot(dx, dy)
            return (dy / l, -dx / l)
        n1, n2 = nrm(a, b), nrm(b, c)
        m = (n1[0] + n2[0], n1[1] + n2[1])
        dot = 1 + n1[0] * n2[0] + n1[1] * n2[1]
        out.append((b[0] + d * m[0] / dot, b[1] + d * m[1] / dot))
    return out

lines = []
def pair(code, value):
    lines.append(str(code)); lines.append(str(value))
def f(x):
    return f"{x / INCH:.4f}"

pair(0, 'SECTION'); pair(2, 'HEADER')
pair(9, '$ACADVER'); pair(1, 'AC1009')
pair(9, '$INSUNITS'); pair(70, 1)
pair(9, '$MEASUREMENT'); pair(70, 0)
pair(0, 'ENDSEC')
pair(0, 'SECTION'); pair(2, 'BLOCKS')
pieces = [('Skirt front', 'SKIRT_FRONT', 8), ('Skirt back', 'SKIRT_BACK', 2)]
for name, block, dip in pieces:
    sew, turns = skirt(dip)
    cut = offset(sew, SA)
    pair(0, 'BLOCK'); pair(8, 0); pair(2, block); pair(70, 0); pair(10, 0); pair(20, 0); pair(30, 0); pair(3, block)
    # Cut line as LINE segments on layer 1.
    for i in range(len(cut)):
        a, b = cut[i], cut[(i + 1) % len(cut)]
        pair(0, 'LINE'); pair(8, 1); pair(10, f(a[0])); pair(20, f(a[1])); pair(30, 0); pair(11, f(b[0])); pair(21, f(b[1])); pair(31, 0)
    # Turn points on the cut line, layer 2.
    for i in turns:
        pair(0, 'POINT'); pair(8, 2); pair(10, f(cut[i][0])); pair(20, f(cut[i][1])); pair(30, 0)
    # Sew line, layer 14.
    pair(0, 'POLYLINE'); pair(8, 14); pair(66, 1); pair(10, 0); pair(20, 0); pair(30, 0); pair(70, 1)
    for p in sew:
        pair(0, 'VERTEX'); pair(8, 14); pair(10, f(p[0])); pair(20, f(p[1])); pair(30, 0)
    pair(0, 'SEQEND'); pair(8, 14)
    # Hip notches, 1/4" in from the cut line.
    for i in (2, 22):
        c, s = cut[i], sew[i]
        dx, dy = s[0] - c[0], s[1] - c[1]
        l = math.hypot(dx, dy)
        pair(0, 'LINE'); pair(8, 4); pair(10, f(c[0])); pair(20, f(c[1])); pair(30, 0); pair(11, f(c[0] + dx / l * 6.35)); pair(21, f(c[1] + dy / l * 6.35)); pair(31, 0)
    # Grain line, layer 7.
    pair(0, 'LINE'); pair(8, 7); pair(10, 0); pair(20, f(100)); pair(30, 0); pair(11, 0); pair(21, f(500)); pair(31, 0)
    for k, text in enumerate([f'Piece Name: {name}', 'Quantity: 1', 'Material: Cotton woven', 'Size: M']):
        pair(0, 'TEXT'); pair(8, 1); pair(10, f(-100)); pair(20, f(300 - k * 20)); pair(30, 0); pair(40, 0.15); pair(1, text)
    pair(0, 'ENDBLK'); pair(8, 0)
pair(0, 'ENDSEC')
pair(0, 'SECTION'); pair(2, 'ENTITIES')
x = 0
for name, block, dip in pieces:
    pair(0, 'INSERT'); pair(8, 0); pair(2, block); pair(10, f(x + 300)); pair(20, f(20)); pair(30, 0)
    x += 640
for k, text in enumerate(['Style Name: Test skirt', 'Sample Size: M', 'Units: ENGLISH']):
    pair(0, 'TEXT'); pair(8, 1); pair(10, 0); pair(20, f(-40 - k * 20)); pair(30, 0); pair(40, 0.15); pair(1, text)
pair(0, 'ENDSEC'); pair(0, 'EOF')
sys.stdout.write('\r\n'.join(lines) + '\r\n')
