# Authored coverage

With the local coverage dependencies and Chromium installed, run
`npm --prefix .github/coverage run report`. An optional path after `--`
saves the merged Istanbul JSON (use an absolute path).

The runner instruments `engine.ts` and `game.ts` before erasing types. It
combines the Node engine tests and the existing browser suite served on
loopback. Neither generated JavaScript nor test code is in the denominator.
Set `MERIDIAN_UNINSTRUMENTED=1` to run the browser suite on the ordinary
checked-in JavaScript as a separate smoke check. This does not write coverage.

The full game uses a 10×10 board: before each ship is added at most 15 squares
are occupied, so some row has at most one occupied square and has at least five
consecutive empty cells. Thus normal fleet generation cannot exhaust its
placements on this board. Other unhit arms protect boundaries outside a legal
match or the shipped HTML: missing elements, disabled/hidden launch, a
non-dialog help closer, no shot available while a completed fleet should
already have ended the match, and a failed AI shot despite selecting an
untried square on the correct turn. The report retains them.
