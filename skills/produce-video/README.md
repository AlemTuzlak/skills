# produce-video

A raw recording needs hours of manual work before it is a published YouTube video. You cut the mistakes, write the text, make thumbnails, and set every field in YouTube Studio by hand.

This skill does that work. Give it one recording:

```text
/produce-video recordings/my-talk.mp4
```

You answer 2 questions and review 2 things. Then you say "publish", and the video goes to YouTube without a manual upload.

## What it does

- **Cuts your mistakes.** It removes silences, restarts, repeats, and coughs. Each cut sits in a real pause, so it does not clip a word.
- **Shows each cut.** You watch the cut video with a numbered marker at each cut. Each marker shows the removed words, and you can bring any cut back.
- **Lets you decide the rest.** Slow parts and unsure spots stay suggestions. Nothing speeds up until you apply it.
- **Makes the YouTube package.** [youtube-copy](../youtube-copy) writes 3 titles, the description, tags, and chapters. [youtube-thumbnail](../youtube-thumbnail) makes a thumbnail for each title. YouTube tests the 3 pairs against each other.
- **Publishes for you.** When you say "publish", Grok Bot uploads the video and sets everything in YouTube Studio. Grok Bot is an AI agent from xAI with its own browser.

## Usage

Run the command with the path to your recording:

```text
/produce-video recordings/my-talk.mp4
```

You can also ask in plain words: "Edit and publish my recording recordings/my-talk.mp4." The skill first makes sure that auto-editor, ffmpeg, Docker, and Node 22 are installed. It tells you what is missing.

Then the skill stops 3 times:

1. **Start questions.** Do you want your face on a thumbnail? Do you want a blog post? To skip both questions, say "use sane defaults". Then both answers are no.
2. **Cut review.** The cut video opens in your browser. Reply in the chat:
   - `restore 2`: bring back cut 2.
   - `apply 3`: apply suggestion 3 (a speed-up or a cut).
   - `cut 04:10-04:18`: cut more. Use the times of the cut video.
   - `done`: the cut is final.
3. **Package review.** A page opens with everything that goes to YouTube, also the ad suitability answers. Ask for changes in the chat. When it looks right, say "publish".

Before your first "publish", connect Grok Bot one time. The steps are in [youtube-publish](../youtube-publish).

### Options

- **Overlays.** Code cards, highlights, and zooms are off. If you want them, ask at the start: "Produce my video with overlays." Then you also approve an overlay plan and say "render".
- **Publish time.** The video goes public right away. To publish it later, give a date and time in the package review.

## Output

You get one folder next to your recording, `my-talk-produced/`:

- `final.mp4`: the finished video.
- `thumbnail-1.png` to `thumbnail-3.png` and `youtube.md`: the thumbnails, the titles, and the text for YouTube.
- `transcript.srt`: the captions, with names and terms fixed.
- `socials.md`: posts for X, Bluesky, LinkedIn, and Reddit. If you asked for a blog post, you also get `blog.md`.
- `review.html`: the package review page.

At the end, the skill offers to delete its work files in `.work/` and opens the folder for you. After "publish", Grok Bot uploads the video as private, sets everything, and then publishes it. It sends you the video link in its chat.
