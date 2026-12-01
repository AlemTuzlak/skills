---
name: youtube-copy
description: Use when the user wants YouTube titles for an A/B test, a YouTube description, tags, or chapters for a video. The source can be a transcript, a topic, a PR, or notes. Used standalone and by /produce-video. Triggers on "youtube title", "youtube titles", "youtube description", "youtube chapters", "youtube tags", "youtube metadata", "youtube-copy".
---

# YouTube Copy

Write the YouTube text for one video: **3 titles** for an A/B test, the **description**, the **tags**, and the **chapters**. Ground everything in the source (the transcript or the topic). Never invent a claim that the source does not support. Chapters need a **timestamped** source (SRT or `words.json`). Without timestamps, ask for them or skip the chapters.

## Writing rules (non-negotiable)

- **No `<` or `>`** in the titles, the description, or the tags. YouTube rejects them. Rephrase the text without them.
- **No em dashes or en dashes** (U+2014, U+2013) anywhere: titles, description, chapters, tags, `youtube.md`, `youtube.json`. Use a hyphen `-` instead.

## Outputs

Write 2 files into the output folder:

- `youtube.md`: for people. The 3 titles with their angles, the description to paste, the tags for the tags box, and a chapters note.
- `youtube.json`: for the other skills. `youtube-thumbnail` makes thumbnail N for title N from it, and `youtube-publish` builds the upload package from it.

When `/produce-video` calls this skill, the output folder is `<OUT>`. When the user runs it alone, use the folder that the user names. If the user names no folder, use the folder of the source file. If the source is not a file, use the current folder.

### youtube.md

Write it exactly like this. Replace each `{...}`:

```text
# YouTube

**Titles** (YouTube "Test & compare": title N pairs with thumbnail N)

1. {title 1}
   Angle: {angle 1}
2. {title 2}
   Angle: {angle 2}
3. {title 3}
   Angle: {angle 3}

**Description** (paste as is)

{the description, the same text as in youtube.json}

**Tags** (for the YouTube tags box, comma separated)

{tag 1}, {tag 2}, {tag 3}

**Chapters**

The chapters are in the description above (YouTube reads them from there). They match the final video ({length as MM:SS}).
```

When the source has no timestamps, the chapters note is "No chapters. The source has no timestamps."

### youtube.json (version 1)

Other skills read this file, so its shape is fixed. Do not add, rename, or remove fields:

```json
{
  "version": 1,
  "titles": [
    {
      "text": "What Is an Agent Harness? (And Why T3 Code Is Not One)",
      "angle": "main keyword question"
    },
    {
      "text": "Stop Calling T3 Code a Harness (Agent Harnesses Explained)",
      "angle": "contrarian claim"
    },
    {
      "text": "The 3 Levels of AI Agents: Loop, Harness, Orchestrator",
      "angle": "number list"
    }
  ],
  "description": "The full description, exactly as it goes into YouTube",
  "tags": ["agent harness", "ai agents"],
  "chapters": [{ "start": "00:00", "title": "Is T3 Code an agent harness?" }]
}
```

- `version`: always `1`.
- `titles`: exactly 3, in pair order. `text` is the title. `angle` is a short label for the angle of the title.
- `description`: the full text with `\n` line breaks, exactly as it goes into YouTube. It is the same text as in `youtube.md`, with the timestamps and the hashtag line.
- `tags`: the tags for the tags box, without `#`, in the same order as in `youtube.md`.
- `chapters`: the same chapters as in the description. `start` is `MM:SS` (or `H:MM:SS`). `title` is the text after ` - `. When the source has no timestamps, use `[]`.

Write the file as UTF-8 and keep the emoji as they are.

## Titles (the most important element)

Write **exactly 3 titles**. All 3 are different, and each one has its own angle. Title 1 is the main title.

