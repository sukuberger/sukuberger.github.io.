// Interactive components: project explorer, tab panels (academic profile),
// BibTeX copy buttons, and the contact composer. Plain JavaScript, no dependencies.
// Scroll-reveal animation for these sections lives in motion-sections.js with the rest.
(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* Opening a project or switching a tab changes the page height, which moves every section
     below it. ScrollTrigger measured those positions at load, so once the change has settled we
     ask motion-core.js to re-measure, then finish any reveal that is already on screen so
     nothing flashes or stays hidden. */
  let relayoutTimer = 0;
  function relayout() {
    window.clearTimeout(relayoutTimer);
    relayoutTimer = window.setTimeout(() => {
      const motion = window.PortfolioMotion;
      if (!motion || !motion.isInitialized) return;
      motion.refresh();
      motion.completeRevealsUpTo(window.scrollY);
    }, reducedMotion.matches ? 50 : 460);
  }

  /* Clipboard with a fallback for pages opened from disk or older browsers. */
  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      /* fall through to the legacy path */
    }
    const previous = document.activeElement;
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.setAttribute("readonly", "");
    helper.style.cssText = "position:fixed;top:0;left:-9999px;opacity:0";
    document.body.appendChild(helper);
    helper.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch (_) {
      copied = false;
    }
    helper.remove();
    if (previous && typeof previous.focus === "function") previous.focus({ preventScroll: true });
    return copied;
  }

  /* ------------------------------------------------------------------ Tabs */
  /* Used by .profile-tabs. Arrow keys, Home and End move between tabs and
     select them (automatic activation), following the WAI-ARIA tabs pattern. */
  function initTabs(root) {
    const list = $('[role="tablist"]', root);
    if (!list) return;
    const tabs = $$('[role="tab"]', list);
    const panels = tabs.map((tab) => document.getElementById(tab.getAttribute("aria-controls")));
    if (!tabs.length || panels.some((panel) => !panel)) return;

    let current = Math.max(0, tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true"));

    // Keep the selected tab visible when the tab row scrolls sideways on narrow screens.
    function centerInView(tab, smooth) {
      if (list.scrollWidth <= list.clientWidth + 1) return;
      const left = tab.offsetLeft - (list.clientWidth - tab.offsetWidth) / 2;
      list.scrollTo({ left: Math.max(0, left), behavior: smooth && !reducedMotion.matches ? "smooth" : "auto" });
    }

    function select(index, { focus = false, user = true } = {}) {
      tabs.forEach((tab, i) => {
        const on = i === index;
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        panels[i].hidden = !on;
      });
      current = index;
      if (focus) tabs[index].focus({ preventScroll: true });
      centerInView(tabs[index], user);
      if (user) {
        root.classList.add("has-switched"); // enables the panel fade, only after a person switches
        relayout();
      }
    }

    tabs.forEach((tab, i) => tab.addEventListener("click", () => select(i)));
    list.addEventListener("keydown", (event) => {
      let next = null;
      if (event.key === "ArrowRight") next = (current + 1) % tabs.length;
      else if (event.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = tabs.length - 1;
      if (next === null) return;
      event.preventDefault();
      select(next, { focus: true });
    });

    select(current, { user: false });
  }

  /* ------------------------------------------------------------------ Projects */
  function initProjects() {
    const section = $("#projects");
    if (!section) return;
    const items = $$(".project", section);
    const chips = $$(".chip[data-filter]", section);
    const countEl = $("#projectCount", section);
    const emptyEl = $(".project-empty", section);
    const tagsOf = (item) => (item.dataset.tags || "").split(/\s+/).filter(Boolean);
    const plural = (n) => `${n} ${n === 1 ? "project" : "projects"}`;

    function setOpen(item, open) {
      const toggle = $(".project-toggle", item);
      const panel = $(".project-panel", item);
      item.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
      panel.inert = !open; // collapsed links must not be reachable by keyboard
    }

    // The HTML marks any project that should start open with the is-open class.
    items.forEach((item) => setOpen(item, item.classList.contains("is-open")));

    // Live counts on the chips, so every filter promises what it will show.
    chips.forEach((chip) => {
      const filter = chip.dataset.filter;
      const n = filter === "all" ? items.length : items.filter((item) => tagsOf(item).includes(filter)).length;
      const badge = document.createElement("span");
      badge.className = "chip-n";
      badge.setAttribute("aria-hidden", "true");
      badge.textContent = String(n);
      chip.append(badge);
    });

    function applyFilter(filter) {
      const visible = [];
      items.forEach((item) => {
        const match = filter === "all" || tagsOf(item).includes(filter);
        item.hidden = !match;
        if (match) visible.push(item);
      });
      chips.forEach((chip) => {
        const on = chip.dataset.filter === filter;
        chip.classList.toggle("is-active", on);
        chip.setAttribute("aria-pressed", String(on));
      });
      countEl.textContent =
        filter === "all" ? `Showing all ${plural(visible.length)}` : `Showing ${visible.length} of ${plural(items.length)}`;
      if (emptyEl) emptyEl.hidden = visible.length > 0;

      // A short staggered entrance tells people the list just changed.
      if (!reducedMotion.matches && typeof Element.prototype.animate === "function") {
        visible.forEach((item, i) =>
          item.animate(
            [{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }],
            { duration: 320, delay: i * 45, easing: "cubic-bezier(.2,.7,.2,1)", fill: "backwards" }
          )
        );
      }
      relayout();
    }

    section.addEventListener("click", (event) => {
      const toggle = event.target.closest(".project-toggle");
      if (toggle) {
        const item = toggle.closest(".project");
        setOpen(item, !item.classList.contains("is-open"));
        relayout();
        return;
      }
      const filterEl = event.target.closest("[data-filter]");
      if (filterEl) applyFilter(filterEl.dataset.filter);
    });
  }

  /* ------------------------------------------------------------------ BibTeX buttons */
  function initBibtex() {
    $$("[data-copy-bibtex]").forEach((button) => {
      const entry = button.closest(".entry");
      const source = entry && $(".bibtex", entry);
      const status = entry && $(".copy-status", entry);
      if (!source || !status) return;
      let timer = 0;
      button.addEventListener("click", async () => {
        const ok = await copyText(source.textContent.trim());
        status.textContent = ok ? "Copied" : "Copy failed";
        window.clearTimeout(timer);
        timer = window.setTimeout(() => (status.textContent = ""), 2200);
      });
    });
  }

  /* ------------------------------------------------------------------ Contact composer */
  function initComposer() {
    const form = $("#composer");
    if (!form) return;

    const emailLink = $("#contactEmail");
    const address = emailLink
      ? (emailLink.getAttribute("href") || "").replace(/^mailto:/i, "").split("?")[0].trim()
      : "";
    const topics = $$('input[name="topic"]', form);
    const nameEl = $("#cName", form);
    const messageEl = $("#cMessage", form);
    const countEl = $("#cCount", form);
    const errorEl = $("#cError", form);
    const statusEl = $("#cStatus", form);
    const copyBtn = $("#cCopy", form);
    const limit = Number(messageEl.getAttribute("maxlength")) || 1000;

    const currentTopic = () => topics.find((input) => input.checked) || topics[0];
    const setStatus = (text) => (statusEl.textContent = text);

    function syncPlaceholder() {
      const hint = currentTopic().dataset.placeholder;
      if (hint) messageEl.placeholder = hint;
    }

    function syncCount() {
      countEl.textContent = `${messageEl.value.length} / ${limit}`;
    }

    function draft() {
      const subject = `Portfolio message: ${currentTopic().value}`;
      const message = messageEl.value.trim();
      const name = nameEl.value.trim();
      return { subject, body: name ? `${message}\n\n${name}` : message };
    }

    function validate() {
      const empty = messageEl.value.trim().length === 0;
      messageEl.setAttribute("aria-invalid", String(empty));
      errorEl.textContent = empty ? "Write a few words first, so there is something to send." : "";
      if (empty) messageEl.focus();
      return !empty;
    }

    topics.forEach((input) => input.addEventListener("change", syncPlaceholder));
    messageEl.addEventListener("input", () => {
      syncCount();
      if (messageEl.getAttribute("aria-invalid") === "true" && messageEl.value.trim()) {
        messageEl.setAttribute("aria-invalid", "false");
        errorEl.textContent = "";
      }
      setStatus("");
    });
    nameEl.addEventListener("input", () => setStatus(""));

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!validate()) return;
      if (!address) {
        setStatus("Add your email address to the contact button above, and this form will use it.");
        return;
      }
      const { subject, body } = draft();
      setStatus("Opening your email app. If nothing happens, choose Copy message and paste it into your email.");
      window.location.href = `mailto:${address}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    });

    copyBtn.addEventListener("click", async () => {
      if (!validate()) return;
      const { subject, body } = draft();
      const text = `To: ${address}\nSubject: ${subject}\n\n${body}`;
      const ok = await copyText(text);
      setStatus(ok ? "Copied. Paste it into your email app." : "Could not copy automatically. Select the text and copy it by hand.");
    });

    syncPlaceholder();
    syncCount();
  }

  $$("[data-tabs]").forEach(initTabs);
  initProjects();
  initBibtex();
  initComposer();
})();
