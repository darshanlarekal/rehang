# Rehang

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Can you put a sentence back in a museum?**

Fifteen sentences have come loose from fifteen museum descriptions. You get three pictures at a time. SubQ Savant gets no pictures, just the slips and **15,159 catalog records in one request**. The museum’s original database grades both of you.

[Watch the record replay](demo/trace.mp4) · [Try the window mystery](demo/window.mp4) · [See the recorded comparison](demo/comparison.png)

**Why the whole catalog?** In a separate blind test, a museum note mentions a tiny landscape seen through a window. Savant had no images. Keyword and semantic search left the correct painting out of a 688-record shortlist. Even expanding retrieval to 5,530 distinct records missed it. With the full catalog, Savant returned the right painting. You can inspect the exact text, the two answers and a case where the shortlist won instead.

![Three landscapes in the first gallery, Skies on fire](demo/gallery.png)

## Play, investigate, repair

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory web
```

Open [the gallery](http://127.0.0.1:8000/). Pick a picture or press A, B or C for each sentence. Check the room, then select a work to see the original passage. Progress stays in the browser.

- [Tabletop game](demo/Rehang-tabletop.pdf): print single-sided, keep the key separate and cut out the loose slips. Five rooms and two disputed archive notes are playable without a device. [Preview or print from the app](http://127.0.0.1:8000/#paper).
- [Blind quiz](http://127.0.0.1:8000/#quiz/L06) starts with a sliver of landscape in a window. Pick the museum original from the works on the wall, then see what each run chose. Expand a picture and tap a detail to magnify it, or use Enter and the arrow keys. Finish the nine cases to save a spoiler-free PNG scorecard.
- [Trace a record](http://127.0.0.1:8000/#trace/sample/L06) follows one original through the two requests. Each mark is one record in catalog order. Click any mark or use **Inspect** to read the exact redacted entry. Switch to **Full catalog**, then open Savant’s choice to locate its quote. **Save case image** makes a PNG of the recorded pair.
- [Savant results](http://127.0.0.1:8000/#results) compares the full catalog with a keyword shortlist. Choose a paired outcome, such as **Only shortlist right**, to see the individual cases. **Verify both runs locally** checks the evidence and lets you download the exact request bodies.
- [Archive sample](http://127.0.0.1:8000/#sample) repeats the test on a different field and automatically selected objects. [Compare its shortlist](http://127.0.0.1:8000/#sample/coverage) with 192 other batches. Only the first batch went to Savant.
- [Review desk](http://127.0.0.1:8000/#review) lets you investigate competing proposals, search every record, correct the model or leave a note unresolved. The museum answer appears after your decision.
- [Import two spreadsheets](http://127.0.0.1:8000/#review/import) and export reviewed links using your own accession numbers. No key or Python needed for local review. **Try the Cleveland museum data** lets you test the same workflow with real records and attach the saved Savant answers.

No visitor key, install or remote assets required. Publish `web/` as a static site. For an air-gapped review, `bun offline.js Rehang.html` packages the entire exhibit, including the compressed catalog, into one file. Open that file directly in a modern browser. Bun is only needed for this optional build step. Following an external museum link still requires internet access.

**Prepare a public copy without copying your working folder.** From the project root, choose a new output directory:

```sh
mkdir -p release
python3 release.py release/public
```

Extract `Rehang-source.zip` into a clean public repository. Deploy only the contents of `Rehang-site.zip` to a static host, with `index.html` at the top. Both ZIPs use an explicit list of public files and the pinned exhibit checksums. Neither includes `.env`, reviewer files, your local collection or the model weights. Review any edits to public files yourself before sharing. Nothing is uploaded by this command.

![A blind identification challenge with two museum works](demo/quiz.png)

The quiz uses every archive note where at least one run proposed a wrong object. It shows the real source plus the distinct wrong proposals in record-number order, without identifying the runs until you choose. If both picked the same wrong work, it appears just once. The quiz deliberately selects mistakes and gives players pictures. Its scores are **not** comparable with the text-only experiment.

## Which records could Savant actually see?

![The full-catalog and shortlist replay for the museum’s window note](demo/trace.png)

The replay covers **50 paired decisions across three experiments**, not 50 independent objects. The two gallery conditions use the same 15 works. The archive sample adds 20 different works.

- [Vesuvius](http://127.0.0.1:8000/#trace/results/L02/keyword/73) is missing at 73 hits per query. Move one step to 74: another label’s search brings it into the pool. Its own sentence ranks it 2,631st.
- [Van Gogh](http://127.0.0.1:8000/#trace/results/L09/keyword/1/solo) ranks 13,990th for the sentence alone. Switch **Queries** to **All labels & clues**: the room clue ranks it first. Compare [the actual run without clues](http://127.0.0.1:8000/#trace/fragments/L09).
- [The merchant’s daughter](http://127.0.0.1:8000/#trace/sample/L19) was in both requests. The shortlist got the portrait right. Full context did not.

**Test depth** uses the first 1–200 results from every selected search. It recomputes the union of record IDs, not a model answer. The URLs preserve the experiment, case, search settings and whether you used just one query or the whole group. For each query, the browser has the full keyword rank of each original and only the top 200 semantic results.

**Could a better query have worked?** In the [window replay](http://127.0.0.1:8000/#trace/sample/L06), open **Try your own keyword search**. Use the loose text to reproduce rank 802, then try `Bouts Annunciation Gabriel`. Inspect the top 20 and the terms the original actually contains. This is deliberately open book: you already know the answer. The search runs locally on the same redacted records. It never enters the URL, contacts Savant or changes a recorded score. Equal scores, including zeroes, follow catalog order.

## Gallery: five rooms, fifteen loose sentences

| Context supplied to Savant 1.4 | Records | Input tokens | Correct sources present | Exact matches |
| --- | ---: | ---: | ---: | ---: |
| Full catalog + room clues | 15,159 | 2,770,842 | 15/15 | **15/15** |
| BM25 shortlist + room clues | 360 | 65,728 | 12/15 | **12/15** |
| Full catalog, fragments alone | 15,159 | 2,770,174 | 15/15 | 7/15 |
| BM25 shortlist, fragments alone | 281 | 50,074 | 7/15 | 6/15 |

All 15 quotes in the full room-aware run occur verbatim in the proposed records. The shortlist model got every answer it could see in that condition. Its three misses were already lost at retrieval. Increasing the depth to 74 per query would put all 15 originals into the pool. **Coverage is not accuracy**: the slider recomputes availability, not new model responses.

Try **Skies on fire**. The smoke over a river belongs to Turner’s London, not a volcanic eruption or a sunset. Keyword search ranked the correct record 282nd for this sentence. Even pooling results for all the other fragments and room clues left it out. The full-context run returned record 5180 and quoted the surviving description of the 1834 fire.

This is an exploratory, handpicked demonstration. The first runs used only fragments, **still ordered by room**, so adjacency could hint at relationships. The full run’s L09 returned the right ID but a nonliteral quotation. Requiring both the right ID and an exact quote changes the fragment-only comparison to **6/15 versus 6/15**. The room-aware scores do not change.

After seeing the first scores we wrote five packing notes about relationships among the works: shared studios, different media, one landscape described in terms of another. Neither accession IDs nor candidate lists appear in the notes. Both conditions received the same clues in the second experiment. BM25 also got 20 additional retrieval slots per note.

## Archive sample: lost links, no handwritten clues

What if a database migration separated museum notes from their objects? `drawer.py` removes the “Did you know?” field on **every record**, not just the targets. It excludes the 15 gallery works from selection, keeps unique notes of 60–220 characters, orders them by SHA-256 of `revision:accession`, then takes the first 20 not copied anywhere in the surviving text. No search rank, model prediction or manual difficulty filter enters the selection. The catalog itself retains its independently shuffled order.

The hybrid control pools up to 20 BM25 and 20 BGE results per note. Duplicates collapse, and one query can rescue a different note’s source. Both runs receive the same 20 notes and instructions. These are different objects and a different field from the gallery. Compare the two runs **within** each experiment, not across tabs.

| Savant 1.4, no clues | Records | Input tokens | Correct sources present | Exact matches |
| --- | ---: | ---: | ---: | ---: |
| Full catalog | 15,159 | 2,593,120 | 20/20 | **13/20** |
| BM25 + BGE shortlist | 688 | 117,386 | 13/20 | **12/20** |

**On the 13 originals both requests contained, the shortlist won 12 to 11.** The full run recovered two of the seven excluded originals, L06 and L11, and explicitly called both identifications uncertain. All 40 quotes were literal, but a quote may establish little about the missing note. The study does not show that more context always improves reasoning. It shows exactly where this shortlist removed useful evidence. [See the sample results](demo/sample.png) or try three cases:

- [L06, The Annunciation](http://127.0.0.1:8000/#trace/sample/L06/hybrid/200). Even at 200 results per method per note, Albert Bouts’s painting is missing. Switch to **Full catalog** and open the original, record 8391. Savant’s explanation called the identification uncertain. This larger search pool is a retrieval-only calculation, not a third API call.
- [L11, Horse](http://127.0.0.1:8000/#trace/sample/L11/hybrid/24). Just four more results per search would have included this source in an 822-record pool. A different note, L07, retrieved it. Savant’s full-context quote lists desk objects, not a horse.
- [L16, Saint Jerome](http://127.0.0.1:8000/#review/L16). Both runs quoted the wrong print. Compare two similar titles and passages, then inspect the museum’s actual source. A verified quotation is not a verified link.

### Was our sample typical?

At the recorded depth of 20 per method per note, hybrid search retained **13 of 20** originals in the Savant batch. Among the other **192 batches** the median was **14**. Of these, 47 had fewer than 13, 36 tied, and 109 had more. Just two retained all 20.

We continued the same hash order through all 3,865 eligible notes, without reusing the recorded 20. Five notes were left over. We ran the same two searches for the other 3,840 and pooled results **within** each batch. The hybrid pools averaged 684 distinct records and excluded 1,177 originals in total. At depth 200 they averaged 5,354 records and excluded 359.

[Change the method and cutoff](http://127.0.0.1:8000/#sample/coverage), then choose **Browse batches** to read any of those notes beside the record it came from. Share the address to keep the settings, for example [hybrid at 200](http://127.0.0.1:8000/#sample/coverage/hybrid/200). **Coverage CSV** exports the first depth at which each source entered its batch’s combined pool, leaving blanks for sources absent through depth 200. Batch 1 is the recorded sample.

These are availability counts, **not** additional Savant answers or evidence of accuracy on 3,840 notes. `cohorts.py` reproduces the comparison using the pinned `drawer/peers.json.gz` semantic lists and a fresh BM25 ranking.

![The recorded shortlist against the other 192 batches](demo/coverage.png)

![Reviewing two competing proposals](demo/review.png)

## How Savant is used

`collection.py` takes the Cleveland Museum of Art’s image-backed CC0 records with a description, excluding Arms and Armor. It normalizes HTML and whitespace and orders records by a hash of the accession number. For every gallery sentence in `rooms.json`, it removes the text without a gap marker and rejects any run where it survives elsewhere. Accession fields and image paths stay out of the prompt. The bracketed integers are positions in the shuffled catalog.

`savant.py` sends the surviving text and all detached fragments to `subq-savant-1.4` through SubQ Chat Completions. Savant makes a joint assignment across works, proposes one record per fragment, quotes a surviving passage and explains the link. A JSON schema requires one answer per label. It cannot force the correct ID, a real quote or a unique selection. `score.py` grades IDs exactly as returned, independently checks literal quotes and rejects recordings with the wrong request hash. A record outside the submitted context never earns credit.

The control is an independent Savant request. `retrieval.py` ranks the **same redacted text** using BM25 (k1 1.5, b 0.75, positive IDF, case folding, stop words, no stemming). Each shortlist retains the original IDs and ordering. The archive sample also uses [BGE-small-en-v1.5](https://huggingface.co/BAAI/bge-small-en-v1.5) by BAAI (MIT), via [Xenova’s pinned quantized ONNX model](https://huggingface.co/Xenova/bge-small-en-v1.5/tree/ea104dacec62c0de699686887e3f920caeb4f3e3). `semantic.py` uses its query instruction, truncates at 512 tokens, and ranks by cosine similarity of normalized CLS vectors. No answer key is passed to either ranker.

**Limits.** One completed run per condition, not a benchmark of all collections or retrievers. Public descriptions may have appeared in training. A true quote can support a wrong identification. These are answer and usage extracts, not signed attestations. No museum data was damaged. Model suggestions require human review.

## Reproduce the experiments

Python 3.11+, standard library only. The pinned catalog and top 200 semantic results per query are included. `recording.json` and `control.json` hold the room-aware responses; `ungrouped/` and `drawer/` hold the other pairs. Rebuild the exhibit from those receipts, offline:

```sh
python3 score.py
python3 score.py --ungrouped
python3 score.py --drawer
python3 traces.py
python3 cohorts.py
python3 -m unittest test_rehang test_drawer test_traces test_trial test_cohorts test_annotations test_release
```

`traces.py` checks the graded cases against all six saved responses and the catalog before writing the search rankings. After replacing a recording, regenerate its results and the rankings together. To detect drift from the published release, run `sha256sum -c SHA256SUMS` before rebuilding. This compares the six response extracts, source data, ranked lists and results with a fixed local manifest, not a provider signature.

**Verify without trusting the displayed totals.** In any results tab, select **Verify both runs locally**. The browser reopens the original records, removes the held-out text, reconstructs both JSON payloads and checks byte counts and SHA-256 digests. It recalculates ID matches, source availability and verbatim quotes, checks the proposed artwork IDs and titles, and reruns BM25 to check every top-200 list and source rank. The semantic lists come from the recorded BGE run. This checks internal consistency, not provider authenticity. Use HTTPS, localhost or the offline file for browser SHA-256.

Download a rebuilt request from the verifier, or make the same file from the CLI. `--prepare` uses neither credentials nor the network. Request files contain the actual text. The Python tools create private requests, recordings, trial files and reviewed outputs with owner-only permissions on POSIX. The browser uses your normal download settings. Keep all private files outside `web/`.

```sh
python3 savant.py --prepare --drawer full.request.json
python3 savant.py --prepare --drawer --control hybrid.request.json
```

To rerun live, set `SUBQ_API_KEY` in your environment or use a single `SUBQ_API_KEY=value` line in `.env` beside `savant.py`. An environment variable takes precedence; the file is not a shell script. Keep `.env` out of version control and serve only `web/`. Check [current rates](https://docs.subq.ai/using-the-api/models/) first: one full call sends millions of tokens and may take several minutes. The CLI refuses to overwrite recordings. Savant samples at temperature 1; new scores may differ.

```sh
python3 savant.py full-new.json
python3 savant.py --control shortlist-new.json
python3 score.py --full full-new.json --control shortlist-new.json --out comparison.json
```

Add `--ungrouped` or `--drawer` to **all three** commands to change the experiment.

<details>
<summary>Rebuild semantic rankings from the pinned model (optional)</summary>

```sh
python3.12 -m venv .venv
.venv/bin/pip install numpy==2.3.5 onnxruntime==1.23.2 tokenizers==0.22.1
base=https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/ea104dacec62c0de699686887e3f920caeb4f3e3
mkdir -p .cache/bge
curl -fL "$base/tokenizer.json" -o .cache/bge/tokenizer.json
curl -fL "$base/onnx/model_quantized.onnx" -o .cache/bge/model_quantized.onnx
.venv/bin/python semantic.py .cache/bge .cache/rebuilt.json
.venv/bin/python cohorts.py --embed .cache/bge --semantic .cache/peers.json.gz
python3 cohorts.py --semantic .cache/peers.json.gz --out .cache/peers.json
```

The script checks both file hashes. Hardware-dependent quantization can change near ties. The included `drawer/semantic.json` preserves the exact retrieval order used for the recorded control. To experiment with a new ranking in a separate working copy, use the rebuilt file in its place and make a new control request.

</details>

## Review your own archive

### From spreadsheets, entirely in the browser

1. In **Review desk → Import CSV**, select a catalog and a table of detached notes. Use UTF-8 with column headers and comma, semicolon or tab separators. Quoted commas, doubled quotes and multiline text are supported. Each file can be up to 64 MiB.
2. Pick an **ID column** and a **text column** for each file. The preview shows the first row and row count. Use unique, nonblank IDs within each file. Only these four columns enter the review. Each note should belong to a different object.
3. **Start local review**. Suggestions favor uncommon words shared with the note. They ignore common English function words and terms found in over half the catalog. A number like `3,364` won't match `3` on a measuring label. These suggestions are local, not Savant or the benchmark retriever. Search by ID or words to override them. Only your explicit decisions create links.
4. **Links CSV** gives one row per note: `note_id,status,record_id,note,comment`. Pending and set-aside notes have no target. Join on `record_id` without editing the original catalog. Import both ID columns as text to keep leading zeros. Cells starting like spreadsheet formulas are prefixed with an apostrophe for safety.
5. **Save archive** keeps the selected data and original identifiers in a JSON file. **Export decisions** saves the review separately. To resume, open the archive followed by the decisions. Reordering even the IDs of two identical descriptions invalidates old decisions. Keep both files private.

![Mapping two spreadsheets for a local review](demo/import.png)

To run the spreadsheet, review and replay checks, use `node --test test_archive.mjs test_decisions.mjs test_trace.mjs test_peers.mjs` with Node 22.12 or later. Node is not needed to use the desk.

### Hand approved links to a collection system

If each catalog ID identifies a web page under a common HTTPS directory, export a [W3C Web Annotation](https://www.w3.org/TR/annotation-model/) page. This requires the original archive **with identifiers** and your own decisions, not a Savant recording. For the Cleveland CSV example, choose **Save archive** and **Export decisions**, then put both downloads in `private/` with the names below:

```sh
python3 annotations.py private/collection.archive.json private/reader.decisions.json \
  private/collection.annotations.jsonld --record-base https://www.clevelandart.org/art/
