# Debtulator receipt boat

The approved design is C2 Deep Violet with A Fine Print. Both SVGs are editable masters.

| Asset | Use |
| --- | --- |
| `Debtulator-icon.svg` and `.png` | Full square icon with the violet gradient. The 1024 × 1024 PNG is opaque. The launcher applies its own corner mask. |
| `Debtulator-logo.svg` and `.png` | Transparent boat for the welcome header and other dark surfaces. The PNG is 2400 × 1260. |

The platform exports live in [images](../images) and are configured in [app.json](../../app.json).

- The splash uses the boat centred on a transparent square. The native splash and session loading view both show it at 200 points on `#30205C`.
- Android adaptive icons separate the gradient and the boat. The foreground uses the central two thirds of the canvas to leave room for launcher masks. The monochrome version uses transparent cuts along the folds for themed icons.
- The web favicon is a 64 × 64 rounded version of the full icon.

After changing native artwork, regenerate the Expo native resources and rebuild the app. A JavaScript reload alone won't update installed launcher icons or the native splash.