- **Pairs.** YouTube "Test & compare" shows title N with thumbnail N. Thumbnail 1 has no text, so **title 1 carries the main keyword words**. Thumbnails 2 and 3 have words. The `youtube-thumbnail` skill makes all 3 thumbnails later, from `youtube.json`.
- **Different angles**, for example a keyword question, a contrarian claim, a number list, a benefit, or a comparison. Three wordings of one idea are one angle.
- **60-70 characters** when possible, hard max 100. Most surfaces cut a title after about 70 characters.
- **Main keyword near the front**, so YouTube and viewers see the topic at once.
- Do all three: **spark curiosity or emotion** (surprise, urgency, FOMO, benefit), **include the keyword**, and **set honest expectations**. A title that oversells is clickbait and hurts watch time. Do not write one.
- Use a **number** when it is natural (numbers attract the eye) and **power words** ("actually", "finally", "stop", "the right way", "type-safe", "without").
- Use the real **lingo** of the audience, not generic phrases.
- Hashtags in a title: usually skip them. Add 1-2 only when they help discovery.
- Avoid: misleading bait, ALL CAPS spam, profanity, more than 70 characters.
- Formula starters (pick one that fits, do not force one): "How to X (without Y)", "The X that Y", "Stop doing X - do this instead", "X explained in N minutes", "I tried X so you don't have to", "N ways to X".

## Description

Read [references/description-template.md](references/description-template.md) before you write the description. It has the user's format, the rules for each section, and a full worked example. The sections, in this order:

1. One hook sentence with the main keyword.
2. A "This walkthrough shows ..." or "This walkthrough explains ..." paragraph.
3. A "You will see ... By the end, you will understand ..." paragraph.
4. "Subscribe for more technical breakdowns on AI development, and let me know in the comments if you want to see ..."
5. The fixed Like line (below).
6. "📌 Stay Connected:" with `Twitter: https://twitter.com/AlemTuzlak` and `GitHub: https://github.com/AlemTuzlak`, plus `The repo: {URL}` when the video has a repo.
7. "🔗 Mentioned in this video:" with real links, only when the video names links.
8. "⏱️ Timestamps:" the chapters, as `00:00 - ...`.
9. "🔖 Tags:" one line of hashtags.

The fixed Like line, exactly (2 spaces after the 👍):

```text
👍  If this helped, hit Like, subscribe for more React Router/TypeScript/TanStack tips, and drop a comment with your questions!
```

- **Front-load.** The first 100-160 characters show in search and above the "...more" fold. The hook sentence has the main keyword and answers "what is this, and why watch it?". It promises the outcome.
- **Copy the fixed text exactly**: the Like line, the 4 headers with their emoji, and the 2 links.
- **Real links only.** Use only URLs that the user gave or that you opened. Never guess a URL. When you cannot find the real URL of a link, leave the link out and tell the user.
- **Chapters live inside the description** (section 8). When the source has no timestamps, remove section 8.
- **Length.** The prose (sections 1-4) is about 150-300 words. The full description has at most 5000 characters. Write for people: use related keywords where they fit, and never stuff keywords.

## Tags

Tags go in 2 places:

- **The tags box**: the comma list in `youtube.md` and the `tags` array in `youtube.json`. No `#`. Tags with spaces are fine (`agent harness`).
- **The hashtag line**: the last line of the description, under "🔖 Tags:". A hashtag has no spaces (`#AgentHarness`). Put the main keyword hashtags first.

Rules for the tags box:

- **5-15 tags.** Put the **main keyword or phrase first**. Then mix **broad** tags (for example `react`, `webdev`) and **specific** tags (for example `react router loader data`, `unstable_useRouteLoaderData`).
- **At most 500 characters in total.** YouTube counts the characters of each tag, plus 2 for a tag with a space (for the quotes), plus 1 for each comma.
- Quality over quantity. Every tag and every hashtag describes the content. No unrelated tags, no spam tags, no competitor names.

## Chapters (need a timestamped source)

The chapters go in 2 places, with the same list:

