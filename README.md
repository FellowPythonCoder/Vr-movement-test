# Monke Tag

A Gorilla Tag style game that runs in the browser (three.js + WebXR). Plays in the Meta Quest Browser and on desktop.
Uses your own gorilla model (`assets/gorilla.glb`).

## Put it on GitHub Pages
1. Create a new GitHub repository (public).
2. Upload **everything in this folder** to the repository root (`index.html` must be at the top level, and keep the `.nojekyll` file).
3. Repository **Settings > Pages > Build and deployment**: Source = **Deploy from a branch**, Branch = **main**, folder = **/(root)**, then Save.
4. After about a minute your game is live at `https://YOUR-NAME.github.io/REPO-NAME/`.

## Play on Quest
Open that link in the **Meta Quest Browser**, tap **Enter VR**. (WebXR needs HTTPS, which GitHub Pages provides.)

## Test locally
```
python3 -m http.server 8000
```
Open http://localhost:8000 (localhost counts as secure, so WebXR works too).

## Controls
- **VR:** press hands against the ground, walls and trees and pull to push yourself. Let go to fling. Your score and the timer are on your left wrist.
- **Desktop:** WASD move, Shift sprint, Space jump, mouse look, R respawn, M mute.

## Rules
One gorilla is IT. Touch another gorilla to pass it on. Your score is how long you stay un-tagged in a 2 minute round.

## Tweaks
- URL options: `?bots=4` (0 to 8 bots), `?mirror=0` (turn off the mirror for more speed), `?scale=0.8` (lower VR resolution for more speed).
- Feel of the movement: `js/physics.js`, the `CFG` block at the top (`jumpMultiplier`, `maxSpeed`, `handRadius`, `gravity`).
- Avatar size: the `scale` option where `new Avatar(...)` is called (default 1.4).
- Map: `js/level.js`. Everything is boxes: `box(material, x, yBottom, z, width, height, depth)`.

## Files
```
index.html       page, menu and desktop HUD
js/main.js       renderer, VR + desktop controls, game loop
js/physics.js    collision + the Gorilla Tag hand locomotion
js/avatar.js     your gorilla: follows your head, arms reach your hands (IK)
js/game.js       tag rules, bots, score
js/level.js      the jungle arena
js/mirror.js     the working mirror
js/hud.js        wrist display and floating messages
js/audio.js      synthesized sound effects
assets/gorilla.glb   your model (optimized: 1024px texture, about 18k triangles)
lib/three/       three.js r160 (MIT license), bundled so no CDN is needed
```
