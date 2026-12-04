# Vision Board

A picture board and a few words at the top of **Planning → Goals** (it moved there from Habits → Progress → Goals, then Strategy), so the plan below it starts from why you are doing it. A small
preview is on Home. Your attached five-year vision board is the first picture.

```
Vision Board                                           [ Hide ]
 ┌──────────────┐  My five-year vision
 │  the board   │  "In five years…"          Target: Dec 3, 2031 · 5 years left
 │ (tap = full  │
 │   screen)    │
 └──────────────┘
 [▢][▢][▢]  Caption ______   [Replace] [Show on Home] [←][→] [Remove]
 [ Add picture ]  3 of 10 pictures
```

## What you can do

* **See it large; tap for full screen.** The viewer has Zoom (scroll when zoomed), next/previous, Close and Escape, and returns focus where you were.
* **Add, replace, caption, reorder and remove pictures**, up to 10. Add from your photos or camera. Removing asks first and has **Undo** for a few seconds.
  **Show on Home** chooses the Home preview.
* **Write your five-year vision and its target date.** They start empty: nothing is written for you. The card shows how long is left ("5 years, 2 months
  left").
* **Your long-term goals are the section right below it.** The card no longer lists them: **1–5-year SMART goals** (the next section of Strategy) shows them
  with their real progress, so there is one list and not two. If you wrote a vision in the older settings, the card offers **Use it as my vision**.
* **Hide or expand** the card (remembered on this phone).
* **Home** shows the preview picture, the vision (three lines), the countdown, and **Open Vision Board**.

## Where it is stored

| Key | Holds | Cloud backup |
|---|---|---|
| `jarvisVisionBoard` | vision, target date, which picture Home shows | yes, newest copy wins |
| `jarvisVisionImages` | the pictures (id, name, caption, size, order); a removed picture stays as a marker for 30 days so the removal reaches your other device | yes, merged by picture |
| `jarvisVisionImageData` | each picture's data, kept apart so a caption change never uploads the pictures again; a removed picture's data is emptied | yes, per picture, newest wins |
| `jarvisVisionUi` | whether the card is folded | this phone only |

The first picture is a file that ships with the app (`vision/gratiel-vision-board.jpg`, 265 KB, plus a small copy for thumbnails), so it uses no storage. You
can replace or remove it like any other; once it has been added it is never added back. It is added with the oldest possible time stamp, so a board you
have already changed on another device always wins when two devices meet.

## Limits, said plainly

* Pictures are **shrunk on this phone** before they are saved (longest side 1600 px, about 350 KB at most, tried at lower quality if needed) and kept in the
  app's storage with the rest of your data. Ten pictures is the most, because a phone's storage is shared. If there is no room the picture is not added and
  the screen says so; a file that can't be read as a picture is refused with a message.
* **"Saved permanently and available across devices"** is done through your account's cloud backup, like your goals and tasks. It was tested against the
  merge rules and in a browser; it was **not** tried with two real devices or with your Firebase project. A picture that hasn't reached a device yet shows
  "This picture is still syncing to this device."
* Photos from an iPhone are normally handed to the page as JPEG; HEIC is not specially handled and was not tested on a real iPhone.
* The vision statement is limited to 800 characters.

## Files

`js/vision-logic.js` (rules; tests in `functions/test/vision-logic.test.js`) · `js/vision-ui.js` (the card, viewer and Home preview) ·
`vision/` (the shipped pictures).
