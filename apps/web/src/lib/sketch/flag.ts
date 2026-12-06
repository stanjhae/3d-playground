/**
 * "Draw a garment" (beta, 6 Dec): draw a garment's front outline on a
 * figure and it becomes a sewing pattern, draped in 3D. Off unless
 * `VITE_FLP_SKETCH=true`. Only the entry points are gated (My Studio's
 * button and the Garment step's sketch entry); `lib/sketch` itself is pure.
 */
export const SKETCH = import.meta.env.VITE_FLP_SKETCH === 'true'
