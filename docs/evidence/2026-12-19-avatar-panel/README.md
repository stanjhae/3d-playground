# Avatar panel, 392 px phone (19 Dec 2026)

A client on a Samsung phone (392 px) picked avatars and sizes on Publish and
saw no figure and no change in fit. Taken by `apps/web/e2e/avatar-panel.spec.ts`
(`chromium-touch`, viewport 392 × 850), before and after the change:

    AVATAR_EVIDENCE=before|after pnpm e2e --project=chromium-touch avatar-panel

| Case | Before | After |
| --- | --- | --- |
| Plain tee | A figure wears it; it eases over each body (Broad shows the belly, Compact doesn't). | Unchanged. |
| Crop top (real model, `modelFrame`) | A figure wears it, but it sits the same on Compact and Broad: only the tee is eased per body (`AvatarBody.tsx`, `fitsTee`). | Unchanged (not fixed here; plan item J3). |
| Pattern mode | No figure; the tile still shows as picked, with a note far above the tiles. | The panel opens with one sentence saying why, the figures are one disabled group, Size & fit and Figure/Ghost are gone, and the saved figure is kept. |

Files: `<case>-<figure>-<before|after>.png` (the stage with that figure
picked) and `<case>-panel-<before|after>.png` (the panel scrolled into view).
In the Pattern "after" shots the figures can't be picked, so the
saved one stays.
