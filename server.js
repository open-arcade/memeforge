require("dotenv").config();

const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const IMGFLIP_API = "https://api.imgflip.com";

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "memeforge" });
});

app.get("/api/templates", async (_req, res) => {
  try {
    const response = await fetch(`${IMGFLIP_API}/get_memes?type=image`);
    if (!response.ok) throw new Error(`Imgflip returned HTTP ${response.status}`);
    const payload = await response.json();

    if (!payload.success) {
      return res.status(502).json({ error: "Imgflip could not provide templates." });
    }

    res.json({ memes: payload.data.memes || [] });
  } catch (error) {
    console.error("Template request failed:", error);
    res.status(502).json({ error: "Could not load meme templates. Please try again." });
  }
});


app.get("/api/download", async (req, res) => {
  try {
    const imageUrl = new URL(String(req.query.url || ""));
    if (imageUrl.protocol !== "https:" || imageUrl.hostname !== "i.imgflip.com") {
      return res.status(400).send("Invalid image URL.");
    }

    const response = await fetch(imageUrl);
    if (!response.ok) return res.status(502).send("Could not retrieve the generated image.");

    const contentType = response.headers.get("content-type") || "image/jpeg";
    if (!contentType.startsWith("image/")) {
      return res.status(502).send("The generated file is not an image.");
    }

    const imageBuffer = Buffer.from(await response.arrayBuffer());
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", 'attachment; filename="memeforge.jpg"');
    res.setHeader("Content-Length", imageBuffer.length);
    res.send(imageBuffer);
  } catch (_error) {
    res.status(400).send("Invalid or unavailable image URL.");
  }
});

app.post("/api/caption", async (req, res) => {
  const apiKey = process.env.IMGFLIP_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: "The server is missing its Imgflip API key. Add IMGFLIP_API_KEY to your .env file."
    });
  }

  const { templateId, boxes, font = "impact", maxFontSize = 50 } = req.body || {};

  if (!templateId || !Array.isArray(boxes) || boxes.length === 0 || boxes.length > 20) {
    return res.status(400).json({ error: "Choose a template and provide between 1 and 20 text boxes." });
  }

  const form = new URLSearchParams();
  form.set("template_id", String(templateId));
  form.set("font", String(font));
  form.set("max_font_size", String(Math.max(10, Math.min(120, Number(maxFontSize) || 50))));

  boxes.forEach((box, index) => {
    const text = String(box.text || "").slice(0, 300);
    form.set(`boxes[${index}][text]`, text);
    form.set(`boxes[${index}][x]`, String(Math.max(0, Number(box.x) || 0)));
    form.set(`boxes[${index}][y]`, String(Math.max(0, Number(box.y) || 0)));
    form.set(`boxes[${index}][width]`, String(Math.max(1, Number(box.width) || 500)));
    form.set(`boxes[${index}][height]`, String(Math.max(1, Number(box.height) || 100)));
    form.set(`boxes[${index}][color]`, String(box.color || "#ffffff"));
    form.set(`boxes[${index}][outline_color]`, String(box.outlineColor || "#000000"));
  });

  try {
    const response = await fetch(`${IMGFLIP_API}/caption_image`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: form
    });

    if (!response.ok) throw new Error(`Imgflip returned HTTP ${response.status}`);
    const payload = await response.json();

    if (!payload.success) {
      return res.status(502).json({ error: payload.error_message || "Imgflip could not generate this meme." });
    }

    res.json({
      imageUrl: payload.data.url,
      pageUrl: payload.data.page_url
    });
  } catch (error) {
    console.error("Meme generation failed:", error);
    res.status(502).json({ error: "Meme generation failed. Please try again." });
  }
});

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`MemeForge running at http://localhost:${PORT}`);
});