```

For your own collection, replace the base with its record directory, including the trailing slash. Each accepted note becomes a plain-text annotation targeting its record URL. The record ID is encoded as one URL segment, so `001` stays `001` and a slash inside an ID is data. The export does not guess where the text appeared. It excludes pending and set-aside notes, reviewer comments, model suggestions and catalog descriptions. **The approved text and target URLs are still sensitive.** Inspect the new file before sharing it. This command runs locally and never edits the museum’s records.

### Get an independent second opinion

Give two reviewers **the same archive**, not each other’s judgments. Have each use **Export decisions** separately. To compare, open the archive, restore your decisions with **Open file**, then choose **Second opinion** and select the other reviewer’s `.decisions.json`. Both the request and the original record and note IDs must match.

The queue separates matching links, differences, shared deferrals and one-sided reviews. **Differences** includes a link versus a deferral, but a pending note is not a vote. Inspect either record and revise your own decision if necessary. The comparison updates immediately. **Dismiss** removes the other file; its choices and comments never enter your export.

### Test recovery on a collection where you know the links

Start with a UTF-8 CSV with columns `record_id,description,note`. Use one row per record and leave the note blank for distractors. Keep this file under `private/`, outside `web/`. The following example makes a blind trial with 20 eligible notes, entirely offline:

```sh
mkdir -p private
python3 trial.py prepare private/catalog.linked.csv private/study --count 20 --seed study-1
```

The script removes the **entire** note column, excludes blank notes, duplicates and notes copied into retained descriptions or IDs, then shuffles the records and eligible notes independently. It normalizes case and whitespace for the exclusion checks. The same seed reproduces the trial even if CSV rows are reordered. Review the remaining prose for other giveaways.

Share only `private/study.archive.json` with authorized reviewers. It contains the descriptions and original record IDs. Keep the CSV, `private/study.answers.json` and scores private. Reviewers open the archive in **Review desk → Open file**, then export decisions.

**Score a returned review in the browser.** As organizer, choose **Open file** three times: the original `.archive.json`, the reviewer's `.decisions.json`, then your `.answers.json`. The report distinguishes correct links, wrong links, deferrals and pending notes. Expand a wrong link to compare the two record IDs. The key and report stay out of exports. Keep the returned file: checksums detect mismatched files, not a reviewer who has already seen the answers.

**Or score from the terminal.** Save one export as `private/reader.decisions.json` and run:

```sh
python3 trial.py score private/study.archive.json private/study.answers.json private/reader.decisions.json
```

Append any number of matching decisions or `savant.py --archive` recordings, including a BM25 `--control` run, to compare them. Scoring checks file identities first. It counts pending and set-aside notes separately, distinguishes missing sources from wrong choices, and checks model quotes independently. If the control covers every record, the two requests are identical. This trial needs no API key unless you choose to obtain new Savant suggestions.

### Optional Savant suggestions

For an offline example, choose **Try the Cleveland museum data → Start local review → Add recorded Savant matches**. This option appears only when the rebuilt full request matches the museum recording.

For a new collection, save the archive and use the CLI. The next command sends the selected **text** to SubQ and may incur charges. ID columns stay local. Check text for sensitive content, including any IDs within the prose itself. Send only material you have permission to share.

```sh
python3 savant.py --archive collection.archive.json collection.matches.json
```

Choose **Open file** on the same local archive and select `collection.matches.json`. Rehang checks the full request digest, size, model and label coverage before attaching the suggestions. Previously reviewed links stay in place. For a keyless preview, add `--prepare` and use a separate `.request.json` output path.

### JSON archives and paired recordings

Alternatively, make a JSON object with `records` (an array of catalog strings) and `labels` (an array of detached strings). Optionally include a `notes` object, e.g. `"notes": {"L01, L02": "Same artist, different media"}`. `L01` is the first note, record `1` is the first record. For packing notes, use the packet workflow below. Respect the 25 MiB inline request and 4M combined token limits.

```sh
python3 savant.py --archive archive.json matches.json
python3 review.py archive.json matches.json archive.review.json
```

For a paired review, also run `python3 savant.py --archive archive.json --control limited.json` and add `--control limited.json` to the packet command. The desk can filter the cases where the two runs disagree. Neither output is treated as ground truth.

1. In **Review desk → Open file**, choose `archive.review.json`. The packet contains your text. Keep it private. Only the museum sample persists in browser storage.
2. Inspect the quoted span, search by words or `#record`, add a comment, then link a record or set the note aside. A second note cannot claim an already linked record. Undo decisions as needed.
3. **Export decisions**. To resume, open the same packet followed by the exported file. To apply, use the actual exported filename in place of `archive.decisions.json`:

