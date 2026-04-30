document.addEventListener('DOMContentLoaded', () => {

    /* =========================
       SIDEBAR COLLAPSE
    ========================= */

    const sidebar = document.querySelector(".sidebar");
    const toggleSidebar = document.getElementById("toggleSidebar");

    toggleSidebar.addEventListener("click", () => {
        sidebar.classList.toggle("collapsed");
    });

    /* =========================
       DROPDOWN MENUS
    ========================= */

    const dropdownButtons = document.querySelectorAll(".dropdown-toggle");

    dropdownButtons.forEach((button) => {
        button.addEventListener("click", () => {

            const subMenu = button.nextElementSibling;
            const arrow = button.querySelector(".ai-chevron-down-small");

            subMenu.classList.toggle("active");
            arrow.classList.toggle("rotate");

        });
    });

    /* =========================
       AUTO CLOSE SUBMENUS
       WHEN SIDEBAR COLLAPSED
    ========================= */

    toggleSidebar.addEventListener("click", () => {
        if (sidebar.classList.contains("collapsed")) {

            document.querySelectorAll(".sub-menu").forEach((menu) => {
                menu.classList.remove("active");
            });

            document.querySelectorAll(".ai-chevron-down-small").forEach((arrow) => {
                arrow.classList.remove("rotate");
            });

        }
    });

    /* =========================
       ACTIVE PAGE HIGHLIGHT
    ========================= */

    const currentPage = window.location.pathname;
    const navLinks = document.querySelectorAll(".sidebar a");

    navLinks.forEach((link) => {
        const href = link.getAttribute("href");

        if (!href) return;

        if (currentPage.includes(href.replace("./", ""))) {
            const button = link.querySelector("button");
            if (button) {
                button.classList.add("active-page");
            }
        }
    });

    /* =========================
       MOBILE AUTO COLLAPSE
    ========================= */

    function handleMobileSidebar() {
        if (window.innerWidth <= 768) {
            sidebar.classList.add("collapsed");
        } else {
            sidebar.classList.remove("collapsed");
        }
    }

    handleMobileSidebar();
    window.addEventListener("resize", handleMobileSidebar);

    /* =========================
       OPTIONAL SMOOTH HOVER FX
    ========================= */

    const sidebarButtons = document.querySelectorAll(".sidebar ul li button");

    sidebarButtons.forEach((btn) => {
        btn.addEventListener("mousemove", (e) => {
            const rect = btn.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const y = e.clientY - rect.top;
            btn.style.setProperty("--x", `${x}px`);
            btn.style.setProperty("--y", `${y}px`);
        });
    });

});