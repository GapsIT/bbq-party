# Sound effect credits

All sound effects in `dev/sfx/*.mp3` are derived from **CC0 (Creative Commons 0 / public domain)** recordings
downloaded from [Freesound.org](https://freesound.org) (HQ mp3 previews). They are embedded into the game as
base64 data URIs in `dev/js/05-sfx-data.js` by `build-sfx.cjs`, so the single-file `index.html` needs no
external audio downloads.

| Game sound | Freesound sound | Author | Processing |
| --- | --- | --- | --- |
| `ui.mp3` | [UI Button Click #467951](https://freesound.org/s/467951/) | benzix2 | trim, fade, peak −4 dB |
| `join.mp3` | [victory chime #717771](https://freesound.org/s/717771/) | 1bob | trim, fade, loudness −17 LUFS |
| `ready.mp3` | [Ringing bell - happy #116779](https://freesound.org/s/116779/) | domrodrig | trim, fade, loudness −15 LUFS |
| `place.mp3` | [Slap #444407](https://freesound.org/s/444407/) + [Sizzle #436791](https://freesound.org/s/436791/) | MootMcnoodles, roboroo | mix, fade, loudness −15 LUFS |
| `pick.mp3` | [SWOSH-01 #59988](https://freesound.org/s/59988/) + [Sizzle #436791](https://freesound.org/s/436791/) | qubodup, roboroo | mix, fade, loudness −17 LUFS |
| `eat.mp3` | [Bite (Apple) #275015](https://freesound.org/s/275015/) | wadaltmon | trim, fade, loudness −15 LUFS |
| `bad.mp3` | [ugh (male) #189565](https://freesound.org/s/189565/) | brookmorgan | trim, fade, loudness −18 LUFS |
| `firework.mp3` | [explosion_02 #587184](https://freesound.org/s/587184/) | derplayer | trim, fade, loudness −13 LUFS |
| `cheer.mp3` | [Crowd Cheering #365132](https://freesound.org/s/365132/) | SoundsExciting | trim, fade, loudness −15 LUFS |
| `sizzle.mp3` | [Frying Pan Sizzle #353124](https://freesound.org/s/353124/) | BenjaminNelan | seamless 4 s loop, loudness −20 LUFS |
| `fire.mp3` | [fire crackles #563766](https://freesound.org/s/563766/) | florianreichelt | seamless 16.5 s loop, loudness −26 LUFS |

All original recordings are released under CC0 1.0 (`creativecommons.org/publicdomain/zero/1.0/`) — no
attribution required; this table is kept for provenance and gratitude. 🙏

## Regenerating

```bash
# 1. download the raw previews (URLs are listed in the script)
node fs-fetch.cjs
# 2. process them into dev/sfx/*.mp3 and dev/js/05-sfx-data.js
node build-sfx.cjs
```

`build-sfx.cjs` requires `ffmpeg` on PATH (used for trimming, crossfaded seamless loops, loudness
normalisation and MP3 encoding).
