# Listen to the example book

Choose **Hear the reader** in Actions and run the workflow on a branch you trust.
It builds the public example and its EPUBs once. Both browsers open that copy on
the loopback address. The workflow takes no URL, credentials or book upload.

The VoiceOver test runs in WebKit on macOS. NVDA uses Chrome on Windows.
Each screen reader has the machine to itself and the browser window is visible.
Open the `speech-VoiceOver` or `speech-NVDA` artifact within seven days.
Each entry in `speech.json` pairs an action with the words the screen reader
spoke. A failed step still leaves the words up to that point.

We use each screen reader's heading command. In VoiceOver we open the book
with VO-Space. Once we hear the section title, we return the cursor to the
web area. Leaving it on the heading can silence the page number, bookmark
and search count. At the footnote we move past the Close button to read the
note, then check that closing it returns focus to its number.

For each of the 15 steps, the browser checks what changed and the screen
reader checks what it heard. The words must come from that step. A new page
number on screen tells us little about whether it was spoken.
