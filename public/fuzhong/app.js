// 广西民族师范学院附属中学 宣传页交互
// 01 滚动浮现 / 数字滚动 / 条形图
// 02 名人宣传墙灯箱：点击放大、逐张切换、键盘 / 滑动 / 缩略图导航
(function () {
  "use strict";

  var prefersReducedMotion = window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function formatValue(value, decimals) {
    return decimals > 0
      ? value.toFixed(decimals)
      : Math.round(value).toLocaleString("zh-Hans-CN");
  }

  function animateCount(el) {
    var target = parseFloat(el.dataset.count);
    var decimals = parseInt(el.dataset.decimals || "0", 10);
    if (prefersReducedMotion || !isFinite(target)) {
      el.textContent = formatValue(isFinite(target) ? target : 0, decimals);
      return;
    }
    var duration = 1200;
    var start = null;

    function step(ts) {
      if (start === null) start = ts;
      var p = Math.min((ts - start) / duration, 1);
      var eased = 1 - Math.pow(1 - p, 3); // ease-out cubic
      el.textContent = formatValue(target * eased, decimals);
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function activate(scope) {
    scope.querySelectorAll("[data-count]").forEach(animateCount);
    scope.querySelectorAll(".bar-track span[data-width]").forEach(function (bar) {
      bar.style.width = bar.dataset.width + "%";
    });
  }

  function initReveals() {
    var revealables = document.querySelectorAll(".reveal");
    if (!("IntersectionObserver" in window)) {
      revealables.forEach(function (el) {
        el.classList.add("visible");
        activate(el);
      });
      return;
    }

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("visible");
          activate(entry.target);
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.18 }
    );
    revealables.forEach(function (el) {
      observer.observe(el);
    });
  }

  /* ------------------------------------------------------------------ *
   * 名人宣传墙 · 灯箱
   * ------------------------------------------------------------------ */
  function initWall() {
    var grid = document.querySelector("[data-wall-grid]");
    var root = document.getElementById("lightbox");
    if (!grid || !root) return;

    var cards = Array.prototype.slice.call(grid.querySelectorAll(".wall-card"));
    if (!cards.length) return;

    var slides = cards.map(function (card) {
      var img = card.querySelector("img");
      var name = card.querySelector(".wall-name");
      var role = card.querySelector(".wall-role");
      return {
        src: img ? img.getAttribute("src") : "",
        alt: img ? img.getAttribute("alt") : "",
        // 卡片上的取景位置复用到大图，保证「所见即所得」
        position: img ? (img.style.objectPosition || "50% 50%") : "50% 50%",
        tag: card.dataset.tag || "",
        name: name ? name.textContent.trim() : "",
        role: role ? role.textContent.trim() : "",
      };
    });

    var imgEl = document.getElementById("lightbox-img");
    var tagEl = document.getElementById("lightbox-tag");
    var indexEl = document.getElementById("lightbox-index");
    var nameEl = document.getElementById("lightbox-name");
    var roleEl = document.getElementById("lightbox-role");
    var barFill = document.getElementById("lightbox-bar-fill");
    var countEl = document.getElementById("lightbox-count");
    var thumbsEl = document.getElementById("lightbox-thumbs");
    var prevBtn = root.querySelector("[data-prev]");
    var nextBtn = root.querySelector("[data-next]");
    var closeBtns = root.querySelectorAll("[data-close]");

    if (!imgEl || !thumbsEl) return;

    var current = 0;
    var isOpen = false;
    var lastFocused = null;
    var swapTimer = null;
    var loadToken = 0;
    var thumbButtons = [];

    /* -------- 缩略图 -------- */
    slides.forEach(function (slide, i) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lightbox-thumb";
      btn.setAttribute("aria-current", i === 0 ? "true" : "false");
      btn.setAttribute("aria-label", "查看第 " + (i + 1) + " 张：" + slide.name);
      btn.style.backgroundImage = "url(\"" + slide.src + "\")";
      btn.style.backgroundPosition = slide.position;
      btn.addEventListener("click", function () {
        if (!isOpen || i === current) return;
        show(i, i > current ? 1 : -1);
      });
      thumbsEl.appendChild(btn);
      thumbButtons.push(btn);
    });

    function pad2(n) {
      return n < 10 ? "0" + n : String(n);
    }

    function syncChrome() {
      var slide = slides[current];
      var total = slides.length;

      tagEl.textContent = slide.tag;
      indexEl.textContent = pad2(current + 1) + " / " + pad2(total);
      nameEl.textContent = slide.name;
      roleEl.textContent = slide.role;
      barFill.style.width = ((current + 1) / total) * 100 + "%";
      countEl.textContent = total + " 张海报 · " + pad2(current + 1) + " / " + pad2(total);

      thumbButtons.forEach(function (btn, i) {
        btn.setAttribute("aria-current", i === current ? "true" : "false");
      });

      // 循环浏览：不置灰，但用 aria 说明首尾衔接
      prevBtn.setAttribute("aria-label", "上一张（" + slides[(current - 1 + total) % total].name + "）");
      nextBtn.setAttribute("aria-label", "下一张（" + slides[(current + 1) % total].name + "）");

      if (slide.alt) imgEl.alt = slide.alt;
    }

    function loadImage(slide, direction) {
      clearTimeout(swapTimer);
      imgEl.classList.remove("is-loaded", "swap-in", "swap-back");

      // 记录这次请求的顺序，避免快速连按时旧图的回调覆盖新图
      var token = ++loadToken;

      function paint() {
        if (!isOpen || token !== loadToken) return;
        imgEl.style.objectPosition = slide.position;
        imgEl.src = slide.src;
        imgEl.alt = slide.alt;
        if (!prefersReducedMotion && direction) {
          imgEl.classList.add(direction > 0 ? "swap-in" : "swap-back");
          swapTimer = setTimeout(function () {
            imgEl.classList.remove("swap-in", "swap-back");
          }, 520);
        }
        // 等浏览器解码完再淡入，避免闪白
        if (imgEl.decode) {
          imgEl.decode().then(function () {
            if (token === loadToken) imgEl.classList.add("is-loaded");
          }).catch(function () {
            if (token === loadToken) imgEl.classList.add("is-loaded");
          });
        } else {
          imgEl.classList.add("is-loaded");
        }
      }

      slide.cache = slide.cache || new Image();
      if (slide.cache.complete && slide.cache.naturalWidth > 0) {
        paint();
        return;
      }
      slide.cache.onload = paint;
      slide.cache.onerror = paint;
      slide.cache.src = slide.src;
    }

    function show(index, direction) {
      var total = slides.length;
      current = ((index % total) + total) % total;
      var slide = slides[current];
      syncChrome();
      loadImage(slide, direction || 0);

      // 缩略图跟随滚动到可见区域（移动端横向滚动）
      var active = thumbButtons[current];
      if (active && thumbsEl.scrollWidth > thumbsEl.clientWidth + 2) {
        var target = active.offsetLeft - (thumbsEl.clientWidth - active.offsetWidth) / 2;
        if (thumbsEl.scrollTo) {
          thumbsEl.scrollTo({ left: Math.max(0, target), behavior: prefersReducedMotion ? "auto" : "smooth" });
        }
      }

      preloadNeighbours();
    }

    function next() { show(current + 1, 1); }
    function prev() { show(current - 1, -1); }

    function open(index) {
      if (isOpen) return;
      isOpen = true;
      lastFocused = document.activeElement;

      root.hidden = false;
      // 强制回流，保证过渡动画能够播放
      void root.offsetWidth;
      root.classList.add("is-open", "open");
      document.body.classList.add("lightbox-open");

      show(index, 0);

      // 焦点移入对话框，让键盘用户立即接管
      window.requestAnimationFrame(function () {
        var focusTarget = closeBtns[0] || root;
        if (focusTarget && focusTarget.focus) focusTarget.focus({ preventScroll: true });
      });
    }

    function close() {
      if (!isOpen) return;
      isOpen = false;
      root.classList.remove("is-open", "open");
      document.body.classList.remove("lightbox-open");

      var delay = prefersReducedMotion ? 0 : 360;
      window.setTimeout(function () {
        if (!isOpen) root.hidden = true;
      }, delay);

      if (lastFocused && lastFocused.focus) {
        lastFocused.focus({ preventScroll: true });
      }
    }

    /* -------- 事件绑定 -------- */
    cards.forEach(function (card, i) {
      card.addEventListener("click", function () {
        open(i);
      });
    });

    closeBtns.forEach(function (btn) {
      btn.addEventListener("click", close);
    });

    prevBtn.addEventListener("click", prev);
    nextBtn.addEventListener("click", next);

    // 键盘：ESC 关闭、左右切换、Home/End 跳转、Tab 焦点收拢在对话框内
    document.addEventListener("keydown", function (event) {
      if (!isOpen) return;

      if (event.key === "Tab") {
        var focusable = root.querySelectorAll(
          'button:not([disabled]):not([tabindex="-1"]), [href], [tabindex]:not([tabindex="-1"])'
        );
        if (!focusable.length) return;
        var first = focusable[0];
        var last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      switch (event.key) {
        case "Escape":
          event.preventDefault();
          close();
          break;
        case "ArrowLeft":
        case "Left":
          event.preventDefault();
          prev();
          break;
        case "ArrowRight":
        case "Right":
          event.preventDefault();
          next();
          break;
        case "Home":
          event.preventDefault();
          show(0, -1);
          break;
        case "End":
          event.preventDefault();
          show(slides.length - 1, 1);
          break;
        default:
          break;
      }
    });

    // 触屏滑动切换（只在图片舞台内响应，避免和缩略图横滚打架）
    var stage = root.querySelector(".lightbox-stage");
    var touchStartX = 0;
    var touchStartY = 0;
    var touchActive = false;

    if (stage) {
      stage.addEventListener("touchstart", function (event) {
        if (event.touches.length !== 1) return;
        touchStartX = event.touches[0].clientX;
        touchStartY = event.touches[0].clientY;
        touchActive = true;
      }, { passive: true });

      stage.addEventListener("touchend", function (event) {
        if (!touchActive) return;
        touchActive = false;
        var touch = event.changedTouches[0];
        if (!touch) return;
        var dx = touch.clientX - touchStartX;
        var dy = touch.clientY - touchStartY;
        // 横向位移足够大且明显大于纵向，才视为翻页手势
        if (Math.abs(dx) < 46 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        if (dx < 0) next(); else prev();
      }, { passive: true });
    }

    // 预加载邻居：翻页时两侧大图已经在缓存里，切换不会白屏
    function preloadNeighbours() {
      [-1, 1].forEach(function (offset) {
        var slide = slides[(current + offset + slides.length) % slides.length];
        if (!slide || slide.preload) return;
        slide.preload = new Image();
        slide.preload.decoding = "async";
        slide.preload.src = slide.src;
      });
    }

    // 窗口尺寸变化时保持图片按比例适配（CSS 已处理，这里仅做安全兜底）
    window.addEventListener("orientationchange", function () {
      if (isOpen) imgEl.style.objectFit = "contain";
    });
  }

  function init() {
    initReveals();
    initWall();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
