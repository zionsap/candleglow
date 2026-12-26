# Candleglow

Give product photos a soft, orange-pink candlelit glow, right on your phone.

**Open it:** https://zionsap.github.io/candleglow/

Everything runs in the browser. Photos are never uploaded, and no AI is used: the app only adjusts the pixels that are already there.

## Using it

1. Tap **Choose photos** and pick as many as you like.
2. Each photo gets the glow by itself. Tap one to change it:
   - **Looks:** one-tap styles, previewed on your own photo
   - **Adjust:** brightness, warmth, glow, colour and sharpness
   - **Candles:** tap a flame to add or remove its glow
   - **Crop:** slide the photo to choose what shows
3. Tap **Save**, choose where you're posting, and save to your phone.

Drag the candle across a photo to see the original.

### Add it to your home screen

- **Android (Chrome):** menu, then **Add to Home screen**
- **iPhone (Safari):** Share, then **Add to Home Screen**

After the first visit it also works without internet.

## For developers

Plain HTML, CSS and JavaScript, with no build step or dependencies.

| File | What it does |
| --- | --- |
| `js/engine.js` | The photo style: flame finding, warmth, glow, clarity and sharpening. Runs in a worker. |
| `js/photos.js` | Reads photos, runs the engine, crops and exports JPEGs |
| `js/app.js` | Screens, editor and saving |
| `js/zip.js` | Small ZIP writer |
| `sw.js` | Offline support. Raise `VERSION` when you change any file. |

Run it locally with `python3 -m http.server`, then open http://localhost:8000.

Settings for the looks are at the top of `js/app.js`.

Fonts are Yeseva One and Figtree, both under the SIL Open Font License (see `fonts/`).
