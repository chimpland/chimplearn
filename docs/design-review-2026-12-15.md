# Chimplearn design review, December 15

## Before the overnight passes

The design follows an illustrated field notebook. Handwriting in the margins helps explain the sample. The paper and night themes share the same controls. Motion in the experiment starts only when the reader asks for it.

### Home and Sessions

The first-launch dialog and its desktop marker are retired. **The runaway banana** appears once under **All** and **Teaching** on both fresh and returning profiles. Saved sessions stay first. The built-in entry is searchable, participates in arrow-key navigation and opens from the narrow drawer or the Home shortcut. Clearing a search keeps keyboard focus in the search field.

The lesson has a dedicated nested route under the normal app shell. It uses the session header, reading control, answer cards, confidence and feedback displays, and the notebook’s variable links. The sample has no editable chat, provider request, progress record or history entry. Reading a worked answer is possible without connecting a tutor. The illustrated session row gives it a recognizable thumbnail without inventing a timestamp.

[Sample in Sessions](assets/chimplearn-sample.png) · [Cart experiment in the night theme](assets/chimplearn-launch.png)

### Reading and interaction

The section index follows the reading position. **Notes** hides or restores the handwritten pointers. **Try the launch** opens an experiment within the notebook section. The slider and playback update the cart, velocity plot, distance and velocity using the motion trace from the worked example. Switching the push at two seconds from 1 N to 2 N changes the distance from 4 m to 8 m for the same 0.5 kg cart.

### What the checks caught

- Jumping to a chapter scrolled the window as well as the lesson. The transcript now contains its positioned descendants and scrolls independently. The shell check verifies the header stays in place.
- At large text sizes a closed sidebar expanded the document by four pixels. The sidebar now contains its own positioned elements. Its hidden toggle is inert so the focus hint disappears on resize.
- The older lesson test expected every long expression to scroll. The current renderer wraps sums and code, with a local scroller for a single indivisible math expression. The test exercises all three cases.

### Verification so far

- 182 focused tests passed, including sample, sidebar, notebook, voice, theme, plugin and dialog cases. TypeScript, lint and whitespace checks passed.
- The offline shell and lesson checks passed. Captures were inspected in both themes, with existing, empty and unavailable lists, narrow windows down to 320 px, large text and reduced motion. Tests exercised the native answer disclosures, value links, force controls, playback and time slider. The fixture recorded no device requests or writes.
- The isolated production server built and passed its runtime checks, including opening the sample and checking its absence from the saved chat list. Tests used temporary data and synthetic content.

## Pass 1 · Home, Sessions and starting a lesson

- Home pairs Pip and the mountain illustration with deliberate microphone start and a typing field. First use offers the worked example. Returning learners get a **Resume** bookmark and up to two more saved lessons. Their numbers match the spoken shortcuts. The sample stays outside that ranking.
- **Learn** and **Practice** share one opening draft in the current window. The sidebar shortcuts open that draft in the chosen mode. Session filters only change the list. Long titles wrap, open folders have a margin guide, and search, empty folders and load failures offer a way forward. Shift+F10 opens the menu on a saved lesson or folder.
- Fixed a jump on the first keystroke, lost equation source text after a detour, a graph status failure that could interrupt typing, and narrow layouts that hid setup or drawer actions. Drafts keep the original input and graph selections until a successful send, reload or window close. They never create history just by opening a page.

### Evidence and checks

Both offline layout scripts passed with temporary synthetic profiles. The sample appeared once on fresh and returning profiles. Direct entry, search, filters, arrow keys, the narrow drawer and returning to the sidebar worked. The regular answer cards, notebook links, section navigation and cart controls worked without a popup, history or progress writes, external calls or device access.

Inspected before and after captures in paper and night, including reduced motion and 320 px at 200% text. Representative files from 72 shell and 37 lesson captures include `shell-home.png`, `shell-first-run-narrow.png`, `shell-folders.png`, `shell-setup-open-320-32.png`, `shell-drawer-zoom-sample.png`, `shell-equation-return.png`, `sample-Notebook-chimpland.png`, `sample-launch-chimpland-375.png`, `typed-reason.png` and `notebook-dark.png`. This pass kept captures outside the checkout.

All 420 focused tests passed on Node 26. TypeScript, lint and whitespace checks passed.

