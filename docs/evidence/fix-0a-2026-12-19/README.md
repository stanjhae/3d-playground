# Wave 0a hotfix evidence (19 Dec 2026)

Phone shots at 392 × 850 (Pixel 7 emulation, touch), desktop at 1280 × 800.
`before/` is `master` at 4dc068c8; `after/` is this branch. Same script both times.

## 1. Print vanishes from the 3D garment

New tee, Chevron base pattern, then Surface "Knit" (the client's clip 23.46.16), then
Brass, Denim, every Surface choice, Draw in and out, White.

| Step | before | after |
| --- | --- | --- |
| Chevron, then Knit | `before/model-phone-chevron-knit.png` (plain) | `after/model-phone-chevron-knit.png` |
| Brass, then Denim | `before/model-phone-fabric.png` (plain) | `after/model-phone-fabric.png` |
| After leaving and re-entering Draw, then White | `before/model-phone-after-draw.png` (plain) | `after/model-phone-after-draw.png` |

The e2e reads the 3D canvas's pixels on the front panel (spread of brightness):
before the fix 2 to 13 at every step, after it 50 to 100.

## 2. One finger does not turn the model

Draw picked, then the Garment step, then a one-finger drag across the 3D stage.

- `before/rotate-garment-step-1-before-drag.png` and `before/rotate-garment-step-2-after-one-finger-drag.png` are byte-identical: nothing turned.
- `after/rotate-garment-step-2-after-one-finger-drag.png`: the tee has turned to its back (view switched to Orbit).

## 3. Next buttons out of order

- `before/order-desktop-upload-step.png`: the desktop rail lists Pockets & buttons above Upload, while Next and the phone bar go Upload, then Pockets & buttons.
- `after/order-desktop-upload-step.png`: the rail reads Garment, Colour & fabric, Draw, Text, Graphics, Upload, Pockets & buttons, Publish.
- `order-phone-392-upload-step.png` is identical before and after: the phone bar was already in this order; only the desktop rail was out of step.
