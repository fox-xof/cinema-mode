// ==========================================
// Cinema Mode - Frontend
// ==========================================

let currentDir = "";
let currentBrowsePath = "";
let mediaData = { images: [], videos: [] };
let allMedia = [];
let currentIndex = -1;

const el = (id) => document.getElementById(id);
const mainContent = el("mainContent");
const emptyState = el("emptyState");
const videoSection = el("videoSection");
const imageSection = el("imageSection");
const videoGrid = el("videoGrid");
const imageGrid = el("imageGrid");
const currentDirEl = el("currentDir");
const browseBtn = el("browseBtn");
const folderModal = el("folderModal");
const folderList = el("folderList");
const breadcrumb = el("breadcrumb");
const closeModalBtn = el("closeModalBtn");
const cancelModalBtn = el("cancelModalBtn");
const selectCurrentBtn = el("selectCurrentBtn");
const viewerModal = el("viewerModal");
const viewerContent = el("viewerContent");
const viewerTitle = el("viewerTitle");
const playerIndex = el("playerIndex");
const prevBtn = el("prevBtn");
const nextBtn = el("nextBtn");
const viewerCloseBtn = el("viewerCloseBtn");
const viewerFullscreenBtn = el("viewerFullscreenBtn");
const potplayerBtn = el("potplayerBtn");
const thumbStrip = el("thumbStrip");
const loadingOverlay = el("loadingOverlay");
const toast = el("toast");

function showToast(msg, dur) {
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(function() { toast.classList.remove("show"); }, dur || 2500);
}

