# MemeForge

A responsive, dark-themed meme generator using Node.js, Express and the Imgflip API.

## Requirements

- Node.js 18 or newer
- An Imgflip API key for meme generation

## Run locally

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and add your Imgflip API key:

   ```env
   IMGFLIP_API_KEY=your_api_key_here
   PORT=3000
   ```

3. Start the server:

   ```bash
   npm start
   ```

4. Open http://localhost:3000

## API routes

- `GET /api/health` — health check
- `GET /api/templates` — fetch popular image templates from Imgflip
- `POST /api/caption` — generate a captioned meme

## Deploy on Render

Create a **Web Service** connected to this GitHub repository.

- Runtime: Node
- Build command: `npm install`
- Start command: `npm start`
- Add environment variable `IMGFLIP_API_KEY` in Render's Environment settings.

Do not commit `.env` or expose your API key in frontend code.

## Notes

- Imgflip's free API supports popular templates and meme generation, but generated images carry an Imgflip watermark.
- Imgflip states that generated image URLs are publicly accessible to anyone who knows the URL and may be deleted after a period of low traffic.
- The editor preview is an approximation; Imgflip renders the final exported image.