```sh
python3 review.py archive.json matches.json linked.json --decisions archive.decisions.json
```

The join verifies the request digest and rejects unknown or reused record IDs. It writes a **new** file with each record’s original prose, the reviewed link and comment, plus pending and set-aside notes separately. It never inserts prose at a guessed position. Protect recordings, exports and linked files as carefully as the archive itself.

## Sources and credits

The Cleveland Museum of Art, [Open Access data](https://github.com/ClevelandMuseumArt/openaccess/tree/db3ce96a4879404fcb3bc0ef36ecff1526bb9cb5) and [open images](https://www.clevelandart.org/open-access), CC0. The catalog is filtered and normalized; artwork files are WebP conversions of the museum’s `image_web` JPEGs, named by accession. Original record links appear in the evidence viewer. This is an independent project, not a museum endorsement. Rebuild `web/catalog.json.gz` from the pinned CSV (the script verifies its SHA-256):

```sh
curl -fL https://media.githubusercontent.com/media/ClevelandMuseumArt/openaccess/db3ce96a4879404fcb3bc0ef36ecff1526bb9cb5/data.csv -o data.csv
python3 collection.py data.csv
```

Karla and Literata by their respective project authors, via [Fontsource](https://fontsource.org/), SIL Open Font License 1.1. Licenses in `web/fonts/`.

## License

Released under the [MIT License](LICENSE). The MIT license covers the project's source code and documentation. Bundled third-party material retains its own license: Cleveland Museum of Art catalog records and artwork images are CC0, and the bundled Karla and Literata fonts are SIL Open Font License 1.1 (see `web/fonts/`).
