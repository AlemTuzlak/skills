# youtube-publish

It takes a long time to upload each video in YouTube Studio and set every field by hand. This skill puts the full YouTube package on one review page. When you say "publish", Grok Bot uploads the video and sets everything for you.

Grok Bot is an AI agent from xAI. It has its own computer with a browser.

## What it does

- **One page to check.** The review page shows everything that goes to YouTube, from the 3 title and thumbnail pairs to the publish time.
- **Ad answers from your transcript.** The agent reads the whole transcript and drafts the ad suitability answers. You check them on the page.
- **Nothing goes to YouTube before "publish".** After each change, a new review page opens, and you say "publish" again.
- **Grok Bot does the clicks.** It uploads the video as private, sets every field, and then publishes or schedules the video. It also starts an A/B test of the 3 pairs. If a step fails before the publish, the video stays private.
- **Your secret stays on your computer.** The webhook URL and its secret are in a file in your home folder, never in a repo. The skill never shows them.

## Usage

### One-time setup

Do these steps once, before your first "publish". Grok Bot works in your own signed-in YouTube Studio. The terms of YouTube allow automated access only with its permission, so you take that risk.

1. **Sign in to YouTube Studio.** In Grok Bot, open its browser. Sign in to YouTube Studio with the account of your channel.
2. **Connect OneDrive.** Connect your OneDrive account to Grok Bot. Use the same account as the OneDrive app on your computer.
3. **Make the routine.** In Grok Bot, make a routine with a webhook trigger. Paste all of [references/grok-routine.md](references/grok-routine.md) as its instructions. Then copy the webhook URL and the secret header that Grok Bot gives you.
4. **Save the webhook on your computer.** Make the file `webhook.json` in the folder `.config/youtube-publish` of your home folder. On Windows, that is `C:\Users\<you>\.config\youtube-publish\webhook.json`. Put the URL and the header in it:

   ```json
   {
     "url": "<the webhook URL>",
     "headers": { "<the header name>": "<the secret>" }
   }
   ```

   The URL starts with `https://`. Keep this file out of every repo, because anyone with the URL and the secret can start your routine.

5. **Test the setup.** When your first review page is open, ask the agent for a dry run. Or run it yourself in the folder of this skill:

   ```bash
   node scripts/handoff.mjs "C:/Videos/my-talk-produced" --dry-run
   ```

   A dry run copies nothing and sends nothing. In its output, `folder` must be in your OneDrive folder, and `host` must be the host of your webhook URL. If `host` is `null`, the file from step 4 is not in the right place.

The skill copies the package into your OneDrive folder, and the OneDrive app uploads it. On Windows, the skill finds that folder by itself. If the dry run finds no OneDrive folder, add `"oneDriveDir": "C:/Users/<you>/OneDrive"` to `webhook.json`. Use the top folder of your OneDrive, not a folder inside it.

### Publish a video

Give the skill your finished video, as an `.mp4` file:

```text
/youtube-publish my-talk/final.mp4
```

You can also ask in plain words: "Publish my-talk/final.mp4 on YouTube."

1. The skill makes what is missing, next to your video:
   - the captions, with [transcribe-video](../transcribe-video)
   - the titles, the description and the tags, with [youtube-copy](../youtube-copy)
   - the 3 thumbnails, with [youtube-thumbnail](../youtube-thumbnail). It asks if you want your face on one.
2. The review page opens in your browser.
3. Ask for changes in the chat. After each change, a new review page opens. For example:
   - "Swap thumbnails 2 and 3."
   - "Publish it on Thursday at 17:00."
   - "There is a swear word at 04:12."
4. When the page looks right, say "publish".

[produce-video](../produce-video) runs these steps for you after it edits your recording.

## Output

Next to your video, you get:

- `publish.json`: the package, with everything that goes to YouTube.
- `review.html`: the review page.

After "publish":

1. The skill copies the package to `YouTube Publish/<id>/` in your OneDrive. The `<id>` is the date and a short form of title 1, for example `2026-12-01-what-is-an-agent-harness`. Keep your computer on until OneDrive finishes the upload.
2. Grok Bot uploads the video, sets everything, publishes it, and deletes the OneDrive folder.
3. Grok Bot replies in its chat with the video link, the Studio link, and each setting with "ok" or "failed".

If a step fails before the video goes public, the video stays private, and the OneDrive folder stays. If Grok Bot did not get the message, the agent tells you. Say "resend" to send it again without a new copy.

When each setting in the report says "ok", your video is on YouTube, and you uploaded nothing by hand.
