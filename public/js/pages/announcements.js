// ── Modal elements ────────────────────────────────────────────────────────────
const modal      = document.getElementById("previewModal");
const fullImage  = document.getElementById("fullImage");
const fullVideo  = document.getElementById("fullVideo");
const fullEmbed = document.getElementById("fullEmbed");
const closeBtn   = document.querySelector(".close-preview");
const prevBtn    = document.getElementById("modalPrev");
const nextBtn    = document.getElementById("modalNext");
const counter    = document.getElementById("modalCounter");


// Break out of any overflow:hidden parent
document.body.appendChild(modal);

// ── State ─────────────────────────────────────────────────────────────────────
let currentMedia = [];
let currentIndex = 0;

// ── Show media at index ───────────────────────────────────────────────────────
function getEmbedUrl(url) {
    const hostname = window.location.hostname;
    
    // YouTube
    const ytMatch = url.match(/^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]*).*/);
    if (ytMatch && ytMatch[2].length === 11) {
        return `https://www.youtube.com/embed/${ytMatch[2]}?autoplay=1&rel=0`;
    }

    // Twitch (Videos)
    const twitchMatch = url.match(/twitch\.tv\/videos\/(\d+)/);
    if (twitchMatch) {
        return `https://player.twitch.tv/?video=${twitchMatch[1]}&parent=${hostname}&autoplay=true`;
    }

    // Bilibili
    const biliMatch = url.match(/bilibili\.com\/video\/(BV[a-zA-Z0-9]+)/);
    if (biliMatch) {
        return `https://player.bilibili.com/player.html?bvid=${biliMatch[1]}&page=1&autoplay=1`;
    }

    return null;
}

function showMedia(index) {
    const m = currentMedia[index];
    if (!m) return;

    // Reset all elements
    [fullImage, fullVideo, fullEmbed].forEach(el => {
        el.style.display = "none";
        el.src = "";
    });
    fullVideo.pause();

    const embedUrl = getEmbedUrl(m.url);

    if (embedUrl) {
        fullEmbed.src = embedUrl;
        fullEmbed.style.display = "block";
    } else if (m.type === "video") {
        fullVideo.src = m.url;
        fullVideo.style.display = "block";
    } else {
        fullImage.src = m.url;
        fullImage.style.display = "block";
    }

    // Call the helper function to update UI state
    updateNavigation(index);
}

// Helper function to update arrows and counter
function updateNavigation(index) {
    if (currentMedia.length > 1) {
        counter.textContent = `${index + 1} / ${currentMedia.length}`;
        counter.style.display = "block";
        prevBtn.style.display = "flex";
        nextBtn.style.display = "flex";
    } else {
        counter.style.display = "none";
        prevBtn.style.display = "none";
        nextBtn.style.display = "none";
    }
}


// ── Open modal ────────────────────────────────────────────────────────────────
function openMediaModal(el, startIndex) {
    try {
        currentMedia  = JSON.parse(el.dataset.media);
    } catch (_) {
        currentMedia = [];
    }
    currentIndex  = startIndex || 0;
    showMedia(currentIndex);
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
}

// Legacy helper kept for any inline onclick="openPreview(src)" calls
function openPreview(src) {
    currentMedia = [{ type: "image", url: src }];
    currentIndex = 0;
    showMedia(0);
    modal.style.display = "flex";
    document.body.style.overflow = "hidden";
}

// ── Attach thumbnail click listeners ─────────────────────────────────────────
document.addEventListener("click", function(e) {
    // Find the closest parent with the thumbnail class
    const thumb = e.target.closest(".post-attachment-thumb");
    
    if (thumb) {
        openMediaModal(thumb, 0);
    }
});

// Handle keyboard accessibility (Enter/Space)
document.addEventListener("keydown", function(e) {
    const thumb = e.target.closest(".post-attachment-thumb");
    if (thumb && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        openMediaModal(thumb, 0);
    }
});

// ── Arrow navigation ──────────────────────────────────────────────────────────
prevBtn.addEventListener("click", function(e) {
    e.stopPropagation();
    if (currentMedia.length < 2) return;
    currentIndex = (currentIndex - 1 + currentMedia.length) % currentMedia.length;
    showMedia(currentIndex);
});

nextBtn.addEventListener("click", function(e) {
    e.stopPropagation();
    if (currentMedia.length < 2) return;
    currentIndex = (currentIndex + 1) % currentMedia.length;
    showMedia(currentIndex);
});

// ── Close ─────────────────────────────────────────────────────────────────────
closeBtn.addEventListener("click", closeModal);

window.addEventListener("click", function(e) {
    if (e.target === modal) closeModal();
});

document.addEventListener("keydown", function(e) {
    if (!modal.style.display || modal.style.display === "none") return;
    if (e.key === "Escape")      closeModal();
    if (e.key === "ArrowRight")  nextBtn.click();
    if (e.key === "ArrowLeft")   prevBtn.click();
});

function closeModal() {
    modal.style.display = "none";
    fullImage.src = "";
    fullVideo.pause();
    fullVideo.src = "";
    fullEmbed.src = ""; // Stops playback immediately
    document.body.style.overflow = "";
}
