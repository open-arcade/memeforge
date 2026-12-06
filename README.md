# MemeForge — multiplayer meme party game

## Deploy
- Node.js 18+
- Build command: `npm install`
- Start command: `npm start`
- Render environment variable: `IMGFLIP_API_KEY` (same secret key used by the existing app)

The app uses Express, Socket.IO and Imgflip's template/caption endpoints. Rooms are held in server memory, so a Render restart clears active rooms. Use one Render web service/instance for this version; a persistent multi-instance deployment would need shared room storage such as Redis.

## Game
Create a private room, share the 5-character code, play up to five rounds. Each round has a 90-second meme creation phase and a 45-second voting phase. Players can vote once on each other player's meme; server validates self-votes, duplicate votes, deadlines, host actions and submissions.