async function api(url, opts) {
  var res = await fetch(url, Object.assign({ headers: { "Content-Type": "application/json" } }, opts || {}));
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function loadMedia(dir) {
  loadingOverlay.classList.add("active");
  try {
    var data = await api("/api/media?dir=" + encodeURIComponent(dir));
    currentDir = data.dir;
    mediaData = { images: data.images || [], videos: data.videos || [] };
    allMedia = [].concat(
      data.videos.map(function(v) { return Object.assign({}, v, { type: "video" }); }),
      data.images.map(function(i) { return Object.assign({}, i, { type: "image" }); })
    );
    currentDirEl.textContent = data.dir || "未选择文件夹";
    renderMedia();
  } catch (err) {
    showToast("加载失败: " + err.message);
  } finally {
    loadingOverlay.classList.remove("active");
  }
}

function getThumbUrl(item) {
  return "/api/thumbnail?file=" + encodeURIComponent(item.path);
}

function createCinemaCard(item, index, type, isHero) {
  var isVid = type === "video";
  var isPhoto = type === "image";
  var ratio = item.ratio || (isPhoto ? null : 1.5);
  var card = document.createElement("div");
  card.className = (isHero ? "cinema-card hero" : "cinema-card") + (isVid ? " video-card" : " photo-card");
  card.dataset.index = index;
  card.dataset.type = type;

  var inner = document.createElement("div");
  inner.className = "cinema-card-inner";
  if (!isPhoto) {
    inner.style.aspectRatio = String(ratio);
  }

  // Build thumbnail stack (single for photos, multi-frame for videos)
  var stack = document.createElement("div");
  stack.className = "thumb-stack";

  var img = document.createElement("img");
  img.className = "thumb-frame active";
  img.alt = item.name;
  img.loading = "lazy";
  img.crossOrigin = "anonymous";
  img.src = "data:image/svg+xml," + encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' width='400' height='250' fill='#1a1a2e'><rect width='400' height='250'/><text x='200' y='130' text-anchor='middle' fill='#333' font-size='16'>⏳</text></svg>");
  stack.appendChild(img);

  if (isVid) {
    // Load primary thumbnail for immediate display
    var loader = new Image();
    loader.crossOrigin = "anonymous";
    loader.onload = function() { img.src = loader.src; card.classList.add("thumb-loaded"); };
    loader.onerror = function() { card.classList.add("thumb-loaded"); };
    loader.src = getThumbUrl(item);

    // Fetch remaining keyframes asynchronously for hover cycling
    fetchThumbStack(card, stack, item);
  } else {
    // Photos: detect natural ratio
    img.onload = function() {
      if (img.naturalWidth && img.naturalHeight) {
        inner.style.aspectRatio = String(img.naturalWidth / img.naturalHeight);
      }
      card.classList.add("thumb-loaded");
    };
    img.src = getThumbUrl(item);
  }
  inner.appendChild(stack);

  // Shimmer placeholder
  var shimmer = document.createElement("div");
  shimmer.className = "cinema-shimmer";
  inner.appendChild(shimmer);

  if (isVid) {
    var overlay = document.createElement("div");
    overlay.className = "cinema-overlay";
    inner.appendChild(overlay);

    var badge = document.createElement("div");
    badge.className = "cinema-badge-overlay";
    badge.textContent = (item.size > 1048576 ? (item.size / 1048576).toFixed(1) + "MB" : (item.size > 1024 ? (item.size / 1024).toFixed(1) + "KB" : item.size + "B"));
    inner.appendChild(badge);

    var playBtn = document.createElement("div");
    playBtn.className = "cinema-play-btn";
    playBtn.innerHTML = "<svg width='24' height='24' viewBox='0 0 24 24' fill='currentColor'><polygon points='8,5 19,12 8,19'/></svg>";
    inner.appendChild(playBtn);

    // ---- Hover cycling state ----
    var cycleState = { timer: null, idx: 0, frames: [img] };
    card._cycleState = cycleState;
    card.addEventListener("mouseenter", function() { startThumbCycle(card); });
    card.addEventListener("mouseleave", function() { stopThumbCycle(card); });
  }
  card.appendChild(inner);

  var info = document.createElement("div");
  info.className = "cinema-card-info";
  info.textContent = item.name;
  card.appendChild(info);

  card.addEventListener("click", function() {
    if (isVid) openViewer(parseInt(card.dataset.index, 10));
    else openPhotoView(parseInt(card.dataset.index, 10));
  });
  return card;
}

// ---- Async fetch of additional keyframe thumbnails ----
function fetchThumbStack(card, stack, item) {
  api("/api/thumbnails?file=" + encodeURIComponent(item.path)).then(function(data) {
    if (!data.urls || data.urls.length <= 1) return;
    // Build additional frames (skip index 0, already in the stack)
    for (var i = 1; i < data.urls.length; i++) {
      var frame = document.createElement("img");
      frame.className = "thumb-frame";
      frame.alt = item.name + " frame " + (i + 1);
      frame.loading = "lazy";
      frame.crossOrigin = "anonymous";
      frame.src = data.urls[i];
      stack.appendChild(frame);
    }
    // Update cycle state with all frames
    card._cycleState.frames = Array.prototype.slice.call(stack.querySelectorAll(".thumb-frame"));
    // If mouse is already over the card, start cycling immediately
    if (card.matches(":hover")) startThumbCycle(card);
  }).catch(function() {});
}

// ---- Thumb cycling for hover effect ----
function startThumbCycle(card) {
  var state = card._cycleState;
  if (!state || !state.frames || state.frames.length <= 1) return;
  if (state.timer) return; // already cycling
  state.idx = 0;
  state.frames[0].classList.add("active");
  state.timer = setInterval(function() {
    state.frames[state.idx].classList.remove("active");
    state.idx = (state.idx + 1) % state.frames.length;
    state.frames[state.idx].classList.add("active");
  }, 900);
}

function stopThumbCycle(card) {
  var state = card._cycleState;
  if (!state) return;
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
  // Reset to first frame
  if (state.frames) {
    for (var i = 0; i < state.frames.length; i++) {
      state.frames[i].classList.remove("active");
    }
    if (state.frames.length > 0) state.frames[0].classList.add("active");
  }
  state.idx = 0;
}

function renderMedia() {
  var hasVideos = mediaData.videos.length > 0;
  var hasImages = mediaData.images.length > 0;
  var browseLayout = document.getElementById("browseLayout");
  if (hasVideos || hasImages) {
    emptyState.style.display = "none";
    browseLayout.style.display = "block";
  } else {
    emptyState.style.display = "flex";
    browseLayout.style.display = "none";
  }
  document.getElementById("videoCount").textContent = mediaData.videos.length;
  document.getElementById("imageCount").textContent = mediaData.images.length;

  videoSection.style.display = hasVideos ? "block" : "none";
  if (hasVideos) {
    videoGrid.innerHTML = "";
    var vids = mediaData.videos;

    var heroVids = vids.slice(0, Math.min(6, vids.length));
    if (heroVids.length > 0) {
      var wrap = document.createElement("div");
      wrap.className = "cinema-row-wrapper";
      var t = document.createElement("h3");
      t.className = "cinema-row-title";
      t.textContent = "🔥 精选推荐";
      wrap.appendChild(t);
      var grid = document.createElement("div");
      grid.className = "cinema-hero-row";
      heroVids.forEach(function(v, i) { grid.appendChild(createCinemaCard(v, i, "video", true)); });
      wrap.appendChild(grid);
      videoGrid.appendChild(wrap);
    }

    var rest = vids.slice(6);
    for (var r = 0; r < rest.length; r += 8) {
      var items = rest.slice(r, r + 8);
      var wrap2 = document.createElement("div");
      wrap2.className = "cinema-row-wrapper";
      var grid2 = document.createElement("div");
      grid2.className = "cinema-row";
      items.forEach(function(v, ci) { grid2.appendChild(createCinemaCard(v, 6 + r + ci, "video", false)); });
      wrap2.appendChild(grid2);
      videoGrid.appendChild(wrap2);
    }
  }

  imageSection.style.display = hasImages ? "block" : "none";
  if (hasImages) {
    imageGrid.innerHTML = "";
    var imgs = mediaData.images;
    for (var r2 = 0; r2 < imgs.length; r2 += 8) {
      var items2 = imgs.slice(r2, r2 + 8);
      var wrap3 = document.createElement("div");
      wrap3.className = "cinema-row-wrapper";
      if (r2 === 0) {
        var t2 = document.createElement("h3");
        t2.className = "cinema-row-title";
        t2.textContent = "📷 照片";
        wrap3.appendChild(t2);
      }
      var grid3 = document.createElement("div");
      grid3.className = "cinema-row photo-row";
      items2.forEach(function(img, ci) { grid3.appendChild(createCinemaCard(img, mediaData.videos.length + r2 + ci, "image", false)); });
      wrap3.appendChild(grid3);
      imageGrid.appendChild(wrap3);
    }
  }
}

// ---- Photo Viewer ----
function openPhotoView(index) {
  if (index < 0 || index >= allMedia.length) return;
  currentIndex = index;
  var item = allMedia[index];
  var totalMedia = allMedia.length;
  playerIndex.textContent = (currentIndex + 1) + " / " + totalMedia;
  viewerTitle.textContent = item.name;
  var imgUrl = "/api/stream?file=" + encodeURIComponent(item.path);
  viewerContent.innerHTML = "<img src=\"" + imgUrl + "\" alt=\"" + item.name + "\">";
  potplayerBtn.style.display = "none";
  renderThumbStrip();
  viewerModal.classList.add("active");
  document.body.style.overflow = "hidden";
}

// ---- Video Viewer ----
function openViewer(index) {
  if (index < 0 || index >= allMedia.length) return;
  currentIndex = index;
  var item = allMedia[index];
  var totalMedia = allMedia.length;
  playerIndex.textContent = (currentIndex + 1) + " / " + totalMedia;
  viewerTitle.textContent = item.name;
  var streamUrl = "/api/stream?file=" + encodeURIComponent(item.path);
  var thumbUrl = getThumbUrl(item);
  viewerContent.innerHTML = "<div class=\"video-loading\"><span>加载中...</span></div><video controls autoplay preload=\"metadata\" poster=\"" + thumbUrl + "\"><source src=\"" + streamUrl + "\"></video>";
  var vidEl = viewerContent.querySelector("video");
  if (vidEl) {
    vidEl.addEventListener("canplay", function() {
      var ld = viewerContent.querySelector(".video-loading");
      if (ld) ld.remove();
    });
    vidEl.addEventListener("error", function() {
      var ld = viewerContent.querySelector(".video-loading");
      if (ld) ld.remove();
    });
  }
  potplayerBtn.style.display = "inline-flex";
  renderThumbStrip();
  viewerModal.classList.add("active");
  document.body.style.overflow = "hidden";
}

// ---- Open any item (video or photo) ----
function openItem(index) {
  if (index < 0 || index >= allMedia.length) return;
  var item = allMedia[index];
  if (item.type === "video") {
    openViewer(index);
  } else {
    openPhotoView(index);
  }
}

// ---- Close viewer ----
function closeViewer() {
  viewerModal.classList.remove("active");
  // Stop any playing video
  var vid = viewerContent.querySelector("video");
  if (vid) {
    vid.pause();
    vid.removeAttribute("src");
    vid.load();
  }
  viewerContent.innerHTML = "";
  document.body.style.overflow = "";
}

// ---- Navigate previous/next ----
function navigateMedia(delta) {
  if (allMedia.length === 0) return;
  var newIndex = currentIndex + delta;
  if (newIndex < 0 || newIndex >= allMedia.length) return;
  openItem(newIndex);
}

// ---- Toggle fullscreen ----
function toggleFullscreen() {
  if (document.fullscreenElement) {
    document.exitFullscreen();
  } else {
    viewerModal.requestFullscreen().catch(function() {});
  }
}

// ---- Open in PotPlayer ----
async function openInPotPlayer() {
  if (currentIndex < 0 || currentIndex >= allMedia.length) return;
  var item = allMedia[currentIndex];
  if (item.type !== "video") return;
  try {
    var result = await api("/api/open-potplayer", { method: "POST", body: JSON.stringify({ filePath: item.path }) });
    if (result.success) showToast("已在 PotPlayer 中打开");
    else showToast("未找到 PotPlayer，使用内置播放器");
  } catch (e) { showToast("打开 PotPlayer 失败"); }
}

// ---- Thumbnail strip ----
function renderThumbStrip() {
  var html = "";
  for (var i = 0; i < allMedia.length; i++) {
    var item = allMedia[i];
    var url = "/api/thumbnail?file=" + encodeURIComponent(item.path);
    var active = i === currentIndex ? " active" : "";
    var isVid = item.type === "video";
    html += "<div class=\"filmstrip-item" + active + "\" data-index=\"" + i + "\">";
    html += "<img src=\"" + url + "\" alt=\"\" loading=\"lazy\">";
    if (isVid) html += "<span class=\"thumb-icon\">▶</span>";
    html += "</div>";
  }
  thumbStrip.innerHTML = html;
  var items = thumbStrip.querySelectorAll(".filmstrip-item");
  for (var j = 0; j < items.length; j++) {
    items[j].addEventListener("click", (function(idx) {
      return function() { openItem(idx); };
    })(j));
  }
  var activeThumb = thumbStrip.querySelector(".filmstrip-item.active");
  if (activeThumb) activeThumb.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
}

// ---- Folder Browser ----
async function openFolderBrowser() {
  folderModal.classList.add("active");
  await browseTo("");
}

async function browseTo(dir) {
  loadingOverlay.classList.add("active");
  try {
    var data = await api("/api/browse?dir=" + encodeURIComponent(dir));
    currentBrowsePath = data.current;
    breadcrumb.textContent = data.current ? "📁 " + data.current : "📁 我的电脑";

    var html = "";
    if (data.parent && data.current && !data.isRoot) {
      var p = data.parent.replace(/\\/g, "/");
      html += "<div class=\"sheet-item\" onclick=\"browseTo('" + p + "')\" style=\"color:var(--text-secondary)\">";
      html += "<span class=\"sheet-item-icon\">⬆️</span>";
      html += "<span class=\"sheet-item-name\">.. (返回上级)</span></div>";
    }
    if (data.accessDenied) {
      html += "<div style=\"padding:24px;text-align:center;color:var(--text-muted);font-size:15px\">⚠️ " + (data.accessDeniedMessage || "没有权限访问此文件夹") + "</div>";
    } else if (data.folders && data.folders.length > 0) {
      html += data.folders.slice(0, 200).map(function(f) {
        var name = f.split(/[\\/]/).pop();
        var esc = f.replace(/\\/g, "/");
        var icon = /^[A-Z]:\/?$/i.test(f) ? "💿" : "📁";
        return "<div class=\"sheet-item\" onclick=\"browseTo('" + esc + "')\">" +
          "<span class=\"sheet-item-icon\">" + icon + "</span>" +
          "<span class=\"sheet-item-name\">" + name + "</span></div>";
      }).join("");
    } else if (data.folders) {
      html += "<div style=\"padding:24px;text-align:center;color:var(--text-muted)\">此文件夹为空</div>";
    }
    folderList.innerHTML = html;
  } catch (err) { showToast("浏览失败: " + err.message); }
  finally { loadingOverlay.classList.remove("active"); }
}

async function chooseCurrentFolder() {
  if (!currentBrowsePath) return;
  folderModal.classList.remove("active");
  await loadMedia(currentBrowsePath);
  try { await api("/api/set-dir", { method: "POST", body: JSON.stringify({ dir: currentBrowsePath }) }); } catch (_) {}
}

// =====================================================
// Event Listeners
// =====================================================

// Browse folder
browseBtn.addEventListener("click", openFolderBrowser);
closeModalBtn.addEventListener("click", function() { folderModal.classList.remove("active"); });
cancelModalBtn.addEventListener("click", function() { folderModal.classList.remove("active"); });
selectCurrentBtn.addEventListener("click", chooseCurrentFolder);
folderModal.addEventListener("click", function(e) { if (e.target === folderModal) folderModal.classList.remove("active"); });

// Viewer controls
viewerCloseBtn.addEventListener("click", closeViewer);
prevBtn.addEventListener("click", function() { navigateMedia(-1); });
nextBtn.addEventListener("click", function() { navigateMedia(1); });
viewerFullscreenBtn.addEventListener("click", toggleFullscreen);
potplayerBtn.addEventListener("click", openInPotPlayer);

// Click overlay background to close viewer
viewerModal.addEventListener("click", function(e) { if (e.target === viewerModal) closeViewer(); });

// Keyboard shortcuts
document.addEventListener("keydown", function(e) {
  // Only when viewer is active
  if (!viewerModal.classList.contains("active")) return;
  switch (e.key) {
    case "Escape":
      e.preventDefault();
      closeViewer();
      break;
    case "ArrowLeft":
      e.preventDefault();
      navigateMedia(-1);
      break;
    case "ArrowRight":
      e.preventDefault();
      navigateMedia(1);
      break;
    case "f":
    case "F":
      e.preventDefault();
      toggleFullscreen();
      break;
  }
});

// ---- Init ----
async function init() {
  try {
    var cfg = await api("/api/config");
    if (cfg.mediaDir) { await loadMedia(cfg.mediaDir); }
    else { setTimeout(function() { openFolderBrowser(); }, 500); }
  } catch (_) { setTimeout(function() { openFolderBrowser(); }, 500); }
}

window.addEventListener("scroll", function() {
  document.querySelector(".header").classList.toggle("scrolled", window.scrollY > 50);
});
init();
