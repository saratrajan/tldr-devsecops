# Monthly Feed scheduled task: design

Status: draft for approval. Date: 2026-12-10.

## Intent

Sarat makes a Monthly News Video (LinkedIn, about 4 minutes, 10 stories, Alice and Michael voices) from the tldr-devsecops feed. Today he assembles the month by hand (November was PR #5 and #6). He wants a scheduled task that, on the last day of each month, builds the two inputs for that video and commits them to `main`:

1. a monthly feed JSON: the month's 10 best stories, ranked
2. a two-host podcast script (the voice-over text) for the same 10 stories

The storyboard (cards, diagrams, timings) is NOT part of this task. It is made later, by Sarat, with the video skill.

The task must be "at par" with the existing Daily TLDR Digest scheduled task: unattended, scripts do all repo writing, lint before push, direct push to `main`, one result marker, one push notification, no branches, no PRs.

## Goals

- On the last calendar day of each month, `feed/months/<Mon>-<YYYY>/` gains `<YYYY>-<MM>-monthly.json` and `<YYYY>-<MM>-monthly.script.txt`, pushed to `main`.
- Output has the same shape as the November files already in the repo (`feed/months/Nov-2026/`).
- A bad file can never reach `main`: a publish script validates both files first and writes nothing on failure.
- Re-running for the same month replaces that month's two files (safe for a manual re-fire).
- Ranking and script rules stay in the existing skills (`tldr-story-priority`, `linkedin-tldr-weekly` Monthly section, `transcript-to-two-host-podcast` for the dialogue form). The task prompt names them and does not copy their rules, so Sarat's pending skill updates carry through.

## Non-goals

- No storyboard, no video, no audio, no Kokoro or Chirp synthesis.
- No change to `feed/index.json`, the Android app, or the daily routine. Monthly files are not listed in the index (November's is not).
- No Gmail access. The task reads only `feed/days/*.json` of the month.
- No creation of the skill (Sarat is still updating the related skills internally).
- No pull requests, no branches.

## Anti-goals (failure even if it technically runs)

- A monthly file on `main` that fails lint, or has fewer or more than 10 stories.
- A script that says "now", "today", "this week" or weekdays about month-old stories (time-anchor rule), or that spells AI/API/AWS with spaces.
- A task that fires on the 28th to 30th and publishes a half-month edition.
- A task that edits repo files by hand, or touches `podcast` branch, `feed/days`, `feed/index.json`.
- Noisy notifications on the days it correctly does nothing.

## Constraints

- Cloud scheduled task, fresh session each run, repo `saratrajan/tldr-devsecops` cloned from GitHub (same as the daily task's clone step), pushing to `main` over the session's git proxy.
- Daily task runs weekdays 07:32 America/Los_Angeles and takes about 3 minutes. Weekends have no feed day.
- Cron has no "last day of month".
- `scripts/lib/edition.js` `lint()` already accepts the November monthly (1 to 12 pages, TOP 1 to 6, allowed keys `version,date,source,counts,total,TOP,P`). `scripts/lib/podcast.js` `lintScript()` accepts the November script except the word count (built for the 800 to 1200 word daily podcast).
- Network: Default-TL;DR environment (huggingface hosts only beyond defaults). The monthly task needs only GitHub.

## Approaches considered

- **A. Self-contained prompt.** The prompt tells the session to read the days, write the files and run git itself. No repo change. Rejected: nothing validates the files before an unattended push to `main`.
- **B. Prompt plus `scripts/publish-monthly.js` (chosen by Sarat).** The session writes the two files to `/tmp`; the script guards, validates, writes, commits, pushes. Mirrors `routine-publish.sh` / `publish-feed.js`.
- **C. Thin prompt that calls a new skill.** Rejected for now: the skill is not ready, and Sarat said not to create it yet.

## Design (approach B)

### Pieces

1. **`scripts/publish-monthly.js`** (Node, no new dependencies), plus **`scripts/routine-publish-monthly.sh`** wrapping git the way `routine-publish.sh` does (fetch, `checkout -B main origin/main`, retry push 4 times with backoff, `NO_PUSH=1`, bot identity "TLDR Feed Bot", commit message `feed: monthly YYYY-MM`). Result marker written to `$MONTHLY_RESULT_FILE` (default `/tmp/tldr-monthly-result`): `published | unchanged | notmonthend | nofeed | failed`.
2. **Tests** added to `scripts/test.js` using the existing temp-folder pattern (`FEED_DIR`).
3. **Scheduled task** named "Monthly TLDR Digest" with the prompt below.
4. **README** paragraph under "Feed" describing the monthly files and the two commands.

### `publish-monthly.js` behaviour

Usage: `node scripts/publish-monthly.js --check [--today YYYY-MM-DD]` and `node scripts/publish-monthly.js <monthly.json> <script.txt> [--today YYYY-MM-DD]`.

- **Guard (`--check` and before any write).** "Today" is the date in America/Los_Angeles (or `--today`). Proceed only when tomorrow is day 1 of a month; else exit 4 (`notmonthend`), writing nothing.
- **Manual month override.** `--month YYYY-MM` skips the guard and builds that month (any past month, including a re-fire on the 1st). It is used only when a person fires the task by hand and names a month in the run message; the schedule never passes it. `--check --month` still confirms feed days exist.
- **Month and files.** Month is taken from today (or `--month`). Folder `feed/months/<Mon>-<YYYY>/` where Mon is the English three-letter abbreviation (`Jan`..`Dec`; `May-2026`, `Jun-2026`). Files `<YYYY>-<MM>-monthly.json` and `<YYYY>-<MM>-monthly.script.txt`.
- **`--check` also** confirms at least one `feed/days/<YYYY>-<MM>-*.json` exists; else exit 5 (`nofeed`).
- **JSON validation.** Run `sanitize()` then `lint()` from `lib/edition.js` (counts and total are computed, incoming values ignored). Additionally: exactly 10 pages in `P`; `date` must be a feed day that exists in `feed/days/` and fall in the month, and is the month's last feed day; every story URL must appear on some page of some `feed/days/<month>` file (stops invented links); no URL or headline duplicated within the 10.
- **Script validation.** `lintScript()` from `lib/podcast.js` with its word-count error replaced by the monthly range: error below 550 or above 720 words (aim 600 to 650). Plus: first line is exactly `HOST_A: Hi, I'm Alice, and this is the T L D R Monthly Digest for <MonthName>. Ten stories in four minutes.`; lines "Story two." through "Story ten." each present once as the start of a turn; last two lines exactly `HOST_B: That's our brief. Thanks for listening. I'm Michael.` and `HOST_A: And I'm Alice. See you next month.`; no `A I`, `A.I.`, `A P I`, `A W S`; none of the time words (now, today, tonight, this week, this month, currently, recently, yesterday, tomorrow, just, latest, so far, ongoing, still, and weekday names) except from a short allow-list in the script. Time-word hits are errors, not warnings.
- **Write.** Only after all checks pass. Identical bytes to what is on disk: exit 2 (`unchanged`).

### Daily-feed sources of truth

The task reads every `feed/days/<YYYY>-<MM>-*.json` of the month. Each day's `P` holds pages (types `article`, `list`, `grid`); stories live in article pages and list items.

### The scheduled task

- **Name:** Monthly TLDR Digest.
- **Schedule:** `CRON_TZ=America/Los_Angeles 0 18 28-31 * *` (18:00 Pacific, days 28 to 31). Cron cannot express "last day", so the script decides. 18:00 is well after the 07:32 daily feed. (Exact minute may be jittered when created.)
- **Environment:** same as the daily task (Default-TL;DR). No connectors needed. Permission mode as the daily task.
- **Notification:** same settings as the daily task (its stored settings: push on, email off, Slack off). The daily prompt also tells the session to send one push itself at the end, wrapped in routine summary tags; the monthly prompt does the same, only when it published or failed. On `notmonthend` days (about 3 of the 4 firings a month) the final reply is the one line "Not month end." and no push is sent. Whether the built-in push also fires on such a run cannot be known from the configuration alone: the dry run below checks it, and if it does, the built-in push is turned off and the prompt's own push is kept.
- **Skills in the session:** the daily task already relies on account skills inside its unattended sessions (its prompt says "Use the create-news-design skill" and "Use caveman skill"), and the three skills named here are on the same account. The dry run below confirms they load; if one does not, the run reports failure rather than guessing the rules.
- **Run message overrides (manual fires only):** the prompt says: if the run message contains `month: YYYY-MM`, pass `--month YYYY-MM` to every script call; if it contains `dry run`, also set `NO_PUSH=1` so the wrapper commits locally and does not push. Scheduled fires carry no message.
- **Prompt (skeleton, written in the daily task's style):**
  - Unattended; only outputs are one push notification and a one-line final reply.
  - REPOSITORY: use `saratrajan/tldr-devsecops`, work in it or clone to `~/tldr-devsecops`. Create no branches or PRs. Do not edit or add repo files yourself; the scripts do all writing.
  - STEP 1: run `node scripts/publish-monthly.js --check`. If exit 4: stop silently, final reply "Not month end." If exit 5: notify failure (no feed days), stop.
  - STEP 2: read every feed day of the month. Load the `tldr-story-priority` skill: use its LinkedIn mix, 10-story column, merge follow-ups of one event into one story, list feed day and page. Overrides for unattended use: do not ask for an OK; do not show tables; the rank comes from the skill alone; a skipped or cut story needs no discussion.
  - STEP 3: write `/tmp/monthly/monthly.json` (feed shape: `{date, source:"gmail", TOP, P}`; `date` = last feed day of the month; 10 article pages ordered by rank; TOP = up to 6 `[headline, pageNumber]`; do not write counts). Same content rules as the daily STEP 4a: no email addresses, sponsor, referral, unsubscribe or job links; story links exactly as in the feed.
  - STEP 4: write `/tmp/monthly/monthly.script.txt` following the Monthly edition script rules of the `linkedin-tldr-weekly` skill (first/last lines, "Story two." to "Story ten.", 600 to 650 words, numbers in words, unspaced AI/API/AWS, time-anchor every statement as of the month's last day, only facts on the feed pages) and the dialogue form of the `transcript-to-two-host-podcast` skill (`HOST_A:` / `HOST_B:`, one turn per line). Skip that skill's voice and audio steps entirely.
  - STEP 5: run `bash scripts/routine-publish-monthly.sh /tmp/monthly/monthly.json /tmp/monthly/monthly.script.txt`. Read `/tmp/tldr-monthly-result`: `published` done; `unchanged` done; `failed`: read the error lines, fix the files once, run again; if it fails again, notify failure.
  - STEP 6 NEVER DO: open any link; touch `feed/days`, `feed/index.json` or the `podcast` branch; push anything except via the script.
  - STEP 7: notify once: "Monthly feed ready for <Month YYYY>: 10 stories, script <n> words" or the failure line.

## Calls made by the designer (not yet confirmed by Sarat)

- Folder name `Mon-YYYY` with three-letter months, matching `Nov-2026` (his request said "December-2026"; the repo he committed says `Nov-2026`).
- Run time 18:00 Pacific on days 28 to 31, guard in the script.
- `date` field = the month's last feed day (so a Sunday month-end uses Friday).
- Script word range 550 to 720 as hard limits; the skill's 600 to 650 is the aim.
- Script follows the video's pronunciation rules (unspaced AI/API/AWS), not the daily Kokoro podcast's spaced style.
- Monthly files are not in `feed/index.json` and `lint-feed.js` is left unchanged.
- Time-word hits fail the lint (strict), with a small allow-list, because the November script needed exactly this fix after the fact.
- Replace-on-rerun for the same month, and a `--month` override for manual re-fires (the guard would otherwise refuse on the 1st).
- A manual dry run (`dry run month: 2026-11`) before the first real run; validator constants hand-synced with the skills in one file.
- I create the scheduled task myself once the code PR is merged.

## Validator constants

The mechanical form rules (opening line, closing lines, "Story two." to "Story ten." markers, word range, time-word list, banned initialism spellings) live in one file, `scripts/lib/monthly.js`, with a comment pointing at the skill section they mirror. They are hand-synced when the skills change. If the skills drift ahead of the script, the effect is a visible failed run and a failure push, never a bad file on `main`. The prompt tells the session the script is the authority on mechanical form and to fix its files to pass it.

## Rollout order

1. Code PR (scripts, tests, README, this doc) is merged to `main` by Sarat. The scheduled session clones `main`, so the task cannot work before this.
2. Create the scheduled task live (disabled first if possible; it only fires on days 28 to 31 anyway), in the same environment as the daily task.
3. Dry run by manual fire: run message `dry run month: 2026-11`. It must read November's feed days, produce the files, pass the script's checks, commit locally without pushing, and show whether the skills loaded and whether a push notification fired on its own. Compare the output to the hand-made November files.
4. Leave it enabled. First real run: 2026-12-31 18:00 Pacific. Days 28 to 30 should show "Not month end."

## Left to the builder

Exact code structure, test cases, the time-word allow-list, how to derive "last feed day" and the URL cross-check efficiently, the exit-code table details, and wording of the task prompt beyond the skeleton above.
