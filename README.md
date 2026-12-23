# SingingWake

![Air flowing past a wire, with the force on the wire drawn underneath](media/wire.gif)

A wind tunnel in your browser that you can hear: draw a shape, watch the air go round it, and listen to the tone its eddies make.

*Every frame above comes from the program: one full beat of a 4 mm wire in a 10 m/s wind.*

## Try it

**[Open it in your browser](https://samarjithbiswas.github.io/SingingWake/)**, or download the [code](https://github.com/Samarjithbiswas/SingingWake) and open `index.html`. There is nothing to install or build, and no server is needed. It wants a browser with WebGL 2: a recent Chrome, Edge, Firefox or Safari 15 and later.

- Pick a shape, draw one with a mouse or a finger, or type your name.
- Press **Hear it**. There is no sound until you do.
- Move the wind and size sliders. Twice the wind is an octave up, and twice the size is an octave down.
- With the wire, try a plate or a fairing behind it and see what happens to the tone.
- Switch the picture between air speed, vorticity and pressure. The mark on the speed bar is the wind before it meets the shape.
- **Details** has the computing grid, the spectrum, and where you listen from.
- Record a 12 second upright video with sound, or copy a link that holds your shape.

There is a short [demo with sound](media/demo.mp4).

## How the sound is made

A blunt shape sheds eddies from one side and then the other, and each one tugs it. For a body much smaller than its sound wave, Curle (1955) showed that the sound far away follows the rate of change of that force:

$$p(t) = \frac{1}{4\pi c r}\,\frac{dF}{dt}$$

where *F* is the force toward the listener, *r* the distance and *c* the speed of sound.

1. The flow is solved on the graphics chip with a lattice Boltzmann method: 576 by 320 cells, nine directions, two relaxation times.
2. The force on the shape is added up from the momentum that crosses its surface, at every fourth step.
3. Its rate of change is the waveform. It gets a light smoothing, one hundredth of a beat wide, and a fixed gain that can only turn it down. No sound is added.
4. The solver runs hundreds of times slower than life. The page therefore takes the last nine beats or so, plays them at the true rate for your size and wind speed, and joins on new flow as it is solved.
5. The ready-made shapes begin from flows that this program solved earlier and stored in [`starts/`](starts), so they sound at once and the live solver carries on from there. A shape of your own needs a few seconds. Until it has a tone of its own the page keeps playing the last shape's and says "settling".

Step 4 relies on Strouhal similarity: pitch × size ÷ wind speed stays nearly the same when a blunt shape is scaled up or down.

## Checks

Run on 23 December 2026 on built-in Intel graphics. The scripts are in [`tests/`](tests) and the raw numbers in [`tests/results.json`](tests/results.json).

**Pitch of a round wire**, as the Strouhal number, against Williamson's fit to experiments, St = −3.3265/Re + 0.1816 + 0.00016 Re ([doi 10.1063/1.866978](https://doi.org/10.1063/1.866978)).

| Reynolds number | Published | Wide tunnel, 16 cells across the wire | Wide tunnel, 32 cells | The page's own tunnel, 20 cells |
|---|---|---|---|---|
| 60 | 0.1358 | 0.1379 (+1.6 %) | not run | 0.1436 (+5.7 %) |
| 100 | 0.1643 | 0.1656 (+0.8 %) | 0.1664 (+1.2 %) | 0.1709 (+4.0 %) |
| 150 (the page's setting) | 0.1834 | 0.1838 (+0.2 %) | 0.1853 (+1.0 %) | 0.1892 (+3.2 %) |

**Drag of a round wire** at Re 100, against 1.32 to 1.38 in published computations, as tabulated in [arXiv 2510.18334](https://arxiv.org/abs/2510.18334) and [arXiv 2309.08882](https://arxiv.org/abs/2309.08882).

| Tunnel | Mean drag coefficient |
|---|---|
| Wide, 16 cells | 1.391 |
| Wide, 32 cells | 1.366 |
| The page's own | 1.420, **about 3 % above the published range** |

**Square bar** at Re 150, against the two-dimensional case of Sohankar, Norberg and Davidson 1999 ([doi 10.1063/1.869879](https://doi.org/10.1063/1.869879), Table I). The first two columns copy their tunnel: 18 bars tall, inlet 8.5 bars upstream.

| | Published | 16 cells | 32 cells | The page's own tunnel, 20 cells |
|---|---|---|---|---|
| Strouhal number | 0.165 | 0.1671 (+1.3 %) | 0.1621 (−1.8 %) | 0.1674 (+1.5 %) |
| Mean drag coefficient | 1.44 | 1.415 (−1.7 %) | 1.440 (0 %) | 1.448 (+0.6 %) |
| Lift fluctuation, rms | 0.23 | 0.261 (+13 %) | **0.271 (+18 %)** | 0.276 (+20 %) |

The lift fluctuation is too strong and a finer grid does not cure it. We have not found out why. It affects how loud the bar is, not its pitch.

**Other checks**

| Check | Result | Expected |
|---|---|---|
| Mass in a closed box, plain walls | changes by −6.4 × 10⁻⁷ of itself over 20,032 steps | no change |
| Mass in a closed box, smooth walls | changes by +2.4 × 10⁻⁴ of itself over 20,032 steps | small; interpolated walls do not keep mass exactly |
| Mean density in the open tunnel | within 0.03 % of still air | no change |
| Pitch in the recorded sound track against the pitch of the force | within 0.12 % in five cases | the same |
| Listening from downwind | 947 Hz against 473 Hz from the side | drag beats twice per pair of eddies |
| A stored start carried on live | pitch within 1 % and level within 3 % for every shape that sounds | no change |

**Smooth walls.** The wire, and whatever is put behind it, has a smooth outline by interpolated bounce-back (Bouzidi, Firdaouss and Lallemand 2001). With stair-step walls the page's drag was 1.474, 7 % above the published range; now it is 3 % above. The page's pitch at Re 150 moved from 2.0 % to 3.2 % too high. In the wide tunnel the smooth wall brings the pitch closer to the published value, so what is left on the page comes from its small tunnel, which the steps had partly hidden. All other shapes keep the edges of their cells.

**Blockage.** The shape takes up part of the tunnel, and the air has to speed up to get past. The wide tunnel is 32 wires tall. The page's tunnel is 16 wires tall, with the inlet 7.5 wires upstream, and this raises the wire's pitch by about 3 to 6 %. A taller shape fills more of the tunnel and its pitch is raised further; that has not been measured shape by shape.

**A plate behind the wire** (Re 150, on the page, after settling). A plate one diameter long lowers the tone from 473 to 408 Hz and its level by about 8.5 dB, which the page shows as 8 or 9. A plate five diameters long, or the fairing, removes it. Kwon and Choi (1996, [doi 10.1063/1.868801](https://doi.org/10.1063/1.868801)) found the same pattern: the pitch falls quickly up to one diameter, and shedding stops beyond a critical length. The numbers here have not been compared with theirs.

To run the checks you need Python, Google Chrome and `pip install playwright numpy pillow imageio-ffmpeg`:

```
python tests/run_checks.py    # wire, bar and mass checks, about 50 minutes, with pauses to cool
python tests/sound.py         # records sound from the page and measures its pitch
python tests/logic.py         # buttons, drawing, links, fallback message
python tests/tails.py         # plates and fairing behind the wire
python tests/starts.py        # stored starts carried on live
python tests/make_starts.py   # solve the stored starts again, needed after any change to the solver
```

## Limits

- **The flow is flat.** Real wakes are three-dimensional above a Reynolds number of about 190. Spiral strips and tapers work along the length of a wire, so they cannot be shown here, and the page does not pretend to.
- **The air is thick.** The page solves at a Reynolds number of 150, while a 4 mm wire in a 10 m/s wind has about 2,700. Pitch carries over well for simple blunt shapes. For a round wire the real note is about a tenth higher.
- **Loudness is not predicted**, only the difference between shapes in the same wind, and real eddies are less regular than these. The hiss of the wind is missing.
- **Wings, cars and letters are for play.** No published values were checked for them. The wing's real flow at everyday speeds is quite different.
- A shape of your own needs a few seconds to settle, longer if it is tall or the device is slow. Stored starts exist only for the ready-made shapes at a Reynolds number of 150.
- Tested in desktop Chrome. Phones, Firefox and Safari: not tested yet.

### What to try on a phone

1. Open the page. Does a moving picture appear, and how soon?
2. Press **Hear it**. Is there a steady tone, with no clicks or gaps? On an iPhone, check it with the ring switch both on and off.
3. Press each ready-made shape. Does the tone change at once?
4. Draw with a finger. Does the shape follow the finger, and does the page stay still while you draw?
5. Turn the phone sideways and back. Is everything still in place?
6. Move the wind slider while it sounds. Does the pitch glide?
7. Lock the phone for ten seconds, unlock it, and see whether the sound returns.
8. Record a video, then find it and play it with sound. Send it to someone and see if it plays there.
9. Copy the link, open it on another device, and compare the shape and the note.
10. After three minutes, is the phone hot, or the picture slower? Note the "times slower than life" figure under Details.

Write down the phone, the browser and its version.

## Similar work

- [Web-LBM](https://github.com/vcaries/web_lbm) by vcaries: a fuller browser wind tunnel, with virtual microphones that draw the spectrum of the pressure. It shows the tone but does not play it.
- [Aeolian Tone Simulator](https://homo-deus-lab.pages.dev/lab/aeroacoustics/aeolian-tone/): gives the pitch of a cylinder from the formula St = 0.2. It works from the formula rather than from a solved flow.
- Selfridge, Moffat, Reiss and Avital have published real-time synthesis of aeolian tones from formulas fitted to measurements and simulations.

## Ideas used

All code here is original and uses no libraries. The methods are published: two-relaxation-time collision (Ginzburg, Verhaeghe and d'Humières 2008, [doi 10.4208/cicp.2008.v3.p519](https://doi.org/10.4208/cicp.2008.v3.p519)), force by momentum exchange (Ladd 1994), sound from force (Curle 1955, [doi 10.1098/rspa.1955.0191](https://doi.org/10.1098/rspa.1955.0191)), smooth walls (Bouzidi, Firdaouss and Lallemand 2001, [doi 10.1063/1.1399290](https://doi.org/10.1063/1.1399290)), and joining stretches of sound where they match best, known in speech processing as WSOLA. The speed picture uses the viridis colours by Stéfan van der Walt and Nathaniel Smith, released to the public domain (CC0).

## How to help

- Go through the phone list above and report what you see.
- Compare another shape with published numbers, such as a flat plate, and add the check.
- Find out why the square bar's lift fluctuation is too strong.
- Give drawn shapes smooth walls too.
- To change the project's name everywhere: `python rename.py NewName`.

## Licence

MIT. Made by Samarjith Biswas, [samarjithbiswas.com](https://samarjithbiswas.com).
