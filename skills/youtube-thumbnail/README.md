# youtube-thumbnail

Which thumbnail gets more clicks? One thumbnail gives you no data. A YouTube A/B test ("Test & compare") can tell you, but it needs 3 thumbnails that clearly differ. This skill makes them for your video, one for each of your 3 titles.

## What it does

- **3 different designs.** Each thumbnail has its own layout and its own colors, so the test compares real choices.
- **A thumbnail for each title.** Thumbnail 1 has no words, because title 1 holds the main keyword. Thumbnails 2 and 3 have 3 to 5 big words that add to their titles. The words never repeat the title.
- **Your face, or no face.** You choose. With your face, thumbnail 3 shows you in a circle, cut from a frame of your video. Without it, all 3 thumbnails use logos and pictures.
- **Real logos and pictures.** The logo comes from the repo or the website of the product. The pictures are frames from your video, or real posts that your video shows.
- **Ready to upload.** Each file is a 1280x720 PNG under 2 MB. The words are readable at phone size.

## Usage

Give the skill your video:

```text
/youtube-thumbnail my-video/final.mp4
```

You can also ask in plain words: "Make 3 thumbnails for my-video/final.mp4."

- The skill asks: "Face on the thumbnails, yes or no?" To skip the question, put "face: yes" or "face: no" in your message.
- The skill reads your 3 titles from `youtube.json` next to your video. [youtube-copy](../youtube-copy) writes that file. If you have no `youtube.json`, give the 3 titles in your message.
- To get the right logo, name the repo or the website of the product, for example "The logo is in github.com/acme/widget."
- [produce-video](../produce-video) runs this skill for you, after youtube-copy.

## Output

You get 3 files next to your video (or in the folder that you name):

- `thumbnail-1.png`: the logo and a picture, with no words. It pairs with title 1.
- `thumbnail-2.png`: a big picture, the logo, and 3 to 5 big words. It pairs with title 2.
- `thumbnail-3.png`: your face (or a picture) and 3 to 5 big words. It pairs with title 3.

This is how the 3 pairs look for a video about agent harnesses:

| Pair | Title                                                      | Thumbnail                                       |
| ---- | ---------------------------------------------------------- | ----------------------------------------------- |
| 1    | What Is an Agent Harness? (And Why T3 Code Is Not One)     | The T3 Code logo and the harness drawing        |
| 2    | Stop Calling T3 Code a Harness (Agent Harnesses Explained) | The drawing and "IT'S AN ORCHESTRATOR"          |
| 3    | The 3 Levels of AI Agents: Loop, Harness, Orchestrator     | The face from the video and "WHERE IS T3 CODE?" |

To change a thumbnail, tell the agent what to change, for example "Make thumbnail 2 say IT'S A ROUTER." The agent renders that thumbnail again.

To start the test:

1. Upload the video in YouTube Studio.
2. Open "Test & compare" and choose "Title and thumbnail".
3. Add the 3 pairs: title 1 with `thumbnail-1.png`, title 2 with `thumbnail-2.png`, and title 3 with `thumbnail-3.png`.

[youtube-publish](../youtube-publish) can upload the video and start the test for you.
