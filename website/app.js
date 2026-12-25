(function () {
  "use strict";

  var RELEASE_BASE = "https://github.com/marcuslong0618/JarvisAI-public/releases/download/v3.1.0/";

  var OS_CONFIG = {
    windows: {
      label: "下载 Windows 客户端",
      sub: "v3.1.0 · .exe",
      url: RELEASE_BASE + "Jarvis-Desktop-v3.1.0-Windows-x64-setup.exe"
    },
    macos: {
      label: "下载 macOS 客户端",
      sub: "v3.1.0 · .zip",
      url: RELEASE_BASE + "Jarvis-Desktop-v3.1.0-macOS.zip"
    },
    android: {
      label: "下载 Android 客户端",
      sub: "v3.1.0 · .apk",
      url: RELEASE_BASE + "JarvisAI-3.1.0-android.apk"
    },
    ios: {
      label: "下载 iOS 客户端",
      sub: "v3.1.0 · .ipa",
      url: RELEASE_BASE + "JarvisAI-3.1.0-unsigned.ipa"
    }
  };

  function detectOS() {
    var ua = (navigator.userAgent || "").toLowerCase();
    var platform = "";

    if (navigator.userAgentData && navigator.userAgentData.platform) {
      platform = navigator.userAgentData.platform.toLowerCase();
    } else if (navigator.platform) {
      platform = navigator.platform.toLowerCase();
    }

    if (ua.indexOf("android") !== -1 || platform.indexOf("android") !== -1) {
      return "android";
    }

    var isIPadOS = platform === "macintel" && typeof navigator.maxTouchPoints === "number" && navigator.maxTouchPoints > 1;
    if (/iphone|ipad|ipod/.test(ua) || isIPadOS) {
      return "ios";
    }

    if (platform.indexOf("win") !== -1 || ua.indexOf("windows") !== -1) {
      return "windows";
    }

    if (platform.indexOf("mac") !== -1 || ua.indexOf("mac os") !== -1 || ua.indexOf("macintosh") !== -1) {
      return "macos";
    }

    return null;
  }

  function applyDetectedOS() {
    var os = detectOS();
    if (!os || !OS_CONFIG[os]) {
      return;
    }

    var config = OS_CONFIG[os];
    var heroBtn = document.getElementById("hero-download-btn");
    var heroBtnLabel = document.getElementById("hero-download-label");
    var heroBtnSub = document.getElementById("hero-download-sub");

    if (heroBtn && heroBtnLabel) {
      heroBtn.setAttribute("href", config.url);
      heroBtnLabel.textContent = config.label;
      if (heroBtnSub) {
        heroBtnSub.textContent = config.sub;
        heroBtnSub.hidden = false;
      }
    }

    var cards = document.querySelectorAll(".download-card[data-os]");
    cards.forEach(function (card) {
      if (card.getAttribute("data-os") === os) {
        card.classList.add("is-recommended");
      } else {
        card.classList.remove("is-recommended");
      }
    });
  }

  function initMobileMenu() {
    var toggle = document.getElementById("mobile-menu-toggle");
    var menu = document.getElementById("mobile-menu");
    if (!toggle || !menu) {
      return;
    }

    function setOpen(open) {
      menu.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    }

    toggle.addEventListener("click", function () {
      var isOpen = menu.classList.contains("is-open");
      setOpen(!isOpen);
    });

    menu.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        setOpen(false);
      });
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && menu.classList.contains("is-open")) {
        setOpen(false);
        toggle.focus();
      }
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    applyDetectedOS();
    initMobileMenu();
  });
})();
