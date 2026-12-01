# Description template

The user's YouTube description format. Write every description in this format, with the sections in this order. Replace each `{...}` placeholder. Remove a section only when a rule below says so.

## Template

```text
{Hook: one sentence with the main keyword.}

This walkthrough {shows or explains} {what the video covers}. {1 or 2 more sentences: the parts of the video, in order.}

You will see {what the viewer sees}. {1 or 2 more sentences.} By the end, you will understand {the payoff}.

Subscribe for more technical breakdowns on AI development, and let me know in the comments if you want to see {a follow-up topic that the video sets up}.

👍  If this helped, hit Like, subscribe for more React Router/TypeScript/TanStack tips, and drop a comment with your questions!

📌 Stay Connected:
Twitter: https://twitter.com/AlemTuzlak
GitHub: https://github.com/AlemTuzlak
The repo: {repo URL}

🔗 Mentioned in this video:
{Name}: {URL}
{Name}: {URL}

⏱️ Timestamps:
00:00 - {first chapter: the payoff, not "Intro"}
{MM:SS} - {chapter title}
{MM:SS} - {chapter title}

🔖 Tags:
{#MainKeyword #Keyword #Keyword}
```

## The sections

1. **Hook.** One sentence with the main keyword. It shows in search and above the "...more" fold, so it says what the video is and why to watch it.
2. **Walkthrough paragraph.** It starts with "This walkthrough shows" or "This walkthrough explains". It says what the video covers, in the order of the video. Use 2 or 3 sentences.
3. **"You will see" paragraph.** It starts with "You will see". Its last sentence starts with "By the end, you will understand". Use 2 to 4 sentences.
4. **Subscribe line.** Copy the start exactly. End it with a follow-up topic that the video sets up.
5. **Like line.** Copy it exactly. It has 2 spaces after the 👍.
6. **Stay Connected.** Copy the header and the 2 links exactly. Keep the "The repo: {repo URL}" line only when the video has a repo. Else remove that line.
7. **Mentioned in this video.** Only when the video names links (posts, tools, docs, sites). Write one "Name: URL" line for each link. Use only URLs that the user gave or that you opened. Never guess a URL. When the video names no links, remove the section and its header.
8. **Timestamps.** The chapters, one per line, as "MM:SS - Chapter title" with a hyphen. The first one is "00:00". The chapter rules are in `SKILL.md`. Without a timestamped source, remove the section and its header.
9. **Tags.** One line of hashtags, as the last line of the description. Put the main keyword hashtags first. A hashtag has no spaces: write `#AgentHarness`, not `#Agent Harness`.

Layout rules:

- Put one blank line between sections. Put no blank lines inside a section.
- Each header keeps its emoji and the colon at the end.
- No `<` or `>` anywhere. YouTube rejects them.
- No em dashes or en dashes. Use a hyphen.
- The full description has at most 5000 characters.

## Worked example

This is the description of a real video. The video has no repo of its own, so it has no "The repo:" line.

```text
Learn what an agent harness really is, and why T3 Code is an agent orchestrator, not a harness.

This walkthrough explains AI agents from the ground up with simple Excalidraw drawings. We start with the agent loop between a consumer and a model provider, then add the pieces that turn that loop into a harness: tool calls, the transcript, compaction, skills, memory, and the system prompt.

You will see why tools like T3 Code sit one level above a harness. They spin up harnesses, feed their conversations back to you, and add features on top, like moving a harness to another machine or compacting it when you choose. By the end, you will understand the three levels of complexity (the agent loop, the harness, and the agent orchestrator) and why Pi, TanStack AI, and the AI SDK all have an agent loop at their core.

Subscribe for more technical breakdowns on AI development, and let me know in the comments if you want to see me build an agent loop or a harness from scratch.

👍  If this helped, hit Like, subscribe for more React Router/TypeScript/TanStack tips, and drop a comment with your questions!

📌 Stay Connected:
Twitter: https://twitter.com/AlemTuzlak
GitHub: https://github.com/AlemTuzlak

🔗 Mentioned in this video:
Theo's post: https://x.com/theo/status/2127339634900578580
Joel Hooks' post: https://x.com/joelhooks/status/2127415936714162350
T3 Code: https://github.com/pingdotgg/t3code
Herdr: https://herdr.dev
Pi: https://pi.dev
TanStack AI: https://tanstack.com/ai
AI SDK: https://ai-sdk.dev

⏱️ Timestamps:
00:00 - Is T3 Code an agent harness?
00:34 - The agent loop from scratch
02:22 - Tool calls and the transcript
03:51 - What a harness actually is
06:12 - Context windows and compaction
07:58 - Skills, memory and the system prompt
09:16 - Why T3 Code is not a harness
11:13 - Three levels: loop, harness, orchestrator
11:42 - Agent loops at the core
12:11 - How T3 Code drives its harnesses

🔖 Tags:
#AIAgents #AgentHarness #T3Code #AgentLoop #LLM #AIEngineering #CodingAgents #TanStackAI #AISDK #opensource #softwareengineering #webdevelopment
```
