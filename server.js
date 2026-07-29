const express = require("express");
const fs = require("fs");
const path = require("path");
const { spawn, execSync } = require("child_process");

const app = express();
const PORT = 3456;

const CONFIG_PATH = path.join(__dirname, "config.json");
let config = { mediaDir: "" };
if (fs.existsSync(CONFIG_PATH)) {
  try { config = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")); } catch (e) { console.error("Config parse error:", e.message); }
}

app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public"), { index: false }));
app.use("/script.js", express.static(path.join(__dirname, "public", "script.js")));
app.use("/style.css", express.static(path.join(__dirname, "public", "style.css")));

const IMAGE_EXT = new Set([".jpg",".jpeg",".png",".gif",".bmp",".webp",".tiff",".tif",".avif"]);
const VIDEO_EXT = new Set([".mp4",".avi",".mov",".mkv",".wmv",".flv",".webm",".m4v",".mpeg",".mpg",".ts",".3gp"]);

function isImage(f) { return IMAGE_EXT.has(path.extname(f).toLowerCase()); }
function isVideo(f) { return VIDEO_EXT.has(path.extname(f).toLowerCase()); }

const FFMPEG_PATH = "C:\\Program Files\\AIGO\\ffmpeg.exe";
const THUMB_CACHE = path.join(__dirname, ".thumb_cache");
if (!fs.existsSync(THUMB_CACHE)) { try { fs.mkdirSync(THUMB_CACHE, { recursive: true }); } catch(e) {} }

const FAST_CACHE = path.join(__dirname, ".fast_cache");
if (!fs.existsSync(FAST_CACHE)) { try { fs.mkdirSync(FAST_CACHE, { recursive: true }); } catch(e) {} }

function getFaststartPath(filePath) {
  const safeName = Buffer.from(filePath).toString("base64").replace(/[\/+=]/g, "_") + ".mp4";
  return path.join(FAST_CACHE, safeName);
}

const THUMB_COUNT = 5;
function getThumbCacheName(filePath, index) {
  const base = Buffer.from(filePath).toString("base64").replace(/[\/+=]/g, "_");
  const suffix = (index === 0) ? ".jpg" : "_" + index + ".jpg";
  return path.join(THUMB_CACHE, base + suffix);
}

const dimCache = new Map();

function probeVideoDimensions(filePath) {
  try {
    const { spawnSync } = require("child_process");
    const result = spawnSync(FFMPEG_PATH, ["-i", filePath], { timeout: 5000, windowsHide: true });
    const out = result.stderr.toString();
    // Parse duration
    let duration = 0;
    const durMatch = out.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
    if (durMatch) {
      duration = parseInt(durMatch[1]) * 3600 + parseInt(durMatch[2]) * 60 + parseFloat(durMatch[3]);
    }
    // Find the line with video stream info
    const streamLine = out.split("\n").find(l => l.includes("Stream") && l.includes("Video:"));
    if (!streamLine) return duration > 0 ? { duration } : null;
    // Get the part after "Video:" to avoid matching hex codes like "0x..."
    const videoDesc = streamLine.substring(streamLine.indexOf("Video:"));
    // Use a global match to find all WxH patterns, then pick the valid one
    const allMatches = videoDesc.matchAll(/(\d+)x(\d+)/g);
    for (const m of allMatches) {
      const w = parseInt(m[1]), h = parseInt(m[2]);
      if (w >= 100 && w <= 10000 && h >= 100 && h <= 10000) {
        return { width: w, height: h, duration };
      }
    }
  } catch(e) {}
  return null;
}

// Get evenly-spaced seek positions for multi-thumbnail extraction
// Skips first 12% (logos/titles) and last 12% (credits)
function getMultiSeekPositions(duration, count) {
  if (!duration || duration <= 0) {
    // Fallback: absolute seconds for unknown duration
    return Array.from({ length: count }, (_, i) => 5 + i * 20);
  }
  const startPct = 0.12;
  const endPct = 0.88;
  const range = endPct - startPct;
  return Array.from({ length: count }, (_, i) =>
    duration * (startPct + range * i / (count - 1))
  );
}

// Extract a single I-frame near a given seek position
function extractIFrame(videoPath, seekTime, outputPath) {
  try {
    execSync(
      "\"" + FFMPEG_PATH + "\" -ss " + seekTime.toFixed(1) + " -skip_frame nokey -i \"" + videoPath +
      "\" -vframes 1 -q:v 5 -s 640x360 -y \"" + outputPath + "\" -loglevel error",
      { timeout: 10000, windowsHide: true, stdio: "pipe" }
    );
    return fs.existsSync(outputPath);
  } catch (e) { return false; }
}

function getDrives() {
  const drives = [];
  for (let i = 65; i <= 90; i++) {
    const letter = String.fromCharCode(i);
    const root = letter + ":\\";
    try {
      if (fs.existsSync(root)) {
        let label = root;
        try {
          const out = execSync("vol " + root, { timeout: 2000, encoding: "utf8" });
          const m = out.match(/Volume in drive \\S+ is (.+?)(\\s|$)/);
          if (m && m[1] && m[1].trim()) label = root + " (" + m[1].trim() + ")";
        } catch (_) {}
        drives.push({ label, path: root });
      }
    } catch (_) {}
  }
  return drives;
}

function scanMedia(dir) {
  const results = { images: [], videos: [] };
  if (!dir || !fs.existsSync(dir)) return results;

  function walk(currentDir, relativePrefix) {
    let entries;
    try { entries = fs.readdirSync(currentDir, { withFileTypes: true }); }
    catch (e) { return; }
    for (const e of entries) {
      const fullPath = path.join(currentDir, e.name);
      const displayName = relativePrefix ? relativePrefix + "/" + e.name : e.name;
      if (e.isDirectory()) {
        walk(fullPath, displayName);
      } else if (e.isFile()) {
        let stat;
        try { stat = fs.statSync(fullPath); } catch (e) { continue; }
        const item = { name: displayName, path: fullPath, size: stat.size, mtime: stat.mtimeMs };
        if (isImage(e.name)) {
          results.images.push(item);
        } else if (isVideo(e.name)) {
          let dim = dimCache.get(fullPath);
          if (!dim) { dim = probeVideoDimensions(fullPath); if (dim) dimCache.set(fullPath, dim); }
          if (dim) { item.width = dim.width; item.height = dim.height; item.ratio = dim.width / dim.height; }
          results.videos.push(item);
        }
      }
    }
  }

  walk(dir, "");
  results.images.sort((a, b) => b.mtime - a.mtime);
  results.videos.sort((a, b) => b.mtime - a.mtime);
  return results;
}

function generateBatchThumbnails(dir) {
  const data = scanMedia(dir);
  if (!data.videos || data.videos.length === 0) return;
  let totalFrames = 0;
  for (const vid of data.videos) {
    const cachedInfo = dimCache.get(vid.path);
    const duration = cachedInfo ? cachedInfo.duration : 0;
    const positions = getMultiSeekPositions(duration, THUMB_COUNT);

    for (let i = 0; i < THUMB_COUNT; i++) {
      const cachePath = getThumbCacheName(vid.path, i);
      if (fs.existsSync(cachePath)) { totalFrames++; continue; }
      if (extractIFrame(vid.path, positions[i], cachePath)) totalFrames++;
    }
  }
  console.log("Thumbnails: " + totalFrames + " frames across " + data.videos.length + " videos");
}

function generateBatchFaststart(dir) {
  const data = scanMedia(dir);
  if (!data.videos || data.videos.length === 0) return;
  console.log("Faststart optimizing " + data.videos.length + " videos...");
  let count = 0;
  for (const vid of data.videos) {
    const cachePath = getFaststartPath(vid.path);
    if (fs.existsSync(cachePath)) { count++; continue; }
    try {
      execSync("\"" + FFMPEG_PATH + "\" -i \"" + vid.path + "\" -c copy -movflags faststart -y \"" + cachePath + "\" -loglevel error",
        { timeout: 120000, windowsHide: true, stdio: "pipe" });
      count++;
    } catch(e) {}
  }
  console.log("Faststart done: " + count + "/" + data.videos.length);
}

// ---- API Routes ----
app.get("/api/media", (req, res) => {
  const dir = req.query.dir || config.mediaDir;
  if (!dir) return res.json({ images: [], videos: [], dir: "" });
  const data = scanMedia(dir);
  res.json({ ...data, dir });
  // Trigger background thumbnail generation if there are uncached videos
  if (data.videos.length > 0) {
    setTimeout(() => generateBatchThumbnails(dir), 200);
  }
});

app.post("/api/set-dir", (req, res) => {
  const { dir } = req.body;
  if (dir && fs.existsSync(dir)) {
    config.mediaDir = dir;
    try { fs.writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2)); } catch (e) { console.error("Config write error:", e.message); }
    const data = scanMedia(dir);
    setTimeout(() => generateBatchThumbnails(dir), 100);
    setTimeout(() => generateBatchFaststart(dir), 5000);
    return res.json({ success: true, dir, ...data });
  }
  res.status(400).json({ success: false, error: "Directory not found" });
});

