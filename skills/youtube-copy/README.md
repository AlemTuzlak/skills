# youtube-copy

Your video is ready, but YouTube still needs titles, a description, tags, and chapters. This skill writes all of them from your transcript, in your own description format, so you can paste them.

## What it does

- **3 titles for an A/B test.** Each title tries a different angle. Title 1 holds the main keyword, because it pairs with a thumbnail that has no text.
- **Your description format.** The description follows your template, from the hook sentence to the hashtag line. You can see an example under [Output](#output).
- **Chapters from your transcript.** The first chapter starts at 00:00 and names the payoff, not "Intro". The chapters go inside the description.
- **Tags for the tags box.** You get a comma list that fits the YouTube limit of 500 characters.
- **Clean text.** Titles have 60 to 70 characters when possible, so most screens show them in full. There is no `<` or `>` (YouTube rejects them), no em dash, and no guessed link.

## Usage

Give the skill your transcript:

```text
/youtube-copy my-video/transcript.srt
```

You can also ask in plain words: "Write the YouTube titles, description, and tags for my-video/transcript.srt."

- A timestamped transcript (`.srt`) also gives you chapters.
- A topic, a PR, or your notes also work. Then you get no chapters, because chapters need timestamps.
- [produce-video](../produce-video) runs this skill for you, after it makes the final transcript.

## Output

You get 2 files in the output folder:

- `youtube.md`: all the text to paste, for you.
- `youtube.json`: the same text, for the other skills. [youtube-thumbnail](../youtube-thumbnail) makes a thumbnail for each title, and [youtube-publish](../youtube-publish) puts the text into the upload.

This is a shortened `youtube.md`:

```text
**Titles** (YouTube "Test & compare": title N pairs with thumbnail N)

1. What Is an Agent Harness? (And Why T3 Code Is Not One)
   Angle: main keyword question
2. Stop Calling T3 Code a Harness (Agent Harnesses Explained)
   Angle: contrarian claim
3. The 3 Levels of AI Agents: Loop, Harness, Orchestrator
   Angle: number list

**Description** (paste as is)

Learn what an agent harness really is, and why T3 Code is an agent orchestrator, not a harness.

This walkthrough explains AI agents from the ground up with simple Excalidraw drawings. ...

👍  If this helped, hit Like, subscribe for more React Router/TypeScript/TanStack tips, and drop a comment with your questions!

📌 Stay Connected:
Twitter: https://twitter.com/AlemTuzlak
GitHub: https://github.com/AlemTuzlak

⏱️ Timestamps:
00:00 - Is T3 Code an agent harness?
00:34 - The agent loop from scratch
...

🔖 Tags:
#AIAgents #AgentHarness #T3Code #AgentLoop #LLM ...

**Tags** (for the YouTube tags box, comma separated)

agent harness, what is an agent harness, ai agents, agent loop, t3 code, ...
```

To change the format or the links, edit [references/description-template.md](references/description-template.md). It also has the full example.

To post the video:

1. Paste title 1 and the description into YouTube Studio.
2. Paste the tag list into the tags box.
3. In "Test & compare", add the 3 titles, each with its thumbnail.
