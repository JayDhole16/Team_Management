# Face library spike (Phase 9, step A)

Candidates from ARCHITECTURE §1:
- **@vladmandic/human** 3.3.6 (MIT, last release Aug 2025);
- **@vladmandic/face-api** 1.7.15 (MIT, last release Feb 2025). It is the maintained fork of face-api.js, which has had no release since 2022.

Both bundle TensorFlow.js 4.22 and run on WebGL. The spike code lives in `spike/face/` (gitignored).

## Setup
- Dev laptop: RTX 4050, Windows 11.
- Electron 44.9.1 (Chromium 152), the same hardening as the agent: sandbox, contextIsolation, a CSP with `script-src 'self'`, and camera allowed only for its own page.
- Playwright Chromium.
- Fake camera: a 640×480 clip of one tilted face from the library's demo photos.
- "Different people": every face in the six demo photos (18-22 faces, 153-231 pairs).

## Automated results (fake camera)

| | Human (faceres) | face-api, tiny detector | face-api, SSD detector |
|---|---|---|---|
| JS bundle (min) | 1.5 MB | 1.3 MB | 1.3 MB |
| Model files needed | 9.2 MB (blazeface, facemesh, faceres) | 7.0 MB | 12.6 MB |
| Descriptor length | 1024 | 128 | 128 |
| Model load | 2.3 s (Electron) / 3.6 s (Chrome) | 0.35 s | 0.4 s |
| First frame (cold) | 3.6 s / 5.5 s | 14.5-19 s cold shader cache, 1.9 s warm | 11-15 s cold |
| Per frame after that | ~180-200 ms | ~50-100 ms | ~105-120 ms |
| Faces found in demo photos (21 visible) | 21 | 18 | 22 |
| Different people, normalised distance (0-2, lower = same) | min 0.86, 5th pct 0.94 | min 0.32, 5th pct 0.39 | min 0.32, 5th pct 0.40 |
| Different people, library's own score | similarity max 0.56 (library hint: > 0.5 = match) | Euclidean min 0.41, 5th pct 0.56 (usual cut 0.6) | Euclidean min 0.47, 5th pct 0.58 |

Chrome and Electron produce the same descriptors (identical distance tables), so templates enrolled in the browser match in the agent.

## Integration findings
- **CSP:**
  - Both libraries log one `script-src wasm-eval` violation (a TF.js feature probe) and then run on WebGL. No `unsafe-eval` and no `wasm-unsafe-eval` are needed.
  - Human's built-in `warmup()` fetches a `data:` URL, which `connect-src` blocks. Set `warmup: 'none'` and warm up on a blank canvas instead.
  - Model files need `connect-src 'self'`; the agent page has `'none'` today.
- **Electron:** models load from `file://` and from a custom `protocol.handle` scheme alike. A permission handler that allows only `media` with video for its own page is enough for getUserMedia.
- **Warm-up matters for the agent:** the first WebGL inference compiles shaders (up to 19 s cold). The check window must load and warm up the models **before** it turns on the camera, so the camera is on only for the ~2-3 s of real frames.
- **Different-people margin:**
  - With face-api, some different-people pairs in the demo photos fall below its usual 0.6 cut (5% under 0.56). The threshold would have to be stricter, around 0.45, which risks rejecting the real employee in poor light.
  - Human's different-people distances start at 0.86 on a 0-2 scale, which leaves more room, but only the webcam run shows how close the same person comes.

## Webcam results (user's laptop webcam, Chrome 156, 2026-10-23)
Normalised distance to the enrolled face, min-max over 10 frames (lower = same person). Each library enrolled on its own (5 frames, no glasses).

| Condition | Human | face-api SSD |
|---|---|---|
| me | 0.47-0.60 | 0.17-0.27 |
| me again | n/a | 0.17-0.22 |
| me, dark room | 0.55-0.65 | 0.21-0.25 |
| me, bright window behind | 0.55-0.64 | 0.29-0.31; a second run found **no face in 10/10 frames** |
| me, glasses | **0.81-0.91** | not run |
| other person | 0.89-0.96 | 0.36-0.39 |
| empty chair | no face in 10/10 | no face in 10/10 |
| Gap (closest other ÷ worst "me", without glasses) | **1.37×** | 1.17× |
| Webcam speed after warm-up | ~90-130 ms/frame | ~120-135 ms/frame (speed test 629 ms, only 12/20 frames with a face) |
| Cold first frame | 4-15 s | 31 s |

- Electron 44: the camera opened on the real webcam with the agent-style permission handler.
- An earlier Human run labelled "me" gave 0.73-0.87, most likely glasses or a changed pose.

## Recommendation
**@vladmandic/human**, with face, mesh and description only.
- It finds the most faces in tilted and hard poses.
- It has the clearest gap between different people.
- The same author maintains it more actively.
- Its 1024-number template fits the schema's 64-2048 limit.

The cost is about 200 ms per frame and a 2-4 s model load. That is fine for a check every few minutes with 5 frames, and for the registration wizard.

The webcam run confirms the choice. Human keeps a clear gap in a dark room and with a bright window behind. face-api's gap is narrow, and it lost the face against a bright window, which would raise a false NO_FACE.

**Starting threshold:** normalised distance **0.75**, between the worst "me" (0.65) and the closest other person (0.89). The agent compares the **best** of up to 5 frames. Tune it with real employees (MANUAL_TASKS Phase 9).

**Known weakness: glasses.** Glasses changed Human's template about as much as a different person did (0.81-0.91).

## Decision (2026-10-23)
- **Library:** @vladmandic/human 3.3.6, model version `human-3.3-faceres-1`.
- **Glasses:** the face scan asks "I sometimes wear glasses at work". If ticked, it scans twice (two looks), and a check passes when either look matches. The duplicate check compares every look.
- **Limitation:** the two looks are not tied together. An employee could put a second person in front of the camera for the second look; the owner sees only the one photo (from the first look). This is like the printed-photo limitation (ARCHITECTURE §12).
