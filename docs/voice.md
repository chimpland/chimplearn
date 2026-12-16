# Chimplearn

<img src="../build/chimplearn/Chimplearn.png" alt="Chimplearn" width="112">

Chimplearn is a voice-first Mac build of LearnHarness. You can use it as a calculator, keep your reasoning beside the math, or start a teaching or practice session. The knowledge graph and keyboard editors are still available.

Look in **Sessions** under **All** or **Teaching** for **The runaway banana**. It’s built in, even on a new profile. Search for “banana” or open the worked example from Home. If you have recent lessons, choose **Open sample lesson** below them. Pip’s wrong guess, follow-up, notebook and eight Study room examples are filled in. Open an explanation or select a value to highlight the line that defined it. **Notes** toggles the handwritten arrows, which appear only in the sample.

Choose **Try the launch** or **Graph this launch** under Pip’s calculation. Drag the time slider or use the arrow keys. **Compare pushes** shows velocity and distance for both pushes at the same instant. The solid line follows the push you selected. **Back to calculation** takes you to the work behind the graph. The sample requires no model, microphone or camera and saves no answers, values or progress.

Say **“open study room”**, pause, then say **“activity six”** for the offline quest. **“What can I say?”** shows commands for the current screen. Say **“back to study room”** to [choose another activity by name or number](study-room.md#find-your-way-by-voice). Say **“back to lesson”** before sending work to your tutor.

Say **“show my learning map”** to [see topic progress and confidence](study-room.md#learning-map), or **“challenge my weakest topic”** to practice right away.

Say **“Teach the chimp about tides”** to [teach Pip a topic of your choice](study-room.md#teach-the-chimp). Give an explanation, pause, then say **“your turn”** for a local follow-up.

Say **“Watch my work”** to [read or dictate a page](study-room.md#put-your-paper-on-camera). The camera starts off. Say “select equations”, then **“quiz me on this page”** for local recall or “insert selected equations” to copy them into your notebook. Say “back to lesson” before submitting.

## Starting and resuming

Choose **Learn** or **Practice** beside the typing field. The sidebar’s **New lesson** and **New practice** shortcuts open the same draft in the mode you choose. Your text, equations and selected graph topics stay in this window while you look at another lesson. Sending starts a session. Reloading or closing the window clears the unsent draft.

Choose **Resume** for your latest saved lesson. The numbers on Home match spoken commands such as “open lesson two”. In **Sessions**, **All**, **Teaching** and **Practice** filter the list. Search by title, move through matches with the arrow keys and press Enter to open one. Press Shift+F10 on a saved session or folder to open its menu.

## First session

1. Open **Chimplearn** on an Apple Silicon Mac running macOS 26 or later. Chimplearn keeps the existing `~/Library/Application Support/LearnHarness Voice` profile, including imported lessons and model settings. The original LearnHarness installation uses its own profile.
2. For local work, choose **Start talking** and allow microphone access. **On this Mac** uses Apple speech recognition. macOS may need to download speech assets for the selected language. Wait for **Listening**. English is the default and the spoken commands and math grammar are in English.
3. In a narrow window, expand **Tutor setup**. For lessons or model edits, choose **Use Gemini 4 Neon** on an empty profile if your Antigravity CLI is already signed in. This enables Antigravity and selects Neon with low thinking for Strong, Cheap and Vision. The installation check verifies the CLI version only. Your provider controls access, quota and billing. **Other providers** opens normal model setup.
4. Say “Practice mode”, pause, and say “Help me practice constant acceleration.” Then say “Start session”. Check the draft and say “Confirm” as a separate utterance.
5. After a reply, the mic resumes in the active lesson if **Resume the mic after tutor replies** is checked. Turn that off to restart manually. You can cancel a pending restart. Hidden pages release capture.

Chimplearn opens with the microphone off. Choose **Start talking** or use the default Mac shortcut **⌘D**. The notebook replaces the home shortcuts, recent lessons and speech picker while you work. You can still say “resume physics” or “open study room.” Stop listening and close the notebook to return to the home controls. Your draft stays in the typing field.

## Lessons

Choose **Teach** to work toward an understanding goal or **Practice** to apply something you already know. For a shorter lesson, describe one decision you want to understand. **Study room** is optional. Its activities and rewards are separate from your lesson.

In tutor explanations, hover, focus or tap the first dotted occurrence of a supported bold term for a brief definition. Later mentions retain the tutor’s formatting. Questions and your own work stay free of glossary hints.

## Show your work

Answers and practice problems start with the calculator off. Type or dictate your attempt first. Choose **Calculate** in the text editor, select the calculator icon in the notebook, or say **“calculator on”** to show results for this answer. An explicit spoken request such as **“calculate acceleration”** also turns it on. Generated calculations can be submitted while enabled. Toggle it off to return to your own steps.

Choose **Σ** beside **Dictate** to enter math visually. Try these steps.

1. Enter `b=3`, press Enter, then type `f(x)=b*x`.
2. Predict what will happen if the sign changes. Enable the calculator. Drag the slider for `b` across zero and trace the graph with the pointer or arrow keys.
3. Add `f(2)` on a new line. Change `b` and check how the substitution changes.
4. Use **+ Reason** or Shift+Enter to explain the change in words. Enter starts another equation. **Return to typing** keeps the draft.

To read while answering, press **⌘/** on Mac or **Ctrl+/** elsewhere. Repeat to return to the editor. Stop live dictation first.

Choose **Typst handout** on a nonempty math notebook to save a local `.typ` source file. Compile it with `typst compile practice.typ` for a printable worksheet followed by your own solution on a separate page. It preserves source notation as text. Review the key before sharing. Long questions or many lines can span pages.

MathLive edits notation. The local evaluator handles a subset of scalar math and units. A calculation does not verify the reasoning or prove an identity. Graphs sample the last six defined functions from −10 to 10 at intervals of 0.1. They can miss features between samples. The motion view remains available for physical quantities. Traces, sliders and local status labels stay out of submitted work.

## Providers and models

Open **Settings → Providers** to connect an account, add an API key or change dictation. The links at the top jump to each group. In a small window, switch sections in the title bar. **Settings → Agent** shows the Strong, Cheap and Vision roles and what each one does.

Press **⌘K** to search models without leaving your draft. Check the heading before choosing. **New sessions** changes your Strong default. **This session** changes only the lesson you’re in. If multiple providers offer a model, use **All providers** to narrow the list. The check mark identifies the saved choice. **Esc** returns to your writing without making a change.

If the list fails to load, choose **Retry**. When there are no models, **Open Providers** takes you to connection settings. A search with no matches also offers **Refresh** to check for new models on supported providers. See [Keyboard shortcuts](keyboard.md#settings-and-model-menus) for menu controls and rebinding.

## Appearance

Chimplearn opens in **Chimpland** unless you already chose a theme. To switch to the light version, go to **Settings → Appearance → Chimpland Paper**. Both themes use Lexend Deca for controls, Computer Modern for lesson titles and Reenie Beanie for handwritten notes. The fonts are bundled with the app. To change just the reading text, pick a **Reading font** in Appearance.

When there’s room, the question and choices sit on the left with your work on the right. On a quiz, confidence stays just below the choices. If the choices are long, **Widen question** gives them more space. **Restore split** returns that space to your notebook. Resizing the window or opening a sidebar can stack the two panes. Your draft stays in place. Click the compact reading notes to expand them again.

For a long question, say **“scroll question down”** or **“go to the top of the question”**. Say **“scroll choices down”** to move through the options. On a short screen you can also scroll the whole card to reach its controls.

Use the book button in the lesson header or say **“reading view”** to bring the tutor’s text into a comfortable column. Say **“wide view”** to return to the width in Appearance. The switch lasts for this session view. If you’ve set a custom transcript width, it takes precedence when you open a lesson.

Wide windows show **In this lesson** when there are at least two tutor headings and enough space above the answer box. When the index won’t fit beside the text, use the numbered list in the header. The numbers follow the headings in reading order. Move between them by saying **“previous section”**, **“next section”** or **“go to section two”**. These commands also work without the visible list. Say “literal” before the words to write them into your answer instead.

In a live lesson, **F6** moves between groups of controls. **Shift+F6** goes backward. While visiting the controls, use **Tab** and **Shift+Tab** to step through them. For an equation or table that extends past the column, use **←** and **→** to read across it. Press **Esc** to return to where you were typing. Your custom shortcut assignments take priority.

## The notebook

Keep speaking through stutters. Chimplearn cleans up brief repeats, interrupted syllables and hesitations like “um” in finished speech. With the calculator on, “five times, times thirty-two” gives 160. Say **“literal”** first to keep the words exactly as recognized. Repeated numbers and signs stay in place because changing them can change the answer.

For a long equation, pause wherever you need to. An ellipsis means the line is still open. A pause can show an interim result after three seconds. You can still extend it later, even after stopping and restarting the mic. **“End equation”** finishes it immediately and **“new line”** starts a separate step. When enabled, the calculator handles simple expressions like “five times thirty-two” immediately.

Type an expression in your answer, or click a line number to select the original words in the editor. The pencil opens all your lines. The preview updates while you type. Try `sqrt((3cos(30°))^2 + (3sin(30°))^2)`. The original text stays editable and the formatted work goes to the tutor when you submit. **Clear** empties the draft and **Undo** restores it.

Say **“go to line eleven”** to look back without changing your answer. Say **“change line eleven to time is four seconds”** to replace it. **“Back to work”** returns to the bottom, including any calculated result. You can also click a saved value to see the line where you defined it. Click **Values** or say **“hide values”** to make more room. **“Show values”** brings the list back.

Scroll to an earlier equation while you keep typing or talking. The notebook and **Values** keep your place. Scroll to the end to follow new lines again.

When the typed preview has several equations, select the bookmark beside one to keep just that equation in view. **Show all** reveals the other equations again. This only changes the preview. Changing the bookmarked equation or closing the preview clears the bookmark.

Say “final velocity of A equals three cosine thirty degrees i hat plus three sine thirty degrees j hat” to write a vector. For a direction, “arc tangent of five divided by one point three three nine seven” keeps the ratio together and gives about 75 degrees. Check the signs of both components when choosing the quadrant.

For subscripts, use the names or read the symbols from left to right. **“A’s mass times A’s initial x velocity”** and **“M sub A times V sub A x initial”** both give $m_A v_{Ax,i}$. Say “V sub B y final” for $v_{By,f}$, “P sub A initial” for $p_{A,i}$ or “initial kinetic energy” for $K_i$. You can say “subscript” instead of “sub” and pause between letters.

If the Mac mishears a letter, try **“final x velocity of B.”** Say **“all over”** to divide a whole difference. For example, “final x velocity of B equals 0.4 times 5 minus 0.4 times 2, all over 0.6” gives $v_{Bx,f} = \frac{0.4 \cdot 5 - 0.4 \cdot 2}{0.6} = 2$. You can pause before “all over.”

Try these four phrases in order, with a pause anywhere you like.

1. “A’s mass times A’s initial x velocity”
2. “plus B’s mass times B’s initial x velocity”
3. “equals A’s mass times A’s final x velocity”
4. “plus B’s mass times B’s final x velocity.”

The notebook keeps $m_A v_{Ax,i} + m_B v_{Bx,i} = m_A v_{Ax,f} + m_B v_{Bx,f}$ on one numbered line. You can give the values before or after the equation. When a single unknown can be isolated, it appears in **Values**. Use “calculate B’s final x velocity” to recall it.

If the visible problem gives an angle of $37^\circ$, saying “sine of thirty-seven” in that problem carries over the degree sign. Say “radians” to override it. Outside that context, say “sine of thirty-seven degrees” to specify degrees.

For a long square root, say “square root of open bracket three squared plus four squared close bracket.” The whole sum goes under the root. If you pause after an operator, you can repeat it as you continue.

Read $v(t)$ as **“v of t.”** To define it, say **“V of t equals t squared minus four.”** You can also say “Velocity as a function of time is t squared minus four.” Then say **“Evaluate the velocity at three seconds”** or **“What is v of three?”** The notebook shows $v(3) = 3^2 - 4 = 5$ without changing any saved value of $t$.

You can also dictate a single substitution directly. “V of one equals one squared minus four” gives $v(1) = 1^2 - 4 = -3$ on the same line. To include units, say “At t equals one second, the velocity is one squared minus four meters per second.”

Say “resume physics” on the opening page to reopen your most recent matching lesson. You can also say “resume last lesson” or “open lesson two” using the numbered list. Say “show question” when a teaching check is waiting.

“All right, let’s resume our last lesson” also works. If an older version saved a resume command as a lesson, the automatic lookup skips it. You can still open that entry by number.

Pause between these phrases.

1. “Five times thirty-two.” The first line shows $5 \times 32 = 160$.
2. “Distance of one equals this.” The Values margin adds $d_1 = 160$.
3. “Distance one divided by four.” The line shows the substitution and the result of 40.
4. “Change distance one to eighty.” The result updates to 20. “Undo” restores it.
5. “Show distance one” jumps to the definition. “Back to work” returns to the latest line.
6. On a multiple-choice question, “C” selects the third displayed option. “Submit answer C” selects and sends it in one step. If A says 4 and D says 7, “submit answer four” is ambiguous. Say “submit answer A” for the value 4 or “submit option four” for D.
7. For a quiz, say **“Submit C with 85 percent confidence.”** If you already chose an option, say **“Submit with 85 percent confidence.”** Speech accepts whole percentages from 0 to 100. The slider and arrow keys still use the six preset stops. The line beside Submit shows the selected letters and rating. If you choose **I don’t know**, confidence is disabled until you choose an answer.

Chimplearn keeps evaluated variable definitions locally in the Mac profile. The home notebook and individual exercises have separate values. “Use saved values” restores those definitions as editable lines. “Forget saved values” removes the saved copy. The notebook stores up to 64 definitions per page on the 48 most recent pages. The local file contains the equations and a hash identifying each page. Speech recordings and your surrounding prose stay out of that file. Sending work includes the equations and reasoning on your active page.

## Try it with no model

Say “The car goes from five to twenty-five meters per second in four seconds.” The workspace shows the given values, the equation, the substitution and **5 m/s²**. Say “Change time to two seconds.” The result becomes **10 m/s²**. Use “undo” to return to the previous draft.

The same example works in separate steps. Pause briefly between each one so the recognizer can commit it.

> Initial velocity is five meters per second.
>
> Final velocity is twenty-five meters per second.
>
> Time is four seconds.
>
> Calculate acceleration.

When your written or spoken values define a motion graph, **Graph my motion** opens it in Study. Use **Esc** to return to the notebook. If the measurements conflict or units are missing, **Check motion units and values** opens the warning instead.

You can also give the equation first. Try “Acceleration equals final velocity minus initial velocity all over time.” Then provide the values. With the calculator on, a unique supported result appears automatically. For ambiguous givens such as mass and velocity, specify “Calculate momentum” or “Find kinetic energy”.

An **Inferred · preview only** line stays out of your answer until you ask for it. Say **“Include calculation”** or use the button on the line to calculate it again from the givens and add it to your work. **“Undo”** removes that step. A **Calculated** label identifies a local substitution. **Model edit · check this line** marks changes from the draft editor while you work. Read those lines before sending. You can undo an edit too.

Take time to think in the middle of a calculation. If you say “five times”, pause and then say “five times five”, the notebook keeps all three factors. Say **“new line”** for a fresh step. A local note can flag incompatible units or a large difference between two numeric sides of an equation. The equation stays as you gave it. A line without a note still needs your judgment.

In a velocity problem, say “delta T” for elapsed time. When you give a measurement with units and leave units off other motion values, the notebook labels any SI units it assumes. Say “change delta T to half a second” or give the value directly with units, such as “change time to 0.5 seconds”. Say “calculate final velocity” to keep the sign, “calculate final speed” for its magnitude and “compare speeds” once both velocities are on the page. Use “change in temperature” for a thermal calculation.

## Mixed questions

Chimplearn defaults to **Mixed** in Settings → Agent → Quizzing. An existing free-response preference stays in place. You can also select Multiple choice or Free response. Your current question stays open when you change the setting.

In Mixed, the tutor chooses the question format based on your reasoning. After a mistake or a partial answer, the tutor should explain the first missing step and ask one short question that lets you try it again in a different situation. A guess can also lead to a follow-up. Once you can apply the idea independently, harder free-response problems can bring related skills together.

Say **“show question”** to reveal the check. For a multipart problem, say **“part A”** and work aloud. Continue with **“part B”** and so on. **“Show part A”** returns to your work. **“Show question part A”** takes you to the prompt. The part buttons appear when Chimplearn finds at least two labeled sections in the question. Use **Start** to revisit the setup. Say **“submit answer”** once for the whole response. The points are practice feedback.

## Useful phrases

| Say | What happens |
| --- | --- |
| “Calculate twelve divided by four” or “What is fifteen percent of eighty?” | Calculate locally with normal order of operations. |
| “Mass is five hundred grams” then “Acceleration is two meters per second squared” | Convert the units and get a force of 1 N. |
| “New line” inside a sentence | Split spoken reasoning into separate lines. |
| “Change time to two seconds”, “replace ten with twelve”, “change line three to time is two seconds” | Edit a value, the latest matching text, or a spoken line. |
| “Delete the last line”, “clear my work”, “undo”, “redo” | Revise the draft. Clear is reversible while the draft is open. |
| “Format my work” or “Edit my work, express the last line as a fraction” | Send the draft lines and instruction to your configured Strong model. Wait for the result or say “cancel”. Then review and submit. An earlier attempt to submit during the edit is discarded. |
| “Show question”, “choose B”, “choose the second option”, “confidence ninety percent” | Reveal a teaching check, choose a displayed option or set your confidence on a quiz. |
| “Submit answer” | Immediately submit the selected choice or your current written answer or practice work. |
| “Submit answer C” or “submit answers A and D” | Choose and submit in one step. Multiple choices require a multi-select question. |
| “Submit answer Charlie” | A phonetic alternative to C. Alpha, Bravo, Delta, Echo and Foxtrot also work. |
| “Send message” or “start session” | Review the message or topic. Say “confirm” within 15 seconds or “cancel”. |
| “Next problem” | Advance from the between-problems prompt when the current draft is empty. |
| “Literal submit answer” | Put the command words into your work. |
| “Show commands” or “hide commands” | Toggle the short guide. |
| “Pause”, “resume”, “stop listening” | Pause ignores dictation while the mic keeps listening for resume or stop. Stop listening turns capture off. |

Interim text is a preview. Only final speech can run a command. If cloud speech cuts off mid-command, check your work and repeat the command. When starting a session or sending a message, wait for the confirmation prompt before saying “confirm”. The pencil edits source lines directly. The keyboard button accepts the same expressions and commands silently. The original typed composer and its regular send controls are still available.

If the Mac joins “I choose C” and “submit answer C”, they send a single answer. A choice alone only selects. If two letters conflict or the recognizer hears “submit answer it”, the notebook asks you to repeat the command and leaves the quiz open.

## Data and limits

- The Mac helper consumes audio in memory. Local speech and the deterministic calculator require no model. No audio file is written by the helper. Choosing **Deepgram · Cloud** explicitly switches to cloud transcription and requires a Deepgram key. The Mac app starts each launch on local speech.
- Model editing is a separate, tool-free request. It includes the current spoken lines and instruction. Your configured provider may process them remotely. The editor has no submission action and creates no tutor turn. Changes or cancellation invalidate late model results. Normal lesson submissions use LearnHarness's existing session, grading and plugin paths.
- Speech can mishear letters, names or units. For a chance to review, say the letter alone, then “submit answer” when ready. The calculator supports numeric expressions, simple equations with one isolatable unknown, unit conversions and common physics relationships. It shows errors for incompatible units, missing variables or invalid arithmetic. General symbolic algebra and unrestricted word problems are outside the local parser. Unrecognized prose remains editable.
- Line commands address spoken source lines. Generated substitution steps update from their givens. Adjust a given or the equation to change a derived result. The pencil shows the underlying lines.
- If recognition is unavailable, check **System Settings → Privacy & Security → Microphone**, the speech language in Chimplearn settings and local asset availability. No cloud fallback occurs automatically.

## Build and verify

Use Node 26, the macOS 26 SDK or later, and Xcode with the Swift compiler. From this checkout run `npm ci`, `npm run plugins:setup` and `npm run desktop:chimplearn`. The last command stages the source in a temporary directory, builds and smoke-tests the standalone server, compiles the speech and page readers, then writes a new `dist/voice.*/Chimplearn.app`. The `--isolated --study` smoke check uses a disposable profile and a synthetic quiz to check grading, privacy and rejection of image requests. It makes no model calls. The app uses an ad hoc local signature and has automatic updates disabled. Packaging does not install, notarize or publish anything.

Run `npm test` for the full suite and `node_modules/.bin/tsx --test tests/study*.test.ts* tests/voice*.test.ts*` for the study and voice tests. Run `node scripts/check-study-room-layout.mjs` to check all eight activities in a standalone renderer with simulated speech. The native checks use generated audio and images. Run `bash scripts/test-voice-transcriber.sh` and `bash scripts/test-study-page.sh`. Speech recognition skips when English assets are unavailable. Neither test needs a live microphone or camera.

Run `node scripts/check-lesson-layout.mjs` to exercise the home screen, lesson navigation, quiz choices and notebook scrolling with simulated speech in an offline browser. Set `LH_LAYOUT_OUTPUT` to a temporary directory to inspect the light and dark renders.
