# Revision 2 of the spec (2026-12-23)

The plan review (Codex, finding 3; Antigravity, finding 2; `plan-review-1.md`) showed that the worker cannot tell a second window from a window that opens right after the first closed, without asking the first. Revision 2 changes one scenario, R1-S10: the first window is asked before its offers count for the second, and until then the host can be missing in both. `check-scenario-ids.mjs` against the approved revision 1: valid transition.

Approval: Codex (`gpt-6.3-astra`, effort high), delegated by the user, was given both revisions and answered: "Approved: revision 2 of the specification docs/specs/2026-12-23-orca-hosts.md", with the remark that R1-S10 resolves the ambiguity consistently with R1-S7 and the first specification's R22, and no blocking contradiction or unsafe behavior.

## Revisions 3 to 6 (2026-12-23)

Each came from a review of the plan and changed what the entry of the spec's record for it says; each was checked with `check-scenario-ids.mjs` against the revision before it (valid transition) and approved by Codex (`gpt-6.3-astra`, effort high), delegated by the user, with the answer "Spec revision N: Approved".

| Revision | Change | From |
|---|---|---|
| 3 | R1-S10: a window that opens empties the offers in every window until its read has answered | plan-review-3.md |
| 4 | R1-S10 follows the read that began last; R1-S7 names the first spec's exception for a late word; the times hold for up to four windows | plan-review-4.md |
| 5 | The four windows are those that the plugin counts | plan-review-5.md |
| 6 | A pause that began while more windows counted runs to its end | plan-review-6.md |

Antigravity (`gemini-4-neon-high`) reviewed revisions 4, 5 and 6 with the plan (rounds 5 to 7) and found that each matches the worker's code.
