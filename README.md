# PTE Core practice

A personal Next.js practice site with listening, reading, speaking and writing exercises. Visitors must sign in or create an account before they can access practice, questions, media or progress.

## Run locally

Use Node.js 22 or newer and npm. Install packages with `npm ci`, [configure Neon Auth and progress storage](#connect-neon), then run `npm run dev`. The usual development address is http://localhost:3000.

To use the same address as the local preview, run `npm run build` followed by `npm run start -- -p 3118 -H 127.0.0.1`. Open http://127.0.0.1:3118. Only one server can listen on that port at a time. Browser storage is specific to the origin, including the port.

## Speaking practice

In **Speaking**, choose **Practice** for any of the four tasks below. Once the browser grants microphone access, the first question starts automatically. **Next** does the same for each unchecked question. Microphone access requires localhost or HTTPS.

- **Read aloud** starts the prep countdown. A short tone signals when to speak.
- **Repeat sentence** plays the sentence once with the microphone muted. Recording and the 40-second answer clock start as soon as playback ends.
- **Answer a short question** plays the question once with the microphone muted. When it ends, recording starts and you have 10 seconds to answer with a word or short phrase.
- **Respond to a situation** plays the scenario once, then gives you 20 seconds to prepare. The microphone stays muted until prep ends or you select **Skip prep**. You have 40 seconds to respond.

To practise without recording, select **Cancel** during prep or playback, then **Timer only**. This keeps the microphone off for subsequent questions until you choose **Record response**. Returning with **Resume test**, **Back**, the question list or a reload leaves the microphone off.

| Speaking task | Prep | Answer |
| --- | --- | --- |
| Read aloud | 30 or 40 seconds | Same as prep |
| Repeat sentence | None | 40 seconds |
| Describe image | 25 seconds | 40 seconds |
| Respond to a situation | 20 seconds | 40 seconds |
| Answer a short question | None | 10 seconds |

These timings follow [Pearson’s PTE Core speaking format](https://www.pearsonpte.com/pte-core/test-format/speaking-writing/). Pearson varies Read Aloud by passage length. For practice, passages up to 50 words use 30 seconds for each phase and longer passages use 40 seconds. This cutoff is an estimate based on the [sample tasks on pages 4–5](https://englisheducators.ca/wp-content/uploads/2025/08/PTE-Core-Offline-Practice-Test-Speaking-Writing.pdf#page=4).

Only the answer is recorded. A yellow dot pulses during **Listen** in Repeat Sentence and during **Prep time** in tasks with preparation. Answer a Short Question goes straight from playback to recording. A red dot pulses while recording. Both dots stay still if your device uses reduced motion.

In the four automatic tasks, **Stop recording** and the answer time limit both start the AI check. A successful check saves the score in **History → Speaking scores**. Use **Cancel** during prep or playback, or **Discard recording** while speaking, to stop without uploading. If the check fails, retry the same recording or record again. For **Describe image**, choose **Record response** to start and **Check with AI** when ready. An unchecked recording disappears when you leave the question. **Show sample** works without an upload. The server accepts up to 4 MB per recording.

The transcript shows correct words in green and underlines mistakes in red. Read Aloud and Repeat Sentence also list missing words. For new checks, the browser measures quiet gaps between spoken phrases and the AI places them in the transcript. **Extra pause** starts at 0.8 seconds and **Long pause** at 2 seconds. These are practice reminders. Silence before and after the answer is ignored. Background noise or unsupported audio formats can prevent a pause from appearing.

Each AI check sends the recording and exercise context to OpenAI using `gpt-6.3-astra` with `store: false` and can incur an API charge. On success, the app saves the original audio in a private bucket and locks the answer. The transcript, feedback and recording ID stay with the draft and completed attempt. In **History**, open an attempt to load the recording or delete the audio while keeping the transcript and feedback.

**History → Speaking scores** ranks questions by their average AI rating across all checked recordings, including the current draft. Each recording contributes the mean of its 0–5 ratings for content, pronunciation and fluency. Short answers skip fluency. These practice estimates stay separate from graded accuracy. Use **Practise** to retry a question or **Practise lowest 3** to work on the three lowest averages when at least three questions are below 5.

Set `OPENAI_API_KEY` or `OPEN_AI_API_KEY` and the five storage settings in `.env.local` using `.env.example`. Use a private [Neon Object Storage](https://neon.com/object-storage) bucket or another S3-compatible service with a path-style endpoint. Use the endpoint without the bucket name, its signing region and a server-only credential with storage read and write access. Restart the server. The app stores audio under `speaking/v1/`, scoped to the verified owner and question. There is no database migration for audio.

Recordings are available across devices when signed in to the same account. Importing older guest progress copies feedback only. The app allows up to eight checks per minute per account and 30 per server process.

## Email practice

Open **Writing → Write an email**. Each of the 14 PDF questions starts a separate nine-minute countdown when first opened. Switching questions, reloading and leaving a draft do not pause it. At zero, the answer locks and you can still check what you wrote. Retaking a test starts fresh timers.

**Check with AI** checks the current answer and locks it on success. The server calculates Form from the text. If Form is zero, the app explains the issue without calling OpenAI. Otherwise, it sends the prompt, the three requested points and your email to OpenAI using GPT-5.4 mini with `store: false`. Navigating or finishing a test never triggers a paid check. Checked results stay with your drafts and completed attempts.

The [PTE Core test format](https://www.pearsonpte.com/pte-core/test-format/speaking-writing/) recommends 80–120 words. The [Pearson score guide, pp. 7 and 32–34](https://www.pearsonpte.com/content/dam/ELL/pte/pearsonpte/pdfs/PTE-Core-Score-Guide-2026.pdf#page=32) awards full Form credit for 50–120 words. Content earns up to 3 points. Email conventions, Form, Organization, Vocabulary, Grammar and Spelling earn up to 2 each. A zero in Form or Content makes the total zero. The practice estimate out of 15 stays separate from graded accuracy and does not predict an official exam score.

## Summary practice

Each **Writing → Summarize written text** question allows [10 minutes](https://www.pearsonpte.com/pte-core/test-format/speaking-writing/). Each **Listening → Summarize spoken text** question allows [8 minutes including playback](https://www.pearsonpte.com/pte-core/test-format/listening/). The timer starts when you open the question and keeps running when you switch questions or close the page. When time runs out, you can still check your locked answer. Retaking starts fresh timers.

| Task | Full Form credit | Partial length credit | Practice points |
| --- | --- | --- | --- |
| Written summary | 25–50 words | 5–24 or 51–60 words | 8 |
| Spoken summary | 20–30 words | 5–19 or 31–40 words | 10 |

The length bands follow the detailed [Pearson score tables on pages 31 and 36–37](https://www.pearsonpte.com/content/dam/ELL/pte/pearsonpte/pdfs/PTE-Core-Score-Guide-2026.pdf#page=31). Both tasks award up to 2 points each for Content, Form, Grammar and Vocabulary. Spoken summaries also award up to 2 points for Spelling. Zero in Content or Form ends scoring and gives zero overall.

**Check with AI** compares your answer with the reading passage or the transcript used to play the audio. If the local Form check gives zero, you see the reason without an API request to OpenAI. Otherwise, the server sends the source text and your answer to GPT-5.4 mini with `store: false` only when you choose to check. A successful check locks your answer. The draft and History keep the practice estimate, feedback and a suggested improvement. These scores do not affect right-or-wrong accuracy.

## OpenAI setup for emails and summaries

Set `OPENAI_API_KEY` or `OPEN_AI_API_KEY` in `.env.local` and restart the server. Keep the key server-side. Writing checks require a signed-in account, including on localhost. The app limits requests to 20 per minute per server process.

## Connect Neon

1. Open `.env.local` at the project root. If it is missing, copy `.env.example` there. Set `DATABASE_URL` to your Neon Postgres connection string, including its TLS settings. Keep this file private. The optional `DATABASE_URL_UNPOOLED` overrides the automatically derived direct connection used for migrations.
2. From the project root, run `npm run db:migrate`. The Drizzle migrations create the attempts, bookmarks and account draft tables, stored score columns and a view for incorrect answers.
3. Enable managed Neon Auth on the same database branch and use its Auth URL as `NEON_AUTH_BASE_URL`. Set `NEON_AUTH_COOKIE_SECRET` to a private, random application secret of at least 32 characters. Keep both in `.env.local`. The [Neon Auth Next.js guide](https://neon.com/docs/auth/quick-start/nextjs-api-only) covers server configuration. The app uses email and password sign-in and email codes for password resets.
4. Restart the Next.js server. Choose **Sign in** or **Create account**. If this browser has guest work from an older version, choose **Import progress** to copy the history and bookmarks. The unfinished test is also copied if there is no current account draft. Import leaves the original copy on the device. Choose **Keep separate** on a shared device.

Signed-in users share their attempts, saved questions and one active draft across browsers using their verified Neon Auth account. The server derives ownership from the session and uses the account header to detect stale tabs. If authentication is unavailable, practice stays locked. If progress storage is unavailable, signed-in users keep their changes in the browser until sync resumes.

### How to check a save

Finish a test and wait for **Saved to Neon** on the results page. Every retake receives its own ID. If a save fails, the app keeps the local attempt and retries on reconnection, focus, reload or a subsequent save. While the page is visible and online, pending syncs retry every 30 seconds.

The server grades each submitted response using the question bank. `practice_attempts.items` retains the response, verdict and graded answer key. PostgreSQL stores `correct_count`, `incorrect_count` and `score_percent` from those verdicts. Self-review items have a null verdict, and a test with only self-review items has a null score. `practice_wrong_answers` lists each wrong or skipped graded question with its submitted and expected answers. Subsequent correct retries leave prior mistakes intact.

## Practice

- **Start full test** includes all 530 listening and reading questions. **Practice by skill** opens Listening, Reading, Speaking or Writing.
- The question list tracks correct, incorrect, self-review and remaining counts. Select a number to jump to it. On phones, tap **Questions** to expand the list. Single choices and completed dropdowns or sequences update immediately. For typed or multi-select answers, check the answer or move on to score it. Use **Save & exit** and wait for confirmation before changing devices. Starting a different test saves completed responses from the previous draft as a partial attempt.
- In **Reading → Fill in the blanks**, drag a word from the bank to any blank. Drag a placed word to another blank to move or swap it, or back to the bank to remove it. You can also select a word and a blank by tapping or using **Enter** or **Space**. Select a filled blank to clear it. Self-review excerpts with missing or partial word banks use typed answers.
- In **Reorder paragraphs**, drag a row by its six-dot handle. Moving a row saves the whole order. You can also tap sentences in sequence and tap again to remove one. For keyboard control, focus a handle, press **Space**, move with **↑** or **↓**, then press **Space** to drop or **Escape** to cancel. **Reset order** clears the answer before checking.
- Open a skill and choose **Practice** next to a question type to start all its questions. Both `#reading/pdf` and `#reading/extra` open the PDF collection. Writing still supports `#writing/pdf` and `#writing/extra`.
- After answering questions, open the same question type to continue at the next unanswered question or choose **Start new set** to begin at question 1 with blank answers. Starting over saves completed answers in History and discards unfinished blanks. **Resume test** on the home page opens your saved test directly.
- **Check answer** locks the response and reveals corrections. **Finish test** saves a separate attempt. In **History**, open an attempt to retake it or retry mistakes from that attempt. The History page also offers a combined retry for current mistakes across all types.
- Scores use one point per fully correct graded question. Multi-select and highlight exercises require the exact set. Dictation and typed blanks ignore capitalization and punctuation. Skipped graded questions count as incorrect. Self-review questions are excluded. Scores are for practice and do not predict an official PTE score.

### Study progress

Each skill and question type counts distinct completed IDs, including work in progress. Skips and unfinished blanks remain outstanding, even after submission. A retake updates the latest complete answer without increasing coverage. The reading and writing dropdown bank has 104 questions, so completing 50 leaves 54.

Each graded question type shows how many of your latest complete answers are right or wrong. **Retry mistakes** starts a fresh test of only the wrong answers in that row. Correcting an answer clears it from the list while keeping earlier attempts in History. Skips and incomplete responses do not change a previous result. Self-review questions count toward progress only. A question can earn partial practice points and still be marked wrong.

**History → Where to focus** uses the [Pearson PTE Core Score Guide, pages 35–38](https://www.pearsonpte.com/content/dam/ELL/pte/pearsonpte/pdfs/PTE-Core-Score-Guide-2026.pdf) for practice points. Each correct blank or correctly ordered adjacent pair earns credit. Multiple selections and highlights lose a point for a wrong choice, with a zero floor. Dictation estimates word credit from correctly spelled words in sequence. Single-answer tasks earn one point for a match. The app recommends the lowest percentage among types with at least five distinct graded responses, excluding perfect results. This five-question minimum is a practice rule. Skipped and self-review tasks are excluded from these estimates. Speaking and writing retain completion tracking and self-review.

## Materials

The bundled banks contain 231 listening, 299 reading, 372 speaking and 51 writing exercises. Listening includes 221 graded exercises after duplicate removal and 10 spoken summaries. Reading uses only the numbered PDF questions, including 104 dropdowns, 101 fill-in-the-blanks exercises, 53 paragraph reorders, 20 multiple-answer questions and 21 single-answer questions. Twelve have suggested answers for self-review. Speaking, emails and both summary tasks offer AI feedback.

Writing includes the 14 emails from `Emails-vraj.pdf` and all 37 Summarize Written Text passages from [Australian Academy’s Important Questions](https://ptecore.australianacademy.in/student/important-questions). The app keeps the Academy’s numbering, including repeated passages, and provides its own sample summaries and tips. The previous 18 Read Aloud adaptations remain available in saved drafts, bookmarks and history. They do not count toward current practice progress.

The 231 Listening clips and 227 Speaking prompts use ElevenLabs Flash v2.5 with Elara and Lawrence. Speaking includes 151 Repeat Sentence, 48 Answer a Short Question and 28 Respond to a Situation prompts. Read Aloud also has sample recordings for 114 of 129 questions. Students can play them under **Sample response** after choosing **Show sample**, receiving speaking feedback or opening answer review. The other passages keep their written samples. The readings never play during timed practice.

Practice and review play the files in `public/audio` without contacting ElevenLabs or spending credits. The review shows source references, including adapted audio where a full script was missing. The JSON banks under `src/data` and assets under `public` are sufficient to run the site. Source PDFs and intermediate files are not served by Next.js.

The optional question bank scripts use the original local `.work` source files. The two Python reading importers accept a folder of numbered solved PDFs. On Windows, `./scripts/audio.ps1` uses Microsoft Zira to generate missing MP3s locally. Using `-Overwrite` replaces the ElevenLabs recordings in the selected banks.

### Regenerate Listening or Speaking audio

Run `node scripts/elevenlabs.mjs --bank aloud` to count available Read Aloud recordings and estimate the remaining credits offline. The script uses the exact passage and checks that it matches the written sample. Use `--bank speaking` for Speaking prompts or `--bank listening` for Listening (the default). Those banks use the question’s `audio` field, including the intentional cutoffs in Select missing word. Identical texts within a bank share a recording. Each question keeps its own MP3 filename.

1. Set `ELEVENLABS_API_KEY` in `.env.local` or `.env` with Text to Speech and User Read permissions.
2. Run `node scripts/elevenlabs.mjs --bank aloud --generate 250 --limit 1` to generate one pending clip with a budget of 250 credits. Adjust the budget and omit `--limit 1` for a batch. The script checks the subscription balance. It prioritizes repeated Read Aloud passages, then shorter texts.
3. Listen to the new files under `.work/elevenlabs`. Run `node scripts/elevenlabs.mjs --bank aloud --install` to copy matching clips to `public/audio`, back up originals under `.work/elevenlabs/originals` and update `src/data/aloud-audio.json`. Include the updated index with the MP3s when building the app.

Read Aloud can reuse installed files on a fresh checkout when the text and voice settings still match the index. Keep the local `.work/elevenlabs` cache for uninstalled clips and for the Listening and Speaking prompt banks to avoid paying for them again.

## Verification

- `npm run typecheck` checks TypeScript.
- `npm test` validates the banks, grading and media, runs the Drizzle migration in local PGlite and exercises the API with a simulated Neon HTTP transport.
- Run `npm run build` before `npm run test:browser`. Playwright uses installed Chrome and starts isolated local servers for the app and a simulated Neon Auth service on ports 3198 and 3199. Tests stub persistence and require no real account.
- `npm run build` creates the production build.
