# The page test that lost its menu, and the review, rounds 29 to 31 (2026-12-24)

"a model that is gone says so, and the list is read again, also while another server is checked" (`tests/ui-models.test.mjs`) failed once on GitHub's macOS machine, in the run for the merge of pull request 4, with "no button Details". The fault is in the click helper of the page tests, `press` in `tests/panel.mjs`. No file of the product changed.

## Cause

1. The row of another server gets shorter, the page is drawn anew, and the models move up. Right after that, `document.elementFromPoint` at the middle of a button in a model's row gives the row, and two frames later the button. Without `content-visibility: auto` on the rows it gives the button at once.
2. Puppeteer's click looks there for what covers the button, takes the row for a cover, scrolls the button to the middle and then clicks.
3. The panel closes a menu on any scroll. The event of that scroll comes about 10 ms after the click, so the menu that the click opened is gone, and the test waits 15 s for "Details".

GitHub's run shows the same error and the same calls. What Puppeteer did in it was not recorded.

## Fix

After its own scroll and two frames, the helper looks itself whether the button is on top at its middle, and only then clicks there. What is covered gets no click and is tried again, up to five times, from the second time on scrolled to the middle, before the two frames. A new test, "the tests send no click to what covers a button", holds the helper to that. The panel is left as it is: a person's click would have to fall into that one frame.

## Measured

On the author's Mac, the one test:

| Run | Helper before | Helper now |
|---|---|---|
| Only a delay of 0 to 275 ms before the press | 2 of 158 failed | 0 of 63 |
| The look at the button moved to right after the redraw, timing only | 13 of 20 and 9 of 10 failed | 0 of 20, the row was found in its place in all 20 |
| The same, without `content-visibility` in the page's style | 0 of 20 failed | not run |

What lies over a button, one run each:

| Case | Helper before | Only `checkCoverage: false` | Helper now |
|---|---|---|---|
| "Update" of an open menu over "Actions for c" | Never reached, no update sent | Pressed, one update sent | Never reached, no update sent |
| An open sheet over "Refresh" | Never reached, sheet open | Pressed, sheet closed | Never reached, sheet open |
| A button in a scrolled dialog, window 360 high | Pressed | Pressed | Pressed |
| The new test | Passes | Fails | Passes |

- `npm test`: exit 0, 661 tests, 660 passed, 1 skipped.
- The six files of page tests side by side, with two `yes` processes for each: 3 of 3 runs passed for every file.

## The review

Three rounds by Codex (`gpt-6.3-astra`, effort high) and Antigravity (`gemini-4-neon-high`) on frozen copies. Writers: claude. Record of each: cross-vendor review.

| Round | Source | Finding | Severity | Outcome | Evidence or change |
|---|---|---|---|---|---|
| 29 | Codex, Antigravity | With only `checkCoverage: false` the click goes to what covers the button, and the next try hides it | medium | Fixed | Reproduced, see the table. The helper looks for itself and sends no click. |
| 29 | Antigravity | A button under the head of a dialog is not scrolled free any more | low | Not reproduced, precaution taken | The case it named passed when it was run with that form. From the second try on the helper scrolls to the middle all the same. |
| 30 | Codex | The look was taken inside the second frame, so a cover added later in that frame got the click | medium | Fixed | Reproduced: cover clicked, with the helper before not. The look is a step of its own after the frames now; not clicked. |

Round 31: no findings from either. Tally: Codex 2 fixed; Antigravity 1 fixed, the same as one of Codex's, and 1 not reproduced. The change did not change after round 31.

## Approval

Codex (`gpt-6.3-astra`, effort high), delegated by the owner, on its second answer: "Approved: commit, push the branch fix/page-test-click and open a pull request against main". Its first answer was no, because the record called the finding on the head of a dialog fixed without a reproduction, and some of its claims had no evidence beside them. A merge was not asked for; it is the owner's.
