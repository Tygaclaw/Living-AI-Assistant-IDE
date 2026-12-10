# Face Lab: missing or weak source pictures

Attach the **approved base portrait** to each request below. These prompts are for requesting replacement pictures yourself; Face Lab doesn’t generate or upload pictures. Viewer-left and viewer-right always mean left/right as you look at the picture.

## 1. Missing: the numbered head-angle sheet and complete hair framing

The angles in Sheets 1–3 are useful for comparison, but aren’t calibrated and several frames crop the hair or shoulders. Sheet 2's two roll thumbnails both lean viewer-left. No head playback uses them. In the replacement, eye direction should stay toward the camera so a head angle does not quietly introduce its own gaze.

> Use the attached portrait as the identity reference. Make a 4×4 black-and-white photo sheet of this same woman: [yaw viewer-left 10°, 20°, 30°, straight]; [yaw viewer-right 10°, 20°, 30°, straight]; [chin up 10°, up 20°, down 10°, down 20°]; [roll viewer-left 5°, left 10°, viewer-right 5°, right 10°]. Keep camera, distance, lighting, hair, clothes and shoulders consistent. Leave black margin around all hair, including tips, in every frame. Expression relaxed and eyes aimed at camera; if a look is impossible, keep it natural. Put labels underneath the photographs, outside the image area. Separate full-resolution photos also work.

## 2. Weak: blink spacing and downward gaze

The four supplied blink pictures do close the eyes, but the first two are visually close, and the 75% and closed shots are also close. In the lower-gaze photos there is some head movement or less-visible iris; the downward preview uses a small lid drop rather than importing the head movement.

> Use the attached portrait. Keep the camera and head locked, same black-and-white lighting and neutral expression. Supply full-resolution eye-region photos: open, 25%, 50%, 75%, completely closed, plus eyes looking down-left, down and down-right with no head nod. For each blink step move the upper lids and lashes visibly farther down, leaving the brows and lower lids almost still. Include both eyebrows, both eye corners and the nose bridge in every crop. Label outside the image.

## 3. Weak or missing: distinct tongue shapes and narrow I

The provided TH and L/T pictures don’t clearly distinguish tongue position. They’re in the comparison library, not rigged. Narrow I has no dedicated source.

> Use the attached portrait. Keep the head, camera and lighting locked. Supply close mouth-and-jaw photos with the nose tip and chin visible: neutral closed; TH with the tongue tip clearly between the front teeth; L/T with the tongue behind the upper teeth and no tip sticking out; and narrow I with a small horizontal opening, lips not spread into a smile. Keep realistic teeth and inside-mouth shading. Put labels below the image.

## 4. Missing: a separate small breath pose

> Use the attached portrait. Give two matching full portraits, resting and at the top of a very small inhale. Only the chest and shoulders should lift; the head, eyes, lips and hair shape don’t change. Same camera, lighting and black margins with both outer shoulders visible.

## 5. Mode references to keep for later

Sheet 2’s Listening and Needs You pictures are very similar. The `Working`/focused picture is in Sheet 5, not Sheet 2. If more separation is needed later:

> Use the attached portrait and locked camera. Give three subtly but clearly different photos: Listening (attentive head tilt, relaxed brows); Needs You (direct eye contact, raised inner brows, softly parted lips); Working (focused eyes aiming down and to viewer-left without a big head tilt). Keep the hair and black background unchanged. Label below the crops.

## Local review files

All paths below are relative to `E:\studio`. `reports/face-lab/poses` is a local folder and is not committed with the app.

- `sliced-index.png` — every native crop, with its reviewed name.
- `sheet-3-labeled.png` — the previously unlabeled sheet. The wink at row 2, column 3 closes the viewer-left eye and rolls viewer-right.
- `alignment.md` and `alignment.json` — scores, number of matched stable points, flags, and allowed vs. comparison-only use.
- `face-lab-match-test.png` — the approved base plus every native crop beside its own dot version. This checks the picture library, not how closely a driven pose matches the source texture in the live rig.
- `face-lab-midpoint-test-1-of-2.png` and `face-lab-midpoint-test-2-of-2.png` — supported moves at five levels; unavailable rows are explicitly marked.
- `face-lab-combo-test.png` — ten combinations of the supported features (no head angles).
- `face-lab-stillness-test.png` and `runtime-checks.json` — the measured five-second test and machine results. No-holes and stillness checks don’t replace a human review for doubled or soft edges.
