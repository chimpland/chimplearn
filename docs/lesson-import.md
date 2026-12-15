# Import a lesson locally

Run `npm ci` in the checkout once. Save a lesson as JSON alongside its PDF, outside the checkout. The importer runs offline and previews by default. It uses the same assessment, Plan and quiz tools as a teaching session, then saves the whole lesson in one atomic write when you add `--apply`. No model or desktop automation is involved.

## Try a lesson

Use an absolute path for `LH_DATA_DIR`. To try a fresh profile, run these commands from the repo root with a path to your JSON file.

```sh
profile="$(mktemp -d)"
LH_DATA_DIR="$profile" npm run lesson:import -- /path/to/lesson.json
LH_DATA_DIR="$profile" npm run lesson:import -- /path/to/lesson.json --apply
```

For Chimplearn on macOS, set `profile="$HOME/Library/Application Support/LearnHarness Voice/data"` and repeat the preview. Check its profile, title, page count and first node before applying. Reopen the session picker to see the saved lesson. Keep the PDF at the same path. A file chip references it on disk.

Use a stable lowercase, hyphenated lesson ID. Running the same command again leaves the pending question or any later progress alone. A changed lesson with an existing ID is refused. Give a revised lesson a new ID if you want a separate session.

## Lesson file

The PDF path can be absolute or relative to this file. The selected profile's file access rules apply. Use evidence you already have for the assessment and mark untested skills explicitly. The plan follows the tutor's Mermaid subset. Edges run from prerequisite to dependent skill. The first quiz refers to one of those node IDs.

```json
{
  "id": "counting-pairs",
  "title": "Counting in pairs",
  "pdf": "pairs.pdf",
  "goal": "Explain what makes a collection even. Ask for my reasoning before giving feedback.",
  "assessment": {
    "summary": "Start with grouping objects.",
    "strands": [
      { "strand": "Counting", "assessment": "Counting to ten is familiar. Grouping in pairs is untested." }
    ]
  },
  "plan": "graph TD\ncount[Count objects] --> pairs[Make pairs] --> even[Recognize even counts]\npairs --> odd[Find a leftover]\neven --> mix[Mixed practice]\nodd --> mix",
  "intro": "Imagine six socks on a table. Match each sock with one partner.",
  "quiz": {
    "nodeId": "pairs",
    "type": "check",
    "question": "How many complete pairs can you make from six socks?",
    "details": "Describe your grouping before you choose.",
    "options": [
      { "value": "two", "label": "Two" },
      { "value": "three", "label": "Three" },
      { "value": "six", "label": "Six" }
    ],
    "correctAnswer": "three",
    "explanation": "Each pair uses two socks. Three groups of two use all six."
  }
}
```

Choose `check` or `predict`. Supply at least two distinct choices and one matching answer value. `details` is optional. The app controls when the choices and explanation appear. The imported question has no submission, score or confidence. Keep lesson files private since they include the answer key.

New sessions use the app's configured model unless you supply `--model provider:model-id`. A connected provider is needed when you want the tutor to continue. Inside a lesson, press **⌘K** to change its model.

## Attach a Plan to an existing introduction

For an idle teaching conversation that already contains the same PDF chip and title, supply both `--into CHAT_ID` and `--after LAST_MESSAGE_ID`. Use the identifiers from the saved conversation and preview first. Keep the conversation idle through the write. The command checks the last completed assistant message and rechecks the snapshot before saving. It refuses practice sessions, existing plans, concluded assessments and unresolved questions.

```sh
LH_DATA_DIR="$profile" npm run lesson:import -- /path/to/lesson.json --into CHAT_ID --after LAST_MESSAGE_ID --apply
```

The original prompt, messages, model and usage stay in place. The new assessment, Plan, introduction and first question follow them. Use the same target flags for retries. Each import handles one session independently.