### Next review

Check how much of a long question and its choices remain visible above the writing area on short screens. Revisit the space above the compact practice notebook. The graph check covered picking topics, retry and returning to the draft. Review the graph canvas itself during Study, then Settings and recovery. The full suite and Mac build remain for the final pass.

## Pass 2 · Reading and working through a lesson

- The lesson outline pairs Pip and the mountain sketch with the tutor’s headings. On narrow pages, the section list moves into the header. The reading column, worked feedback, side conversation and ruled notebook share the paper and night styles. Long choices can borrow space from the notebook. Multipart questions mark the current part when clicked, scrolled or reached by voice.
- Reproduced the reasoning jump in an 18-line draft. The first keystroke moved the preview from 180 to 572 px before the scroll event arrived. Typing now holds the chosen equation. Values also stayed put in a column and a horizontal strip. A temporary bookmark isolates one equation until **Show all**, a change to the formula or closing the preview. It never changes the submitted work.
- **F6** visits lesson controls, including wide equations and tables. Arrows pan those without changing quiz confidence. **Esc** restores the caret, including when a stacked question scrolled the writer offscreen. A compact index leaves at least two readable lines at 640 × 360 with 200% text.
- Written and spoken values open the same local motion graph. In the built-in sample, **Graph this launch** links the calculation to Pip’s cart. **Compare pushes** uses the same clock for both traces. At two seconds the 1 N and 2 N pushes gave 4 m and 8 m. Returning preserved the selected value.

### Evidence and handoff

Inspected regular and sample lessons side by side, including `reader-chimpland-paper.png`, `lesson-with-check.png`, `multiple-choice.png`, `frq-stacked.png`, `equation-kept.png`, `keyboard-return.png`, `side-narrow.png`, `teaching-after-miss-375.png`, `motion-from-notebook.png`, `sample-linked-work.png` and `sample-compare-320-32.png`. Captures stayed outside the checkout.

Both offline layout checks passed with throwaway profiles, 55 lesson and 81 shell captures, both themes, reduced motion, split and stacked layouts, and up to 200% text. The checks exercised single and multiple choice, multipart answers, edits, docked and floating side drafts, graph return, a custom model shortcut and the sample without a save or progress write. All 788 focused tests passed on Node 26. Type checking, lint and whitespace checks passed.

Short windows still scroll the whole card when the writer and question cannot fit together. Very narrow notebooks use a mic icon with the same accessible name. Speech, devices and tutor replies were simulated. The knowledge graph canvas, Study, Settings and the packaged Mac app remain for later passes.

## Pass 3 · Study room, lesson plan and knowledge graph

- Study keeps the eight spoken numbers and groups the activities by purpose. The illustrated bookmark opens due review, a plot of usable notebook values or the offline balloon quest, in that order. Returning restores the bookmark or activity that launched the page. A fresh profile shows no earned progress. Map filters, Pip’s speech, recall, quests and Desk Coach reflow at large text sizes.
- Drag across the motion plot, use the time slider or say a time. Velocity shows signed area. Comparisons use the same instant and flag the end of a shorter run. The optional example cannot insert work. In the lab, jump between predictions, controls and the apparatus. The study guide covers these controls.
- The lesson plan pairs the diagram with a topic index, actual prerequisites and available teaching links. Selected topics stay centered on resize. The graph has a searchable keyboard index, directed connections, source links, fit and zoom. A single node no longer fills the screen. Small graphs label points where space permits. The index retains full names. On compact screens, **Back** returns to the same draft.

### Evidence and handoff

All four offline Study checks and both lesson and shell checks passed with synthetic data. The latest runs produced 140 Study, 55 lesson and 116 shell captures outside the checkout. Inspected every activity, both themes, reduced motion, empty and failed loads, and narrow layouts through 200% text. Examples include `empty-index.png`, `activity-3-zoom-320-32.png`, `topics-night-1440.png`, `desk-quiz-320.png`, `forces-prediction-light-320.png`, `motion-from-notebook.png`, `motion-reversal.png`, `plan-selected-320.png`, `knowledge-1380.png` and `knowledge-card-320.png`.

