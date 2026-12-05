# color-code-reader-js

[![ci](https://github.com/andrew-myers-collab/color-code-reader-js/actions/workflows/ci.yml/badge.svg)](https://github.com/andrew-myers-collab/color-code-reader-js/actions/workflows/ci.yml)

Short text such as a shelf tag or a room label is hard to read for a person with low vision. A printed strip of large color patches is easier for a camera than small print. This tool encodes text as a horizontal strip of eight-color patches with white and black reference patches. It decodes the strip from a PNG or PPM image, corrects uneven light, and prints the text as plain lines that a screen reader can speak. This is a JavaScript port (Node 22, no dependencies) of the Python tool `color-code-reader`. It follows the same rules, check IDs, rounding, and exit codes.

## Quick start

```
node bin/cli.js encode "Room 4B" --out tag.png
node bin/cli.js decode tag.png --speak
node bin/cli.js demo
```

Run the tests with `node --test` (also `npm test`). The demo is `npm run demo`.

Commands:

- `encode (TEXT | --in FILE) --out OUT.png|OUT.ppm [--patch PX]`: write a strip. Default patch size is 16 px, minimum 4.
- `decode IMAGE [--format text|json] [--speak]`: read a strip. `--speak` prints only the text, or one plain sentence on failure.
- `inspect IMAGE`: one line per patch: `index role rgb_raw rgb_norm symbol name margin`.
- `degrade IMAGE --out OUT [--gain-from G] [--gain-to G] [--cast R,G,B] [--offset N] [--noise N --seed S] [--scale F]`: make a test copy with uneven light, noise, or a new scale.
- `demo`: decode the files in `samples/clean/` and `samples/light/`.

Exit codes: 0 success (warnings allowed), 1 an error finding fired, 2 usage error or missing file.

## Strip layout

Each patch is PX by PX pixels. The strip has no margin and starts at x = 0.

```
index:  0 1 2 3 | 4   5..12     | 13  14..21    | ... | N-2 N-1
role:   W K W K | REF 8 data     | REF 8 data    | ... |  K   W
        sync      reference+chunk  reference+chunk       end
```

N = 6 + D + ceil(D / 8) for D data symbols. `HELLO` gives D = 30, N = 40, and an image of 640 x 16 px at PX 16.

The bit stream is: 16-bit big-endian length L, the L UTF-8 bytes, the CRC-32 of those bytes (32 bits), then 0 to 2 zero bits so the total is a multiple of 3. Each 3 bits (most significant first) make one symbol.

## Palette

Symbol = R bit x 4 + G bit x 2 + B bit. Each channel is 0 or 255.

| Symbol | Color   | RGB           |
|--------|---------|---------------|
| 0      | black   | 0, 0, 0       |
| 1      | blue    | 0, 0, 255     |
| 2      | green   | 0, 255, 0     |
| 3      | cyan    | 0, 255, 255   |
| 4      | red     | 255, 0, 0     |
| 5      | magenta | 255, 0, 255   |
| 6      | yellow  | 255, 255, 0   |
| 7      | white   | 255, 255, 255 |

## Light correction

The reader finds the patch width from the four sync edges, samples the middle half of each patch, and then fixes each color channel c on its own:

1. White levels w_c come from the white reference patches (indices 0, 2, every REF, and N - 1). Black levels k_c come from the black patches (1, 3, N - 2). Each level is read at the patch center.
2. For each patch, w_c and k_c are linear interpolations between the two nearest references of that kind by center position. Outside the reference range, the nearest reference is used.
3. Normalized value: `v_c = (raw_c - k_c) / (w_c - k_c)`. A channel bit is 1 when `v_c >= 0.5`. The margin is the smallest `|v_c - 0.5|` over the three channels.

This corrects a gain gradient (shadow across the strip), a color cast, and a black lift.

## Checks

| ID     | Severity | Meaning |
|--------|----------|---------|
| ENC001 | error    | Text is over 1024 UTF-8 bytes |
| DEC001 | error    | Image cannot be read (signature, chunk CRC, color type, depth, interlace, PPM header) |
| DEC002 | error    | Sync not found or too little contrast |
| DEC003 | error    | Patch count or layout is not valid |
| DEC004 | error    | White reference is too dark (white minus black under 20) |
| DEC005 | error    | Length does not fit the strip |
| DEC006 | error    | CRC mismatch |
| DEC007 | error    | Payload is not UTF-8 |
| DEC010 | warning  | Low-confidence data patch (margin under 0.15) |
| DEC011 | warning  | Strong uneven light (white ratio over 2.0) |

## Sample output

```
$ node bin/cli.js decode samples/light/gradient.png
text: HELLO, WORLD
patches: 60, patch width: 16.0 px, data symbols: 48, checksum: ok
light: white ratio 2.80, low-confidence patches: 0
DEC011 warning: Strong uneven light: white ratio 2.80.

$ node bin/cli.js decode samples/defects/flip.png --speak
Could not read the code: the checksum does not match.

$ node bin/cli.js demo
samples/clean/hello.png  OK  "HELLO"  white ratio 1.00  low-confidence 0
samples/clean/hello.ppm  OK  "HELLO"  white ratio 1.00  low-confidence 0
samples/clean/unicode.png  OK  "Room 4B - Café ✓"  white ratio 1.00  low-confidence 0
samples/light/cast.png  OK  "HELLO, WORLD"  white ratio 1.00  low-confidence 0
samples/light/combined.png  OK  "HELLO, WORLD"  white ratio 2.21  low-confidence 0
samples/light/gradient.png  OK  "HELLO, WORLD"  white ratio 2.80  low-confidence 0
samples/light/noise.png  OK  "HELLO, WORLD"  white ratio 1.01  low-confidence 0
samples/light/offset.png  OK  "HELLO, WORLD"  white ratio 1.00  low-confidence 0
samples/light/scaled.png  OK  "HELLO, WORLD"  white ratio 1.00  low-confidence 0
9 of 9 read
```

`samples/defects/` holds planted faults, one per check.

## Design notes

- A white reference patch comes before every 8 data patches, so the light model follows a gradient along the strip.
- CRC-32 detects errors. It does not correct them. A failed checksum gives no text, in any mode.
- Luminance (ITU-R BT.709 weights) uses the stored 0 to 255 values with no linearization. The strip uses only 0 and 255, so the choice affects only edge finding.
- There is no margin and no quiet zone. The strip must start at x = 0.
- The white ratio uses every white reference patch, including the final end patch.
- "Data patch N" means the Nth data symbol (counted from 0), not the patch index. Finding patch numbers are patch indices.
- Port layout: `src/codec.js` (bit stream and layout), `src/reader.js` (find, correct, read), `src/png.js` and `src/pnm.js` (image files), `src/render.js`, `src/degrade.js`, `src/cli.js` (commands). Plain functions and plain objects, CommonJS.
- The original uses Python rounding (half to even), Python float formatting, and the Python random generator. `src/pynum.js` and `src/mt.js` give the same results, so reports and noisy test images match the original.
- PNG compression uses Node's `zlib`. CRC-32 is a small table routine in `src/crc32.js`.
- `package.json` has no dependencies and no lock file.

## Differences from the original

- Not ported: the Python unit tests, `tools/gen_samples.py` (sample generator), and `tools/expect_exit.py`. The `samples/` files are copies of the synthetic originals.
- The command line parser is hand written. It does not accept shortened option names (argparse allows `--gain` for `--gain-from`). Its error text differs. The exit code for each usage error is 2, as in the original.
- `degrade` options `--gain-from`, `--gain-to`, `--offset`, `--scale` do not accept `inf` or `nan`. The original stops with a Python traceback for these. `--noise` must be below 2147483648.
- Compressed PNG bytes from `encode` and `degrade` can differ from the original, because the compressor build can differ. The pixels are the same. Golden tests for these commands compare PPM output byte for byte.
- A damaged zlib stream that is cut off gives "wrong size" in both tools. Other damage gives "damaged".
- Added: the `PROG` name in usage error text is `color-code-reader-js`.
- All rules ENC001, DEC001 to DEC007, DEC010, and DEC011 are ported. No rule is left out.

## Tests and golden files

`node --test` runs the unit tests, the rule tests, the input tests, and one test for each golden case in `golden/`. See `golden/README.md`.

## Limits

- The strip must be axis-aligned and start at x = 0. There is no correction for perspective, rotation, or blur.
- No error correction. Maximum 1024 UTF-8 bytes.
- PNG: 8-bit RGB and RGBA, no interlace. PPM: P6 and P3. No JPEG, 16-bit, palette, or gray PNG.
- No camera capture, no GUI, no speech synthesis. The output is plain text for the user's own screen reader.

## Accessibility note

Output is plain lines. It has no symbols, box characters, or color escapes. Color is not the only carrier for a person: the decoded text is the result. This tool reads and checks strips. It is not an assistive device, and it makes no claim of WCAG conformance.

## References

PNG Specification (Third Edition, W3C, 2025); RFC 1950 and RFC 1951 (through Node `zlib`); Netpbm `ppm(5)`; ITU-R BT.709-6; IEC 61966-2-1 (sRGB); W3C WCAG 2.2, SC 1.4.1 Use of Color.

All data is synthetic.

## License

MIT. See `LICENSE`.