- the "⏱️ Timestamps:" section of the description
- the `chapters` array of `youtube.json`

YouTube's hard rules:

- The **first chapter starts at `00:00`**.
- There are **at least 3 chapters**, in ascending order.
- Each chapter is **at least 10 seconds** long.

Write them like this:

- **The first chapter (`00:00`)** answers _"why did they click?"_. Name it after the payoff or the topic (for example "Type-safe loader data", "The final result"), NOT "Intro".
- **Chapter titles: 3-8 words**, one clear noun phrase (mobile cuts long ones). Replace empty labels ("Intro", "Demo", "Conclusion", "Q&A") with the real topic of the section.
- **Frequency:** about every **2-4 minutes** for tutorials and every **5-10 minutes** for long-form. Aim for **5-15 chapters** in total, never more than about 20.
- Take each `MM:SS` start from the timestamped source (the moment that the section begins). Use the transcript of the final video, so the times match. Use `MM:SS` (or `H:MM:SS` past an hour). The separator is ` - ` with a hyphen.

## Process

1. Read the source. With an SRT or `words.json`, use the timestamps for the chapters. With plain text or a topic, write the titles, the description, and the tags. Say that chapters need a timestamped source.
2. Find the **main keyword** (what someone searches for) and the **payoff** (why they click).
3. List the links that the video names (the repo, posts, tools), each with its real URL.
4. Draft more title options than you need. Pick the strongest 3 with different angles, against the title rules. Title 1 carries the main keyword words.
5. Read [references/description-template.md](references/description-template.md). Write the description in that format, with the chapters inside it.
6. Write the tags for the tags box and the hashtag line.
7. Write `youtube.json`. Then write `youtube.md` with the same text.
8. Run the self-check. Fix each failure, then run it again.

## Self-check

Run this command in the output folder. It counts the characters the way the limits count them, and it finds the characters that YouTube rejects:

```bash
node -e "const fs=require('fs');const md=fs.readFileSync('youtube.md','utf8').replace(/\r\n/g,'\n');const raw=fs.readFileSync('youtube.json','utf8');const c=JSON.parse(raw);const n=s=>[...s].length;const titles=c.titles.map(t=>t.text);console.log({version:c.version,uniqueTitles:new Set(titles).size,titles:titles.map(n),description:n(c.description),tags:c.tags.reduce((a,t,i)=>a+n(t)+(t.includes(' ')?2:0)+(i?1:0),0),sameInMd:[...titles,c.description,c.tags.join(', ')].every(s=>md.includes(s)),chaptersInDescription:c.chapters.every(ch=>c.description.includes(ch.start+' - '+ch.title)),angleBrackets:[...titles,c.description,...c.tags].some(s=>/[<>]/.test(s)),dashes:[8211,8212].some(k=>(md+raw).includes(String.fromCharCode(k)))})"
```

A good result has:

- `version: 1` and `uniqueTitles: 3`.
- 3 numbers in `titles`, each 100 or less (60-70 when possible).
- `description` 5000 or less, and `tags` 500 or less.
- `sameInMd: true` and `chaptersInDescription: true`.
- `angleBrackets: false` and `dashes: false`.

Then read both files and check:

- Title 1 has the main keyword words. The 3 angles are different.
- The description has the sections in the template order. The fixed text matches the template exactly. Every URL is real.
- The first sentence of the description has the main keyword. The last line is the hashtag line.
- There are 5-15 tags, with the main keyword first, and all of them are relevant.
- The chapters start at `00:00` and go up in time. There are at least 3, each at least 10 seconds long, with descriptive titles.

## References

- [vidIQ - YouTube titles (11 formulas)](https://vidiq.com/blog/post/youtube-video-title/)
- [vidIQ - YouTube descriptions](https://vidiq.com/blog/post/youtube-video-descriptions/)
- [YouTube Help - Video chapters](https://support.google.com/youtube/answer/9884579)
