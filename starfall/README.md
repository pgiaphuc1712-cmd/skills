# STARFALL — neon space shooter

A single-file vertical shoot-'em-up (`index.html`), no build step, no assets.
Everything is drawn with Canvas 2D and every sound is synthesized with Web Audio.
It shares no maps, models or code with the retro arcade racing game.

## Play
Open `index.html` in a browser.

- Move: arrows / WASD (or drag / touch)
- Fire: SPACE / Z (held; touch fires while the finger is down)
- Pause: P / Esc (touch: tap top-right corner)
- Mute: M
- Pickups: **S** shield (absorbs one hit), **D** double shot
- Enemies: drones (pink), weavers (violet, sway and shoot), gunners (gold, aimed fire), and a boss every 5th wave with a fan attack

High score is saved in localStorage (`starfall-hi`).
