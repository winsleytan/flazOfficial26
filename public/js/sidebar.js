document.addEventListener('DOMContentLoaded', () => {
    const sidebar = document.querySelector(".sidebar");
    const toggleSidebar = document.getElementById("toggleSidebar");
    const STORAGE_KEY = 'sidebarCollapsed';

    const savedPreference = localStorage.getItem(STORAGE_KEY);
    if (savedPreference !== null) {
        if (savedPreference === 'true') {
            sidebar.classList.add("collapsed");
        } else {
            sidebar.classList.remove("collapsed");
        }
    } else if (window.innerWidth <= 768) {
        sidebar.classList.add("collapsed");
    }

    requestAnimationFrame(() => {
        sidebar.classList.remove("no-transition");
    });

    toggleSidebar.addEventListener("click", () => {
        sidebar.classList.toggle("collapsed");
        localStorage.setItem(STORAGE_KEY, sidebar.classList.contains("collapsed"));
        
        if (sidebar.classList.contains("collapsed")) {
            document.querySelectorAll(".sub-menu").forEach((menu) => {
                menu.classList.remove("active");
            });
            document.querySelectorAll(".ai-chevron-down-small").forEach((arrow) => {
                arrow.classList.remove("rotate");
            });
        }
    });

    const dropdownButtons = document.querySelectorAll(".dropdown-toggle");
    dropdownButtons.forEach((button) => {
        button.addEventListener("click", () => {
            const subMenu = button.nextElementSibling;
            const arrow = button.querySelector(".ai-chevron-down-small");
            subMenu.classList.toggle("active");
            if (arrow) arrow.classList.toggle("rotate");
        });
    });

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

    function handleMobileSidebar() {
        if (localStorage.getItem(STORAGE_KEY) === null) {
            if (window.innerWidth <= 768) {
                sidebar.classList.add("collapsed");
            } else {
                sidebar.classList.remove("collapsed");
            }
        }
    }

    window.addEventListener("resize", handleMobileSidebar);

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