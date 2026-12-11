(() => {
  "use strict";

  const DEFAULT_HERO_STATE = Object.freeze({
    progress: 0,
    velocity: 0,
    direction: 1,
    isActive: false
  });

  const durations = Object.freeze({
    micro: 0.25,
    fast: 0.45,
    base: 0.62,
    hero: 0.78,
    staggerTight: 0.05,
    staggerBase: 0.08
  });

  const eases = Object.freeze({
    out: "power3.out",
    taut: "expo.out",
    soft: "power2.out",
    scrub: "none"
  });

  const breakpoints = Object.freeze({
    desktop: "(min-width: 761px)",
    mobile: "(max-width: 760px)",
    motionOK: "(prefers-reduced-motion: no-preference)",
    reducedMotion: "(prefers-reduced-motion: reduce)"
  });

  const gsapRef = typeof window !== "undefined" && window.gsap ? window.gsap : null;
  const stRef = typeof window !== "undefined" && window.ScrollTrigger ? window.ScrollTrigger : null;
  const hasGSAP = Boolean(gsapRef && stRef);

  if (hasGSAP) {
    gsapRef.registerPlugin(stRef);
    stRef.config({
      limitCallbacks: true,
      ignoreMobileResize: true
    });
  }

  let heroState = { ...DEFAULT_HERO_STATE };
  const heroSubscribers = new Set();

  function cloneHeroState() {
    return {
      progress: heroState.progress,
      velocity: heroState.velocity,
      direction: heroState.direction,
      isActive: heroState.isActive
    };
  }

  function publishHeroScroll(nextState) {
    if (!nextState || typeof nextState !== "object") return;
    const progress = Number.isFinite(nextState.progress)
      ? Math.min(1, Math.max(0, nextState.progress))
      : heroState.progress;
    const velocity = Number.isFinite(nextState.velocity) ? nextState.velocity : 0;
    const direction = nextState.direction === -1 ? -1 : 1;
    const isActive = Boolean(nextState.isActive);

    heroState = { progress, velocity, direction, isActive };
    const snapshot = cloneHeroState();
    heroSubscribers.forEach((subscriber) => {
      try {
        subscriber(snapshot);
      } catch (err) {
        console.error("[PortfolioMotion] Hero scroll subscriber error:", err);
      }
    });
  }

  function subscribeHeroScroll(fn) {
    if (typeof fn !== "function") {
      return () => {};
    }
    heroSubscribers.add(fn);
    try {
      fn(cloneHeroState());
    } catch (err) {
      console.error("[PortfolioMotion] Hero scroll initial callback error:", err);
    }
    return () => {
      heroSubscribers.delete(fn);
    };
  }

  function getHeroScroll() {
    return cloneHeroState();
  }

  if (!hasGSAP) {
    const fallbackApi = {
      hasGSAP: false,
      gsap: null,
      ScrollTrigger: null,
      durations,
      eases,
      breakpoints,
      get isInitialized() {
        return false;
      },
      register() {
        return fallbackApi;
      },
      init() {
        return fallbackApi;
      },
      refresh() {},
      completeRevealsUpTo() {},
      publishHeroScroll,
      subscribeHeroScroll,
      getHeroScroll,
      destroy() {
        document.documentElement.classList.remove("gsap-ready", "is-refreshing");
        publishHeroScroll(DEFAULT_HERO_STATE);
      },
      revert() {
        fallbackApi.destroy();
      }
    };
    window.PortfolioMotion = fallbackApi;
    return;
  }

  const registry = new Map();
  let anonCounter = 0;
  let initialized = false;
  let autoInitCancelled = false;
  let lifecycleToken = 0;

  let mm = null;
  let rootCtx = null;
  let activeMediaCtx = null;
  let activeCtxApi = null;

  let resizeTimer = null;
  let scrollIdleTimer = null;

  const trackedReveals = new Set();

  function resolveElements(triggerEl) {
    if (!triggerEl) return [];
    if (triggerEl instanceof Element) return [triggerEl];
    if (typeof triggerEl === "string") {
      const found = document.querySelector(triggerEl);
      return found ? [found] : [];
    }
    if (Array.isArray(triggerEl) || NodeList.prototype.isPrototypeOf(triggerEl)) {
      return Array.from(triggerEl).filter((item) => item instanceof Element);
    }
    return [];
  }

  function trackReveal(triggerEl, animationOrCompleteFn) {
    if (!animationOrCompleteFn) return;
    const isAnim = typeof animationOrCompleteFn.progress === "function";
    const isFn = typeof animationOrCompleteFn === "function";
    if (!isAnim && !isFn) return;

    const elements = resolveElements(triggerEl);
    if (elements.length === 0) return;

    elements.forEach((el) => {
      trackedReveals.add({
        el,
        target: animationOrCompleteFn,
        kind: isAnim ? "animation" : "callback",
        completed: false
      });
    });
  }

  function hasActiveOrScheduledTween(node) {
    if (!node) return false;
    if (typeof gsapRef.isTweening === "function" && gsapRef.isTweening(node)) return true;
    if (typeof gsapRef.getTweensOf === "function") {
      const tweens = gsapRef.getTweensOf(node);
      for (let i = 0; i < tweens.length; i += 1) {
        const tw = tweens[i];
        if (tw && typeof tw.paused === "function" && !tw.paused() && typeof tw.progress === "function" && tw.progress() < 1) {
          return true;
        }
      }
    }
    return false;
  }

  function isSubtreeTweening(el) {
    if (!el) return false;
    if (hasActiveOrScheduledTween(el)) return true;
    const descendants = el.querySelectorAll("*");
    for (let i = 0; i < descendants.length; i += 1) {
      if (hasActiveOrScheduledTween(descendants[i])) return true;
    }
    return false;
  }

  function isAnimRunningOrScheduled(anim) {
    if (!anim) return false;
    if (typeof anim.isActive === "function" && anim.isActive()) return true;
    if (
      gsapRef.globalTimeline &&
      typeof anim.startTime === "function" &&
      typeof anim.paused === "function" &&
      !anim.paused() &&
      anim.startTime() > gsapRef.globalTimeline.time()
    ) {
      return true;
    }
    return false;
  }

  function hasHiddenNode(el) {
    if (!el) return false;
    if (parseFloat(window.getComputedStyle(el).opacity) < 0.99) return true;
    const descendants = el.querySelectorAll("*");
    for (let i = 0; i < descendants.length; i += 1) {
      if (parseFloat(window.getComputedStyle(descendants[i]).opacity) < 0.99) {
        return true;
      }
    }
    return false;
  }

  function getHeaderOffset() {
    const header = document.querySelector(".site-header");
    return header ? header.offsetHeight || 76 : 76;
  }

  function completeRevealsUpTo(targetElOrScrollY, forceImmediate = true) {
    if (!initialized) return;
    if (activeCtxApi && activeCtxApi.reduceMotion) return;

    const docEl = document.documentElement;
    const vh = window.innerHeight || docEl.clientHeight || 0;
    const docHeight = Math.max(docEl.scrollHeight, document.body ? document.body.scrollHeight : 0);
    const maxScrollY = Math.max(0, docHeight - vh);
    const currentScrollY = window.scrollY || window.pageYOffset || 0;

    let cutoffDocY = 0;
    let atBottom = currentScrollY >= maxScrollY - 2;

    if (targetElOrScrollY instanceof Element) {
      const rect = targetElOrScrollY.getBoundingClientRect();
      const targetTopDoc = rect.top + currentScrollY;
      const targetBottomDoc = rect.bottom + currentScrollY;
      const destScrollY = Math.min(maxScrollY, Math.max(0, targetTopDoc - getHeaderOffset()));
      const destReachesBottom = destScrollY >= maxScrollY - 2;
      const destViewportLimit = destReachesBottom ? docHeight : destScrollY + vh * 0.9;
      cutoffDocY = Math.max(targetBottomDoc, destViewportLimit, currentScrollY + vh * 0.85);
      if (destReachesBottom) atBottom = true;
    } else {
      const baseScrollY = typeof targetElOrScrollY === "number" && Number.isFinite(targetElOrScrollY)
        ? Math.max(0, targetElOrScrollY)
        : currentScrollY;
      if (baseScrollY >= maxScrollY - 2) atBottom = true;
      cutoffDocY = atBottom
        ? docHeight
        : baseScrollY + (forceImmediate ? vh : vh * 0.84);
    }

    // 1. Advance tracked animations first
    trackedReveals.forEach((entry) => {
      if (entry.kind !== "animation") return;
      if (!entry.el || !entry.el.isConnected) return;

      const rect = entry.el.getBoundingClientRect();
      const elTopDoc = rect.top + currentScrollY;
      const elBottomDoc = rect.bottom + currentScrollY;
      if (elTopDoc > cutoffDocY) return;

      const anim = entry.target;
      if (typeof anim.progress !== "function") return;
      if (anim.progress() >= 1) {
        entry.completed = true;
        return;
      }

      const isRunning = isAnimRunningOrScheduled(anim);
      const scrolledPastAbove = elBottomDoc <= currentScrollY;

      if (forceImmediate || scrolledPastAbove || !isRunning) {
        anim.progress(1);
        entry.completed = true;
      }
    });

    // 2. Advance non-scrubbed ScrollTriggers whose trigger threshold is at/above cutoff
    stRef.getAll().forEach((st) => {
      if (!st || (st.vars && st.vars.scrub)) return;
      const anim = st.animation;
      if (!anim || typeof anim.progress !== "function" || anim.progress() >= 1) return;

      let shouldComplete = false;
      let scrolledPastAbove = false;

      if (st.trigger instanceof Element && st.trigger.isConnected) {
        const rect = st.trigger.getBoundingClientRect();
        const triggerTopDoc = rect.top + currentScrollY;
        scrolledPastAbove = rect.bottom <= 0;
        if (forceImmediate) {
          shouldComplete = triggerTopDoc <= cutoffDocY;
        } else {
          shouldComplete = atBottom || currentScrollY >= st.start || scrolledPastAbove;
        }
      } else if (!forceImmediate && Number.isFinite(st.start)) {
        shouldComplete = currentScrollY >= st.start;
      }

      if (!shouldComplete) return;
      const isRunning = isAnimRunningOrScheduled(anim);
      if (forceImmediate || scrolledPastAbove || !isRunning) {
        anim.progress(1);
      }
    });

    // 3. Run tracked fallback callbacks (e.g. ScrollTrigger.batch per-card guarantees)
    trackedReveals.forEach((entry) => {
      if (entry.kind !== "callback" || entry.completed) return;
      if (!entry.el || !entry.el.isConnected) return;

      const rect = entry.el.getBoundingClientRect();
      const elTopDoc = rect.top + currentScrollY;
      const elBottomDoc = rect.bottom + currentScrollY;
      if (elTopDoc > cutoffDocY) return;

      const scrolledPastAbove = elBottomDoc <= currentScrollY;

      if (forceImmediate) {
        entry.target();
        entry.completed = true;
        return;
      }

      if (isSubtreeTweening(entry.el)) return;

      if (scrolledPastAbove || (atBottom && hasHiddenNode(entry.el)) || (elTopDoc <= currentScrollY + vh * 0.8 && hasHiddenNode(entry.el))) {
        entry.target();
        entry.completed = true;
      }
    });
  }

  function resolveHashTarget(hashOrHref) {
    if (typeof hashOrHref !== "string" || !hashOrHref.startsWith("#")) return null;
    const id = hashOrHref.slice(1);
    if (!id) return null;
    let decodedId = id;
    try {
      decodedId = decodeURIComponent(id);
    } catch (_) {
      decodedId = id;
    }
    const target = decodedId ? document.getElementById(decodedId) : null;
    return target || null;
  }

  function onRefreshInit() {
    document.documentElement.classList.add("is-refreshing");
  }

  function onRefreshDone() {
    document.documentElement.classList.remove("is-refreshing");
  }

  function refresh() {
    if (!initialized) return;
    const root = document.documentElement;
    root.classList.add("is-refreshing");
    try {
      stRef.refresh();
    } finally {
      root.classList.remove("is-refreshing");
    }
  }

  function onWindowLoad() {
    if (!initialized) return;
    refresh();
    const hashTarget = resolveHashTarget(window.location.hash);
    if (hashTarget) {
      completeRevealsUpTo(hashTarget, true);
    }
  }

  function onResize() {
    if (!initialized) return;
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      if (initialized) refresh();
    }, 150);
  }

  function onHashChange() {
    if (!initialized) return;
    const target = resolveHashTarget(window.location.hash);
    if (!target) return;
    completeRevealsUpTo(target, true);
  }

  function onDocumentClick(event) {
    if (!initialized || event.defaultPrevented) return;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const origin = event.target && typeof event.target.closest === "function" ? event.target : null;
    if (!origin) return;
    const anchor = origin.closest('a[href^="#"]');
    if (!anchor) return;
    const href = anchor.getAttribute("href") || "";
    const id = href.slice(1);
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    completeRevealsUpTo(target, true);
  }

  function scheduleScrollIdleCheck(delayMs = 140) {
    if (!initialized) return;
    if (scrollIdleTimer) clearTimeout(scrollIdleTimer);
    scrollIdleTimer = setTimeout(() => {
      scrollIdleTimer = null;
      if (initialized) {
        completeRevealsUpTo(window.scrollY, false);
      }
    }, delayMs);
  }

  function onScrollPassive() {
    scheduleScrollIdleCheck(140);
  }

  function onScrollEnd() {
    scheduleScrollIdleCheck(110);
  }

  function runRegisteredModule(setupFn, ctxApi) {
    try {
      setupFn(ctxApi);
    } catch (err) {
      console.error("[PortfolioMotion] Registered module error:", err);
    }
  }

  function register(nameOrFn, maybeFn) {
    let key = null;
    let setupFn = null;

    if (typeof nameOrFn === "function") {
      anonCounter += 1;
      key = `anon_${anonCounter}`;
      setupFn = nameOrFn;
    } else if (typeof nameOrFn === "string" && typeof maybeFn === "function") {
      key = nameOrFn;
      setupFn = maybeFn;
    } else {
      return PortfolioMotion;
    }

    registry.set(key, setupFn);

    if (initialized && activeMediaCtx && activeCtxApi) {
      activeMediaCtx.add(() => {
        runRegisteredModule(setupFn, activeCtxApi);
      });
      refresh();
    }

    return PortfolioMotion;
  }

  function init() {
    if (initialized) return PortfolioMotion;
    initialized = true;
    autoInitCancelled = false;
    lifecycleToken += 1;
    const currentToken = lifecycleToken;

    document.documentElement.classList.add("gsap-ready");

    stRef.addEventListener("refreshInit", onRefreshInit);
    stRef.addEventListener("refresh", onRefreshDone);

    rootCtx = gsapRef.context(() => {}, document);
    mm = gsapRef.matchMedia(document);

    mm.add(
      {
        all: "all",
        isDesktop: breakpoints.desktop,
        isMobile: breakpoints.mobile,
        reduceMotion: breakpoints.reducedMotion,
        motionOK: breakpoints.motionOK
      },
      (mediaCtx) => {
        trackedReveals.clear();
        const cond = mediaCtx.conditions || {};
        const isMobile = Boolean(cond.isMobile);
        const isDesktop = Boolean(cond.isDesktop || !isMobile);
        const reduceMotion = Boolean(cond.reduceMotion);

        const ctxApi = {
          gsap: gsapRef,
          ScrollTrigger: stRef,
          durations,
          eases,
          breakpoints,
          isDesktop,
          isMobile,
          reduceMotion,
          trackReveal,
          publishHeroScroll,
          completeRevealsUpTo: (target) => completeRevealsUpTo(target, true)
        };

        activeMediaCtx = mediaCtx;
        activeCtxApi = ctxApi;

        if (reduceMotion) {
          publishHeroScroll(DEFAULT_HERO_STATE);
          registry.forEach((setupFn) => {
            runRegisteredModule(setupFn, ctxApi);
          });
        } else {
          const homeEl = document.getElementById("home");
          if (homeEl) {
            const heroST = stRef.create({
              trigger: homeEl,
              start: "top top",
              end: "bottom top",
              onUpdate(self) {
                publishHeroScroll({
                  progress: self.progress,
                  velocity: self.getVelocity(),
                  direction: self.direction || 1,
                  isActive: self.isActive
                });
              },
              onRefresh(self) {
                publishHeroScroll({
                  progress: self.progress,
                  velocity: 0,
                  direction: self.direction || 1,
                  isActive: self.isActive
                });
              }
            });
            publishHeroScroll({
              progress: heroST.progress,
              velocity: 0,
              direction: heroST.direction || 1,
              isActive: heroST.isActive
            });
          } else {
            publishHeroScroll(DEFAULT_HERO_STATE);
          }

          registry.forEach((setupFn) => {
            runRegisteredModule(setupFn, ctxApi);
          });
        }

        return () => {
          trackedReveals.clear();
          if (activeMediaCtx === mediaCtx) {
            activeMediaCtx = null;
            activeCtxApi = null;
          }
        };
      }
    );

    window.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("hashchange", onHashChange);
    window.addEventListener("scroll", onScrollPassive, { passive: true });
    window.addEventListener("scrollend", onScrollEnd, { passive: true });
    document.addEventListener("click", onDocumentClick);

    if (document.readyState !== "complete") {
      window.addEventListener("load", onWindowLoad, { once: true });
    }

    if (document.fonts && document.fonts.ready && typeof document.fonts.ready.then === "function") {
      document.fonts.ready
        .then(() => {
          if (initialized && currentToken === lifecycleToken) {
            refresh();
          }
        })
        .catch(() => {});
    }

    refresh();

    const initialHashTarget = resolveHashTarget(window.location.hash);
    if (initialHashTarget) {
      completeRevealsUpTo(initialHashTarget, true);
      requestAnimationFrame(() => {
        if (initialized && currentToken === lifecycleToken) {
          completeRevealsUpTo(initialHashTarget, true);
        }
      });
    } else if ((window.scrollY || window.pageYOffset || 0) > 40) {
      requestAnimationFrame(() => {
        if (initialized && currentToken === lifecycleToken) {
          completeRevealsUpTo(window.scrollY, false);
        }
      });
    }

    return PortfolioMotion;
  }

  function onAutoInit() {
    if (!autoInitCancelled && !initialized) {
      init();
    }
  }

  function destroy() {
    autoInitCancelled = true;
    lifecycleToken += 1;

    window.removeEventListener("DOMContentLoaded", onAutoInit);
    window.removeEventListener("load", onWindowLoad);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("hashchange", onHashChange);
    window.removeEventListener("scroll", onScrollPassive);
    window.removeEventListener("scrollend", onScrollEnd);
    document.removeEventListener("click", onDocumentClick);

    if (resizeTimer) {
      clearTimeout(resizeTimer);
      resizeTimer = null;
    }
    if (scrollIdleTimer) {
      clearTimeout(scrollIdleTimer);
      scrollIdleTimer = null;
    }

    trackedReveals.clear();
    activeMediaCtx = null;
    activeCtxApi = null;

    if (mm) {
      mm.revert();
      mm = null;
    }
    if (rootCtx) {
      rootCtx.revert();
      rootCtx = null;
    }

    stRef.getAll().forEach((st) => st.kill(true));
    stRef.removeEventListener("refreshInit", onRefreshInit);
    stRef.removeEventListener("refresh", onRefreshDone);

    document.documentElement.classList.remove("gsap-ready", "is-refreshing");
    publishHeroScroll(DEFAULT_HERO_STATE);
    initialized = false;
  }

  const PortfolioMotion = {
    hasGSAP: true,
    gsap: gsapRef,
    ScrollTrigger: stRef,
    durations,
    eases,
    breakpoints,
    get isInitialized() {
      return initialized;
    },
    register,
    init,
    refresh,
    completeRevealsUpTo: (target) => completeRevealsUpTo(target, true),
    publishHeroScroll,
    subscribeHeroScroll,
    getHeroScroll,
    destroy,
    revert: destroy
  };

  window.PortfolioMotion = PortfolioMotion;

  if (document.readyState !== "complete") {
    window.addEventListener("DOMContentLoaded", onAutoInit, { once: true });
  } else {
    queueMicrotask(onAutoInit);
  }
})();
