# Golden files

Each case in `cases.json` was made by running the original Python tool `color-code-reader` on its synthetic sample data.
The command line, the exit code, the standard output, and (for `encode` and `degrade`) the output PPM file are saved.

- `cwd: root`: run in the project folder. Inputs are the files in `../samples/`.
- `cwd: tmp`: run in an empty temp folder. The input `hello.ppm` is a copy of `samples/clean/hello.ppm`.
- Groups: `clean` (clean strips), `light` (uneven light, cast, noise, scale), `defects` (planted faults), `encode`, `degrade`, `demo`.
- Edge cases: empty text, text over 1024 bytes (exit 1), noise with a large seed and a large noise value.

`golden.test.js` runs the port with the same arguments and compares exit code, text output, and PPM bytes.
Text is compared after CRLF is changed to LF.
