const modal = document.getElementById("previewModal");
const modalImg = document.getElementById("fullImage");
const closeBtn = document.querySelector(".close-preview");

// CRITICAL FIX: Move the modal directly to the body tag.
// This breaks it out of any parent containers that might be restricting 'position: fixed'
document.body.appendChild(modal);

// Function to open the preview
function openPreview(src) {
  modal.style.display = "flex";
  modalImg.src = src;
  
  // Optional: Prevent scrolling on the main page while the modal is open
  document.body.style.overflow = "hidden"; 
}

// Close the modal when clicking (X)
closeBtn.onclick = function() {
  modal.style.display = "none";
  document.body.style.overflow = "auto"; // Restore scrolling
}

// Close the modal when clicking anywhere outside the image
window.onclick = function(event) {
  if (event.target == modal) {
    modal.style.display = "none";
    document.body.style.overflow = "auto"; // Restore scrolling
  }
}