Checked the return to a teaching step and a source session by keyboard. At two seconds, doubling acceleration changed velocity from 15 to 25 m/s. A separate reversing run reached 12.5 m at rest and ended at zero net displacement. Opening the example left the notebook and XP unchanged. The offline quest retained its original retry and early practice rules.

All 752 focused tests passed on Node 26.15. Type checking, lint, script syntax and whitespace checks passed. Node warned that its experimental local storage had no backing file. The browser checks used isolated storage. Very short windows still require scrolling within topic details. Devices, speech and model responses were simulated. No live profile, tutoring rules or grading logic changed. Settings and the Mac build remain for later passes.

## Pass 4 · Settings, model choices and recovery

- Settings and setup use the notebook landscape, links to each group and a compact section picker. Fixed clipped setup actions, Tab getting stuck at the header and focus disappearing on resize. Keyboard settings and **?** search the active shortcuts. Rebinding a filtered result keeps focus in the list or returns it to search.
- **⌘K** distinguishes **New sessions** from **This session** and identifies providers that share a model name. Choosing a model or pressing Esc restores the draft selection. Failed reads offer a retry and block changes that could overwrite unknown preferences. A rejected save keeps the previous choice.
- Made the cancel and keep-editing actions reachable in short confirmation dialogs. Updated the keyboard and voice guides and replaced the three sample images with synthetic captures of the worked lesson, launch and [notebook](assets/chimplearn-notebook.png) inside Sessions.

### Evidence and handoff

Inspected paper and night captures including `preferences-models.png`, `preferences-vision.png`, `preferences-setup-large.png`, `preferences-bindings.png`, `preferences-cancel-source.png`, `preferences-keep-editing.png`, `settings-retry.png`, `reasoning-at-equation.png`, `empty-index.png` and `topics-night-320.png`. Checked fresh and populated fixtures, reduced motion, long labels, 320 × 568 and 640 × 360 windows and up to 200% text. Short windows use internal scrolling to keep focused controls visible.

All six offline layout checks passed with 155 shell, 55 lesson and 140 Study captures. Verified keyboard return, shortcut reset, provider filtering, failed reads and writes, manual mic start, draft recovery, stable equation position and a single sample without saved progress. Model choices went only to in-memory fixtures. No live profiles, device access or provider calls.

All 984 focused tests passed on Node 26.15. TypeScript, lint, script syntax and whitespace checks passed. The simulated DOM emitted math rendering and position warnings, and Node warned about local storage without a backing file. The browser checks used isolated storage and measured actual layout. The full suite and Mac package remain for pass 5.

## Pass 5 · Final review and Mac build

Reviewed the earlier changes, new files and synthetic images. Fixed a jump from 2 s to 4 s when clearing a motion comparison. The graph now keeps the chosen time within range and returns keyboard focus to the slider. Added keyboard and spoken-command checks for the 2 s reading of 20 m. Restored the CLI billing explanation and kept the shared opening draft around both the sidebar and page while limiting file drops to the page.

### Evidence and checks

- The packaged server ran from an isolated copy with a fresh night profile and a paper profile with two synthetic sessions and one graded review card. **The runaway banana** appeared once in Sessions without a popup. Checked search, filters, keyboard opening, a 375 px drawer, direct reload, two worked answers, five notebooks, focus return and draft restoration. Switching between the saved lesson and the sample left the saved files and Study results unchanged. The sample made no progress, device or model requests.
- Inspected the packaged Home, lesson, narrow view, returning session and cart comparison. After 2 s the cart had traveled 4 m with a 1 N push and 8 m with a 2 N push. All six layout scripts passed with 155 shell, 55 lesson and 140 Study captures. Reviewed both themes, reduced motion, 200% text, all eight activities, equation position, setup and recovery. Short windows still scroll within panels.
- Node 26.15 ran 6,948 passing tests with two Windows-only skips and no failures. A Markdown highlighting assertion failed once on the first run and passed unchanged in isolation and on the full rerun. Type checking, lint, script syntax, whitespace, synthetic page recognition and generated speech checks passed.
- Built the Apple silicon app with Node 22.23.4 for macOS 26 or later. The ad hoc signature passed `codesign --verify --deep --strict`. Inspected the app archive and packaged files for local records, credentials and private paths. Found none. Verified offline PDF rendering with the packaged executable. The build is unnotarized. The installed app, live profiles, real devices and online tutors were outside this review.
