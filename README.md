# MemeForge Party v2

A real-time multiplayer meme party game for 2–8 players.

## What is included

- Create a private room and share its five-character code.
- Friends join from their own devices.
- The host starts a round.
- Everyone chooses a meme template and writes their own top/bottom captions.
- Entries are anonymous during voting.
- Players can upvote or downvote each other’s memes, but cannot vote on their own.
- Results show the creator, score, upvotes and downvotes.
- The host can start another round.

## IMPORTANT: correct GitHub folder structure

The repository root must look exactly like this:

```text
memeforge/
├── package.json
├── server.js
├── README.md
├── .gitignore
├── VERSION.txt
└── public/
    ├── index.html
    ├── styles.css
    └── app.js
```

Do **not** upload the outer `MemeForge-Party-v2` folder itself. Upload the files *inside* it, so `server.js` and `package.json` are at the repository root and `index.html` is inside `public`.

The new `server.js` starts with this unmistakable marker:

```text
MEMEFORGE_PARTY_V2_SERVER
```

`VERSION.txt` must say `MEMEFORGE PARTY V2 — MULTIPLAYER BUILD`.

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
npm start
```

Then open `http://localhost:3000`.

## Deploy on Render

Create or use a **Web Service** connected to this GitHub repository.

- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Branch: `main`

No Imgflip API key or environment variable is required. The server requests the public template list and has a fallback list if that request is unavailable.

After the new files are committed to GitHub, trigger **Manual Deploy → Deploy latest commit** on Render. Then check:

- `/api/health` should return JSON with `"version":"memeforge-party-v2.0.0"` and `"homepage":true`.
- `/` should show the MemeForge Party homepage.

## Important prototype limitation

Room state is stored in server memory. Rooms and scores reset if the Render service restarts or sleeps. This is suitable for casual play/testing, not persistent tournaments.