app.get("/api/config", (req, res) => { res.json(config); });
app.get("/api/drives", (req, res) => { res.json(getDrives()); });

app.get("/api/browse", (req, res) => {
  const dir = req.query.dir || "";
  if (!dir) {
    const d = getDrives().map(x => x.path);
    return res.json({ current: "", parent: "", folders: d, name: "\u6211\u7684\u7535\u8111", isRoot: true, accessDenied: false });
  }
  try {
    if (!fs.existsSync(dir)) return res.json({ current: dir, parent: "", folders: [], name: dir });
    const dirs = fs.readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isDirectory())
      .sort((a,b) => a.name.localeCompare(b.name))
      .map(e => path.join(dir, e.name));
    res.json({ current: dir, parent: path.dirname(dir), folders: dirs, name: path.basename(dir) || dir, accessDenied: false });
  } catch (err) {
    res.json({ current: dir, parent: path.dirname(dir), folders: [], name: path.basename(dir) || dir, accessDenied: true,
      accessDeniedMessage: err.code === "EACCES" || err.code === "EPERM" ? "\u6ca1\u6709\u6743\u9650\u8bbf\u95ee\u6b64\u6587\u4ef6\u5939" : err.message });
  }
});

app.post("/api/open-potplayer", (req, res) => {
  const { filePath } = req.body;
  if (!filePath || !fs.existsSync(filePath)) return res.status(400).json({ success: false, error: "File not found" });
  const paths = [
    "C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini64.exe",
    "C:\\Program Files\\PotPlayer\\PotPlayerMini64.exe",
    "C:\\Program Files (x86)\\DAUM\\PotPlayer\\PotPlayerMini64.exe",
    "C:\\Program Files\\DAUM\\PotPlayer\\PotPlayerMini.exe",
    path.join(process.env.LOCALAPPDATA || "C:\\", "Programs\\PotPlayer\\PotPlayerMini64.exe"),
  ];
  let pp = null;
  for (const p of paths) { if (fs.existsSync(p)) { pp = p; break; } }
  if (pp) { const c = spawn(pp, [filePath], { detached: true, stdio: "ignore" }); c.unref(); res.json({ success: true, player: "PotPlayer" }); }
  else { res.json({ success: false, error: "PotPlayer not found", fallback: true }); }
});

