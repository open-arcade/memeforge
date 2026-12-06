# MemeForge Party

A real-time multiplayer meme party game.

## Deploy on Render
- Create a **Web Service**, not a Static Site.
- Build command: `npm install`
- Start command: `npm start`
- Node runtime, free instance.
- No environment variables are required for the game server. The template picker uses Imgflip's public template endpoint.

Rooms are held in server memory, so rooms reset if the Render service restarts or sleeps. This starter is intended for casual private games.
