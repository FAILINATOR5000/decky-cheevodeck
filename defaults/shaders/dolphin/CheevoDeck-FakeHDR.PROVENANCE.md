# CheevoDeck-FakeHDR.glsl — where this shader came from

`CheevoDeck-FakeHDR.glsl` is the shader behind Fake HDR in a GameCube or Wii game's Per-Game Settings. It is CeeJay.dk's **FakeHDR** from SweetFX, ported to Dolphin's post-processing shader format. The effect, its three settings and their default values are CeeJay.dk's; the port changes only the format.

| | |
|---|---|
| Original | `Shaders/SweetFX/FakeHDR.fx` in https://github.com/CeeJayDK/SweetFX |
| License | MIT, Copyright (c) 2014 CeeJayDK — full text in `CheevoDeck-FakeHDR.COPYING` |
| sha256 | `125f80fb018d2793a2c224ae479ba5105b404b893c8bb52b9163070f824c870c` |

When a launch uses Fake HDR, CheevoDeck copies the shader into Dolphin's own `Shaders` folder under this name, so it never replaces a shader of the user's. `CheevoDeck-FakeHDR.hashes` lists every version that has shipped, newest first: a copy matching an older one is updated, and any other file by this name is left as it is.

`CheevoDeck-FakeHDR.COPYING` has to travel with the shader.
