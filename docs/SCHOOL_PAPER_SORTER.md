# School-paper sorter

A parent drops a scanned paper into `Sunny Inbox`; Sunny files it and keeps the record. Nobody has to manage it.
Code: `src/scripts/schoolPaperSorter.ts` (the sorter), `src/scripts/schoolPaperReader.ts` (the vision reader),
tests: `src/scripts/schoolPaperSorter.test.ts`.

## The folder

`~/Desktop/Sunny/` by default. When Google Drive for Desktop is signed in and has `My Drive/Sunny`, that folder is
used instead. `SUNNY_PAPERS_ROOT` overrides both.

```
Sunny/
  Sunny Inbox/        the parent drops papers here
  Sunny Library/<Child>/<Math|Spelling|Reading and writing|School news|Report cards and conferences|Other>/
  Needs a look/       anything unclear, with a one-sentence .txt saying why
  Checked by parent/  a paper with no name on it, moved here by a parent who confirmed whose it is
  How to add papers.txt   the naming contract the parent was given
```

Names: `YYYY-MM-DD <Child> <math|spelling|reading|writing> <homework|test|review|newsletter|report card|other>.<pdf|jpg|png|heic>`.
The date is the day she scanned it, not the homework date. Newsletters and report cards leave out the subject. A folder
with that name is many photos of one paper.

## What one run does, per paper

1. Waits if the paper changed in the last minute (still being copied).
2. Reads the file name. A name it cannot read goes to `Needs a look`. It never guesses the child.
3. Same bytes already in her chart → `Needs a look` ("already filed"); nothing is written twice.
4. Reads the paper. Page text comes from macOS's free on-device OCR (`scripts/paper-sorter/ocr.js`, Apple Vision, no
   Xcode needed). One vision-model call per paper (`SUNNY_PAPER_READER_MODEL`, default `claude-haiku-5-5`, owner
   2026-12-08: cheapest setup first, verify later) reads the name, questions, codes, marks and dates, and transcribes
   only pages OCR could not read. Every row names what read it (`modelId`: `apple-vision-ocr` or the model id), so a
   stronger model can re-read any paper later and show where they disagree.
   The name written on the paper must be the child in the file name and not her sister; no name, another name, an
   unreadable paper, or a reader failure → `Needs a look`. Newsletters carry no child's name and are accepted.
   A paper with no name (a blank "Name" line, an online test) is parked with a note saying to move it into
   `Checked by parent` if it is hers; from there it is filed, and `document.ingested.childFrom` records
   `parent_checked` (otherwise `name_on_paper`, or `file_name` for a newsletter). A paper in that folder that shows
   her sister's name is still parked.
5. Backs up her chart (`~/SunnyData/backups/paper-sorter-<child>-<time>.db`, kept 30 days).
6. Keeps the original by fingerprint in `~/SunnyData/documents/<child>/<sha256>.<ext>` (a photo folder keeps each photo
   plus a small `<sha256>.json` list of them) and writes into her chart:
   - `document.ingested` (kind, subject, the paper's own date, file name, where it is kept, optional parent note);
   - `document.page_read`, one per page, with the page's full text (searchable later);
   - homework and other papers: `paper.question`, one per question, with the Go Math `lesson` (e.g. `6.1`) and state
     `standard` (e.g. `3.OA.A.2`) beside the free-text skill and Sunny's reading of the answer;
   - tests: through `recordGradedTest` (the one path for graded tests): `graded_test.recorded` with the teacher's marks,
     score, help and accommodations and each item's `lesson`/`standard`, plus `paper.read` where Sunny's reading
     disagrees with the teacher. A spelling test is matched to her spelling list by its words. A test already in her
     record (chart rows or the older graded-upload files, matched by date within 3 days or the same chapter/unit and
     quiz/test) is not recorded twice: the paper and its text are kept and the summary says which record it matches;
   - `school.date_noted` for each test or due date a paper announces. Dates are only ever added; when a date for the
     same thing changes, a line goes to `record-changes.log` and both dates stay in her record. Each newsletter is
     written only to the child named in its file name, so a date is never copied to her sister.
7. Homework only: a copy goes to the existing intake's own inbox (`<context>/<child>/homework/incoming/`). The sorter
   does not start the Planner (it costs money, and the owner asked to confirm each new homework first). Start it with
   `npm run sunny:ingest:<subject> -- --child=<child> --file=<that file>`; the daily summary says it is waiting.
8. Moves the paper into `Sunny Library/<Child>/<folder>/` under its canonical name. Nothing is ever deleted.
9. Appends one line to `~/SunnyData/record-changes.log` and one plain-English line to
   `~/SunnyData/daily-summary/YYYY-MM-DD.txt`.

One bad paper never stops the run: it is parked and the next paper is filed. Log lines: ` 🎮 [paper-sorter] [...]`.

## Running it

```bash
npx tsx src/scripts/schoolPaperSorter.ts                       # sort the inbox once
npx tsx src/scripts/schoolPaperSorter.ts --dry-run --out=r.json # read and report, write nothing
npx tsx src/scripts/schoolPaperSorter.ts --library --dry-run --out=r.json [--only=<text>] [--notes=<notes.json>]
```

`--library` is the backfill: it records the papers already in `Sunny Library`, in place, as records only (no move, no
homework hand-off). `--notes` is a private JSON map `{ "<file name>": "<parent note>" }` (never commit it).

Environment: `SUNNY_CHART_DIR` (charts), `SUNNY_DATA_DIR` (default `~/SunnyData`), `SUNNY_PAPERS_ROOT`,
`SUNNY_PAPER_READER_MODEL`, `ANTHROPIC_API_KEY`.

## On Saori (after the owner approves the deploy)

`scripts/paper-sorter/install-saori.sh` installs `com.sunny.paper-sorter` (launchd): it runs at login, whenever the
inbox changes, and every 5 minutes, so it survives reboots. Logs: `~/SunnyData/paper-sorter-logs/<day>.log` (30 days).

macOS privacy: a launchd job cannot read `~/Desktop` or `~/Library/CloudStorage` until it is allowed. After installing,
check the day's log; if it shows `EPERM`/`Operation not permitted`, give `node` (in `~/.nvm/versions/node/*/bin/`)
Full Disk Access in System Settings → Privacy & Security, or the Desktop / Files and Folders permission when asked.

## Live copy of the charts (not installed)

`scripts/litestream/litestream.yml` is a ready Litestream config that streams each chart to an S3-compatible bucket
within seconds of every write. It needs the owner's own bucket and keys (Backblaze B2, Cloudflare R2 or S3). To turn it
on: create a bucket, put its name and endpoint in the file, `brew install litestream`, export
`LITESTREAM_ACCESS_KEY_ID`/`LITESTREAM_SECRET_ACCESS_KEY`, run `litestream replicate -config scripts/litestream/litestream.yml`
(or `brew services start litestream` with the config at `/opt/homebrew/etc/litestream.yml`). Restore with
`litestream restore -o /tmp/<child>.db s3://<bucket>/sunny/<child>`. The nightly text backup to the private records
repository keeps running either way.
