# Research and data-maintenance workflow

This workflow is separate from the public site. The site only reads the JSON in `data/`. Nothing here
runs in the browser, and the site never calls an AI or a paid service.

## Rules

1. **Every change needs a source.** A proposal that cites a source id must either point to an entry already
   in `data/sources/` or include a complete `new_source` (title, publisher, https url, licence,
   reference_date, accessed).
2. **Verified data is never overwritten automatically.** If a proposal conflicts with a `verified` value,
   the change goes to `review-queue.json` with status `needs-review`, and the current value stays.
3. **"Verified" needs evidence.** A proposal marked `verified` without an `evidence` locator (table, page,
   quoted line) is downgraded to `unverified`.
4. **Uncertain items are flagged, not guessed.** Use `needs-review` with a `note` when sources disagree.
5. Researchers, human or agent, **write proposals only**. They never edit `data/` by hand.

## Cycle

```
node scripts/research/report.mjs            # 1. see what needs attention → research/FLAGGED.md
#                                             2. research: write research/proposals/<date>-<topic>.json
node scripts/research/apply.mjs             # 3. dry run: shows added / updated / queued / rejected
node scripts/research/apply.mjs --write     # 4. apply; conflicts → review-queue.json; proposals → proposals/applied/
#                                             5. human: set "decision" on queue items (see below)
node scripts/research/apply.mjs --resolve   # 6. apply human decisions
npm run validate && npm test                # 7. must pass before committing
```

Every applied change is logged in `research/CHANGELOG.md`. Commit the data, changelog and queue together,
then open a pull request so the change is reviewed before it reaches `main` and GitHub Pages.

## Proposal format

See `proposals/example.json.sample`. Each change has:

| Field | Meaning |
|---|---|
| `op` | `set` (replace the object at `pointer`) or `append` (add to the array at `pointer`; matched by text/name) |
| `file` | data file, e.g. `data/stats/districts.json` |
| `pointer` | JSON pointer inside it, e.g. `/meherpur/area_km2` or `/dhaka/facts` |
| `value` | a metric / fact / summary / landmark object as defined in `CLAUDE.md` (without `source`) |
| `source` | registry id |
| `evidence` | where in the source the value is stated (required for `verified`) |
| `new_source` | registry entry, only when `source` is new (saved to `data/sources/research.json`) |

## What apply.mjs decides

| Existing value | Proposal | Result |
|---|---|---|
| none | anything | **added** |
| same value | same or weaker status | unchanged |
| same value, not verified | verified + evidence | **updated** (status raised) |
| different, not verified | verified + evidence | **updated** |
| different, verified | anything | **queued** for human review, current value kept |
| different, not verified | not verified | **queued** |
| source missing/incomplete | anything | **rejected** |

## Human review

In `review-queue.json`, set each item's `"decision"` to `"accept"` (take the proposed value as verified)
or `"keep-current"` (keep the existing value and mark it verified). Optionally add `"reviewed_by"` and `"note"`.
Then run `apply.mjs --resolve`. Items with `"decision": null` stay in the queue.

## Using Claude Code for research

`.claude/agents/bd-researcher.md` defines a research subagent. Ask Claude Code, for example:
"Use the bd-researcher agent to resolve the needs-review items in research/FLAGGED.md for Khulna Division."
It reads `FLAGGED.md`, checks sources, and writes a proposal file. It does not edit `data/`, so the rules above
still apply. You run `apply.mjs` and review the result.

## Schedule

`.github/workflows/research-report.yml` runs the report monthly (and on demand) and uploads `FLAGGED.md`
as a workflow artifact, so stale sources and open items stay visible.

## Boundaries

Geometry is rebuilt with `node scripts/build-geo.mjs` (needs network and `npx mapshaper`). After a rebuild, review
the git diff of `data/geo/` and run `npm run validate`. The validator checks counts, id matching and geometry validity.