const MIME = {
  ".mp4":"video/mp4",".webm":"video/webm",".avi":"video/x-msvideo",".mov":"video/quicktime",
  ".mkv":"video/x-matroska",".wmv":"video/x-ms-wmv",".flv":"video/x-flv",".m4v":"video/mp4",
  ".mpeg":"video/mpeg",".mpg":"video/mpeg",".ts":"video/mp2t",".3gp":"video/3gpp",
  ".jpg":"image/jpeg",".jpeg":"image/jpeg",".png":"image/png",".gif":"image/gif",
  ".bmp":"image/bmp",".webp":"image/webp",".tiff":"image/tiff",".avif":"image/avif",
};

function streamFile(fp, req, res) {
  const mime = MIME[path.extname(fp).toLowerCase()] || "application/octet-stream";
  const stat = fs.statSync(fp);
  const range = req.headers.range;
  if (range) {
    const p = range.replace(/bytes=/, "").split("-");
    const start = parseInt(p[0], 10);
    const end = p[1] ? parseInt(p[1], 10) : stat.size - 1;
    res.writeHead(206, { "Content-Range": "bytes " + start + "-" + end + "/" + stat.size, "Accept-Ranges": "bytes", "Content-Length": end - start + 1, "Content-Type": mime });
    fs.createReadStream(fp, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { "Content-Length": stat.size, "Content-Type": mime, "Accept-Ranges": "bytes" });
    fs.createReadStream(fp).pipe(res);
  }
}

app.get("/api/stream", (req, res) => {
  const fp = req.query.file;
  if (!fp || !fs.existsSync(fp)) return res.status(404).send("Not found");
  const fastPath = getFaststartPath(fp);
  if (fs.existsSync(fastPath)) return streamFile(fastPath, req, res);
  streamFile(fp, req, res);
});

