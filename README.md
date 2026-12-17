<p align="center"><img src="build/chimplearn/Chimplearn.png" width="112" alt="Chimplearn icon"></p>

# Chimplearn

A voice-first physics notebook and tutor for Apple Silicon Macs. Chimplearn is an independent fork of [LearnHarness](https://github.com/amosblomqvist/learnharness). It keeps the upstream teaching, practice and knowledge graph and adds local speech, a calculating notebook and an illustrated Study room.

[Build for Mac](#build-chimplearn-for-mac) · [Voice and keyboard guide](docs/voice.md) · [Import a lesson](docs/lesson-import.md) · [Study room](docs/study-room.md) · [LearnHarness documentation](docs/README.md)

Open **The runaway banana** in **Sessions** to explore a completed physics lesson. It’s already there on every profile. Follow Pip’s reasoning, unfold the tutor’s explanation and select a value to find its equation. The example works offline and stays out of your history and progress.

![The runaway banana lesson with a completed question, an incorrect prediction and handwritten pointers](docs/assets/chimplearn-sample.png)

## Think out loud

- **Work at your own pace.** Start the microphone explicitly, pause mid-equation or type. In an answer, say “calculator on” when you want help. Try “five times thirty-two”, “distance of one equals this”, then “distance one divided by four”. The notebook calculates 160, saves it as a variable and uses it to get 40.
- **Check the work.** Edit a line, ask for a correction, undo a change or graph the motion. Local calculations, inferred previews and model edits carry different labels.
- **Answer by voice.** “C” selects an option. “Submit C with 85 percent confidence” submits it. You can also work through multipart free-response problems and explain your reasoning.
- **Revisit an idea.** Review past questions, teach Pip, compare motion graphs, run an experiment, or try the weather balloon quest. Desk Coach can read a page locally when you enable the camera.

![Pip’s sample notebook in night mode, with the acceleration calculation beside the values it uses](docs/assets/chimplearn-notebook.png)

## Build Chimplearn for Mac

Use Apple Silicon, macOS 26 or later, Xcode with the macOS 26 SDK or newer, Node.js and npm. This checkout has been tested with Node 22 for packaging and Node 26 for the test suite.

```sh
git clone https://github.com/chimpland/chimplearn.git
cd chimplearn
npm ci
npm run plugins:setup
npm run desktop:chimplearn
```

The build prints the path to a locally signed `Chimplearn.app` under `dist/voice.*/`. It leaves installed apps alone. This Mac build uses its own profile, has automatic updates disabled and is not notarized. [LearnHarness releases](https://github.com/amosblomqvist/learnharness/releases) are the original upstream application.

On-device speech may need an Apple language download. Local notebook calculations and the sample require no model or API key. Connect your own provider for tutor sessions, model edits and generated quests. See the [setup guide](docs/voice.md#first-session) for speech, provider choices and privacy.

## How it works

1. **Measure.** Before teaching, the agent finds where your understanding ends on each part the lesson depends on. Your answers, confidence, and thinking show it where to start.
2. **Plan.** Once a lesson has a plan, click **Plan** or the diagram in the lesson to open the full graph. Zoom in to read a branch, drag to pan and use **Fit plan to screen** to see the whole path again. Linked topics take you back to their teaching passages.
3. **Teach.** Predict what will happen, then explore a worked example. When a picture helps, the tutor can draw a diagram or give you a simulation. Try moving the time slider on a turning cart. You can see it pass the same position twice with opposite velocities.
4. **Practice.** Separate sessions pose varied problems that require the right knowledge to come to mind without being named first. Problems and hints adapt to your reasoning.

**Try it from memory.** You can explore an example until you open **Check your understanding**. The tutor sets its diagrams and simulations aside while you answer a fresh question. They return after you answer or dismiss it. The same applies to predictions and initial questions. In practice, they stay hidden until the problem ends. You can still use the lesson text, equations, Plan, original source material and your own work.

**Think out loud.** The thinking fields let you explain your reasoning, uncertainties, and reactions in your own words. This is how the agent gets a detailed picture rather than just a record of right and wrong answers. You can type or use dictation.

**Bring your files.** In the desktop app, attach PDFs, photos, or any other file with the paperclip, or drag them in. The file stays where it is: the message carries its path, and the agent reads it from there.

The agent can also research questions in the background, create visual explanations, show your own images in the lesson and mark them up with arrows and labels (including figures it crops straight out of your PDFs, such as lecture slides), and build interactive demonstrations.

## Knowledge that carries forward

What you are taught accumulates as propositions and reasoning chains: individual claims and the premises that lead to them. The graph shows this structure, with links back to the source sessions. You can also import notes.

Future teaching sessions can read the graph instead of starting from scratch. Practice sessions can draw their material from it. It stores the ideas and their connections, not ratings of your ability.

![LearnHarness knowledge graph](docs/assets/knowledge-graph.png)

## Tutor setup

Choose your models, then start a session with what you want to understand. You can use provider API keys, supported subscription connections in the desktop app, an installed [Claude Code CLI](docs/claude-code.md), or a [custom OpenAI-compatible endpoint](docs/custom-providers.md), including a local model server. Optional Deepgram cloud dictation and web search use separate service keys. Web research can use a Tavily, Brave, Exa, Firecrawl, or Ollama key in Settings → Providers → Search. Ollama search uses its hosted service, not a local model server.

See [Getting started](docs/getting-started.md) for model setup, dictation, files, and notes imports, and [context, caching, and costs](docs/compaction-accounting.md) for advanced cache preferences.

## Your keys, your data

- **Your keys and models.** No LearnHarness subscription or markup. Billing depends on your provider, CLI configuration, subscription, or local setup. The live cost meter estimates known API costs, not subscription, CLI, or custom-endpoint charges.
- **Local storage.** Your chats, graph, settings, and API keys live on your machine. Learning records are plain files you can inspect.
- **External services.** Models run through your configured providers. Model requests send the context needed for the task; web research and cloud dictation also contact external services. Local storage does not mean offline processing.
- **Inspectable behavior.** System prompts are visible and editable. The app is open source under the AGPL-3.0 license.

## Development and support

```bash
npm ci
npm run plugins:setup
npm run dev        # http://localhost:3000
npm test           # fixtures and fake providers
```

See the [documentation index](docs/README.md) for all guides, [development](docs/development.md) for setup and checks, [architecture](docs/architecture.md) for the runtime, [keyboard shortcuts](docs/keyboard.md), [themes](docs/themes.md) for the theme file format, and [desktop builds and releases](docs/desktop-release.md).

For trusted local plugins, start with the [authoring guide and capability map](docs/plugin-authoring.md), or open **Settings → Community plugins → Download authoring skill** for the guide, examples and SDK in one ZIP. To publish a release ZIP for automatic Community catalog discovery, see [Get your plugin discovered](docs/plugin-authoring.md#get-your-plugin-discovered). Use [`examples/plugins/`](examples/plugins/) for small runnable templates, [`plugins/`](plugins/) for feature source projects, and the [host architecture](docs/plugin-architecture.md) for internals.

Keep credentials, learner files and private questions out of public reports. See the [upstream security policy](SECURITY.md) for issues shared with LearnHarness.

## License and credits

Chimplearn is distributed under [AGPL-3.0-only](LICENSE). It builds on [LearnHarness](https://github.com/amosblomqvist/learnharness) by Amos Blomqvist and contributors, including the [Antigravity ACP contribution](https://github.com/amosblomqvist/learnharness/pull/1045). Chimpland’s modifications through December 15, 2026 include the Mac speech and page readers, notebook, Study room, teaching changes, visual design and sample lesson. The original copyright and license notices remain in the source.
