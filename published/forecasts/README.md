# Shown-forecast log

Written only by `npm run forecasts` (scripts/forecasts.ts) in the insights workflow, after each analyst run.
One JSON line per estimate the site showed, with the live market price at that moment, in `<YYYY-MM>.jsonl`.

Lines are never edited or removed. Each carries the hash of the line before it (`prev`) and its own (`hash`),
so an edit breaks the chain: the script refuses to append and CI (tests/forecastlog.test.mjs) fails.
The track record's report card (/track) is scored from this log only.