app.get("/api/thumbnail", (req, res) => {
  const fp = req.query.file;
  const idx = parseInt(req.query.idx) || 0;
  if (!fp || !fs.existsSync(fp)) return res.status(404).send("Not found");
  const ext = path.extname(fp).toLowerCase();
  // For images, serve directly
  if (!VIDEO_EXT.has(ext)) {
    res.writeHead(200, { "Content-Type": MIME[ext] || "image/jpeg" });
    return fs.createReadStream(fp).pipe(res);
  }
  // For videos, serve from cache or generate on-demand
  const cachePath = getThumbCacheName(fp, idx);
  if (fs.existsSync(cachePath)) {
    res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400" });
    return fs.createReadStream(cachePath).pipe(res);
  }
  // On-demand: generate all frames at once
  try {
    const cachedInfo = dimCache.get(fp);
    const duration = cachedInfo ? cachedInfo.duration : 0;
    const positions = getMultiSeekPositions(duration, THUMB_COUNT);
    for (let i = 0; i < THUMB_COUNT; i++) {
      const cp = getThumbCacheName(fp, i);
      if (!fs.existsSync(cp)) extractIFrame(fp, positions[i], cp);
    }
    if (fs.existsSync(cachePath)) {
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=86400" });
      return fs.createReadStream(cachePath).pipe(res);
    }
  } catch (e) {}
  // Fallback SVG
  const svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"640\" height=\"360\" fill=\"#333\"><rect width=\"640\" height=\"360\"/><text x=\"320\" y=\"185\" text-anchor=\"middle\" fill=\"#666\" font-size=\"48\">&#127916;</text></svg>";
  res.writeHead(200, { "Content-Type": "image/svg+xml" });
  res.end(svg);
});

// Return list of available thumbnail URLs for a video (for hover cycling)
app.get("/api/thumbnails", (req, res) => {
  const fp = req.query.file;
  if (!fp || !fs.existsSync(fp)) return res.json({ count: 0, urls: [] });
  const ext = path.extname(fp).toLowerCase();
  if (!VIDEO_EXT.has(ext)) {
    return res.json({ count: 1, urls: ["/api/thumbnail?file=" + encodeURIComponent(fp)] });
  }
  // Check how many cached thumbnails exist
  let urls = [];
  for (let i = 0; i < THUMB_COUNT; i++) {
    if (fs.existsSync(getThumbCacheName(fp, i))) {
      urls.push("/api/thumbnail?file=" + encodeURIComponent(fp) + "&idx=" + i);
    }
  }
  // If no cached thumbs, generate all 5 frames on-demand now
  if (urls.length === 0) {
    const cachedInfo = dimCache.get(fp);
    const duration = cachedInfo ? cachedInfo.duration : 0;
    const positions = getMultiSeekPositions(duration, THUMB_COUNT);
    for (let i = 0; i < THUMB_COUNT; i++) {
      const cp = getThumbCacheName(fp, i);
      if (extractIFrame(fp, positions[i], cp)) {
        urls.push("/api/thumbnail?file=" + encodeURIComponent(fp) + "&idx=" + i);
      }
    }
    // Fallback: if all extraction failed, return placeholder URL
    if (urls.length === 0) {
      urls.push("/api/thumbnail?file=" + encodeURIComponent(fp));
    }
  }
  res.json({ count: urls.length, urls: urls });
});

app.get("/media/*", (req, res) => {
  const fp = decodeURIComponent(req.params[0]);
  if (!fs.existsSync(fp)) return res.status(404).send("Not found");
  const fastPath = getFaststartPath(fp);
  if (fs.existsSync(fastPath)) return streamFile(fastPath, req, res);
  streamFile(fp, req, res);
});

app.get("*", (req, res) => { res.sendFile(path.join(__dirname, "public", "index.html")); });

const server = app.listen(PORT, "127.0.0.1", () => {
  console.log("\uD83C\uDFAC Cinema Mode at http://127.0.0.1:" + PORT);
  console.log("\uD83D\uDCC1 Media: " + (config.mediaDir || "not set"));
});

process.on("uncaughtException", (e) => {
  if (e.code !== "EADDRINUSE" && e.code !== "ECONNRESET") console.error(e.message);
});
server.on("error", (err) => { if (err.code === "EADDRINUSE") { app.listen(PORT + 1, "127.0.0.1", () => console.log("\uD83C\uDFAC Cinema Mode at http://127.0.0.1:" + (PORT + 1))); } });



