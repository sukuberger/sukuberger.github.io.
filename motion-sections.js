(function () {
  "use strict";

  const motion = window.PortfolioMotion;
  if (!motion || typeof motion.register !== "function") return;

  motion.register("sections", function setupSections(api) {
    if (!api || api.reduceMotion || !api.gsap || !api.ScrollTrigger) return;

    const gsap = api.gsap;
    const ScrollTrigger = api.ScrollTrigger;
    const durations = api.durations || {};
    const eases = api.eases || {};
    const isDesktop = Boolean(api.isDesktop);

    const easeOut = eases.out || "power3.out";
    const easeTaut = eases.taut || "expo.out";
    const easeSoft = eases.soft || "power2.out";
    const easeScrub = eases.scrub || "none";

    const durFast = durations.fast || 0.45;
    const durBase = durations.base || 0.62;
    const durHero = durations.hero || 0.78;

    // Child context automatically links into motion-core.js's active matchMedia/context
    // so asynchronous ScrollTrigger.batch onEnter tweens also revert cleanly on destroy().
    const localCtx = gsap.context(function () {});

    function trackReveal(triggerEl, animOrFn) {
      if (triggerEl && animOrFn && typeof api.trackReveal === "function") {
        api.trackReveal(triggerEl, animOrFn);
      }
    }

    function createClampedReveal(triggerEl, targets, options) {
      if (!triggerEl || !targets || !targets.length) return null;
      const opts = options || {};
      const triggerConfig = {
        trigger: triggerEl,
        start: opts.start || "clamp(top 84%)",
        toggleActions: "play none none none",
        fastScrollEnd: true,
      };
      if (opts.end) {
        triggerConfig.end = opts.end;
      }

      const tl = gsap.timeline({
        scrollTrigger: triggerConfig,
      });

      tl.fromTo(
        targets,
        {
          opacity: 0,
          y: opts.y != null ? opts.y : 18,
        },
        {
          opacity: 1,
          y: 0,
          duration: opts.duration || durBase,
          ease: opts.ease || easeOut,
          stagger: opts.stagger != null ? opts.stagger : 0.07,
          clearProps: opts.clearProps || "transform",
        }
      );

      trackReveal(triggerEl, tl);
      return tl;
    }

    // -------------------------------------------------------------------------
    // 1. Header & Hero Above-the-Fold Load Choreography
    // -------------------------------------------------------------------------
    const homeEl = document.getElementById("home");
    const brandEl = document.querySelector(".site-header .brand");
    const navControls = isDesktop
      ? gsap.utils.toArray(".site-header .nav-links > a")
      : gsap.utils.toArray("#menuToggle");
    const headerTargets = (brandEl ? [brandEl] : []).concat(navControls);

    const heroCopyEl = document.querySelector("#home .hero-copy");
    const heroCopyTargets = gsap.utils.toArray(
      "#home .hero-copy > .eyebrow, #home .hero-copy > h1, #home .hero-copy > .intro, #home .hero-copy > .hero-actions, #home .hero-copy .quick-facts > div"
    );
    const holoPanel = document.getElementById("neuralHologram");

    if (headerTargets.length || heroCopyTargets.length || holoPanel) {
      const loadTl = gsap.timeline();

      // Never tween .site-header or .nav so mobile .nav-links containing block stays intact
      if (headerTargets.length) {
        loadTl.fromTo(
          headerTargets,
          { opacity: 0, y: -8 },
          {
            opacity: 1,
            y: 0,
            duration: durFast,
            ease: easeSoft,
            stagger: 0.04,
            clearProps: "transform,opacity",
          },
          0
        );
      }

      if (heroCopyTargets.length) {
        loadTl.fromTo(
          heroCopyTargets,
          { opacity: 0, y: 18 },
          {
            opacity: 1,
            y: 0,
            duration: 0.72,
            ease: easeTaut,
            stagger: 0.07,
            clearProps: "transform",
          },
          0.06
        );
      }

      // Outer #neuralHologram container only; never touch canvas, .holo-chip, or .holo-fire
      if (holoPanel) {
        loadTl.fromTo(
          holoPanel,
          { opacity: 0, scale: 0.975 },
          {
            opacity: 1,
            scale: 1,
            duration: durHero,
            ease: easeOut,
            clearProps: "scale",
            overwrite: "auto",
          },
          0.12
        );
      }

      if (homeEl) {
        trackReveal(homeEl, loadTl);
      }
    }

    // -------------------------------------------------------------------------
    // 2. Hero & Editorial Scrubbed Depth (GPU y only, ease: "none", scrub: true)
    // -------------------------------------------------------------------------
    if (homeEl && ((isDesktop && heroCopyEl) || holoPanel)) {
      const heroScrubTl = gsap.timeline({
        defaults: { ease: easeScrub },
        scrollTrigger: {
          trigger: homeEl,
          start: "top top",
          end: "bottom top",
          scrub: true,
        },
      });

      if (isDesktop && heroCopyEl) {
        heroScrubTl.fromTo(
          heroCopyEl,
          { y: 0 },
          { y: -16, immediateRender: false, overwrite: "auto" },
          0
        );
      }

      if (holoPanel) {
        heroScrubTl.fromTo(
          holoPanel,
          { y: 0 },
          {
            y: isDesktop ? 24 : 10,
            immediateRender: false,
            overwrite: "auto",
          },
          0
        );
      }
    }

    // -------------------------------------------------------------------------
    // 2b. Scroll-Scrubbed Gradient Windows (#about, #projects)
    // -------------------------------------------------------------------------
    gsap.utils.toArray(".scroll-grad-bg.scroll-grad-light").forEach(function (bgEl) {
      const sectionEl = bgEl.closest("section");
      if (!sectionEl || sectionEl.id === "contact") return;

      gsap.fromTo(
        bgEl,
        { yPercent: -10, xPercent: 0 },
        {
          yPercent: 10,
          xPercent: 0,
          ease: easeScrub,
          overwrite: "auto",
          scrollTrigger: {
            trigger: sectionEl,
            start: "top bottom",
            end: "bottom top",
            scrub: true,
          },
        }
      );
    });

    // -------------------------------------------------------------------------
    // 3. #about Reveal & Desktop Editorial Column Depth
    // -------------------------------------------------------------------------
    const aboutEl = document.getElementById("about");
    if (aboutEl) {
      const aboutTargets = gsap.utils.toArray(
        "#about .eyebrow, #about h2, #about .section-body > *"
      );
      createClampedReveal(aboutEl, aboutTargets, {
        start: "clamp(top 84%)",
        end: "bottom 20%",
        y: 18,
        duration: durBase,
        ease: easeOut,
        stagger: 0.07,
      });

      if (isDesktop) {
        const aboutLeftCol = aboutEl.querySelector(
          ".section-grid > div:first-child"
        );
        if (aboutLeftCol) {
          gsap.fromTo(
            aboutLeftCol,
            { y: 10 },
            {
              y: -10,
              ease: easeScrub,
              overwrite: "auto",
              scrollTrigger: {
                trigger: aboutEl,
                start: "top bottom",
                end: "bottom top",
                scrub: true,
              },
            }
          );
        }
      }
    }

    // -------------------------------------------------------------------------
    // 4. #research Header/Grid Frame Reveal & ScrollTrigger.batch Card Children
    // -------------------------------------------------------------------------
    const researchEl = document.getElementById("research");
    if (researchEl) {
      const researchHeaderTargets = gsap.utils.toArray(
        "#research > .eyebrow, #research > h2, #research .interest-grid"
      );
      createClampedReveal(researchEl, researchHeaderTargets, {
        start: "clamp(top 84%)",
        end: "bottom 20%",
        y: 16,
        duration: durBase,
        ease: easeOut,
        stagger: 0.07,
      });

      const interestCards = gsap.utils.toArray("#research .interest-card");
      if (interestCards.length) {
        const cardTweens = new WeakMap();

        // Animate ONLY inner children (.number, h3, p) so .interest-grid 1px hairlines never split
        interestCards.forEach(function (card) {
          const children = card.querySelectorAll(".number, h3, p");
          if (!children.length) return;

          gsap.set(children, { opacity: 0, y: 14 });

          trackReveal(card, function settleCardChildren() {
            const activeTween = cardTweens.get(card);
            if (activeTween) {
              activeTween.progress(1);
            }
            gsap.set(children, {
              opacity: 1,
              y: 0,
              clearProps: "transform",
            });
          });
        });

        ScrollTrigger.batch(interestCards, {
          start: "clamp(top 88%)",
          once: true,
          fastScrollEnd: true,
          interval: 0.08,
          batchMax: isDesktop ? 2 : 1,
          onEnter: function (batch) {
            localCtx.add(function () {
              batch.forEach(function (card, index) {
                const children = card.querySelectorAll(".number, h3, p");
                if (!children.length) return;

                const tween = gsap.to(children, {
                  opacity: 1,
                  y: 0,
                  duration: 0.55,
                  ease: easeOut,
                  stagger: 0.04,
                  delay: index * 0.08,
                  clearProps: "transform",
                  overwrite: "auto",
                });

                cardTweens.set(card, tween);
                trackReveal(card, tween);
              });
            });
          },
        });
      }
    }

    // -------------------------------------------------------------------------
    // 4b. #projects Reveal (heading, filter toolbar, project list)
    // -------------------------------------------------------------------------
    const projectsEl = document.getElementById("projects");
    if (projectsEl) {
      const projectsTargets = gsap.utils.toArray(
        "#projects .eyebrow, #projects h2, #projects .project-toolbar, #projects .project-list"
      );
      createClampedReveal(projectsEl, projectsTargets, {
        start: "clamp(top 84%)",
        end: "bottom 20%",
        y: 16,
        duration: durBase,
        ease: easeOut,
        stagger: 0.07,
      });
    }

    // -------------------------------------------------------------------------
    // 5. #updates Reveal & Desktop Editorial Column Depth
    // -------------------------------------------------------------------------
    const updatesEl = document.getElementById("updates");
    if (updatesEl) {
      const updatesTargets = gsap.utils.toArray(
        "#updates .eyebrow, #updates h2, #updates .section-body > *, #updates .profile-tabs"
      );
      createClampedReveal(updatesEl, updatesTargets, {
        start: "clamp(top 84%)",
        end: "bottom 20%",
        y: 18,
        duration: durBase,
        ease: easeOut,
        stagger: 0.07,
      });

      if (isDesktop) {
        const updatesLeftCol = updatesEl.querySelector(
          ".section-grid > div:first-child"
        );
        if (updatesLeftCol) {
          gsap.fromTo(
            updatesLeftCol,
            { y: 10 },
            {
              y: -10,
              ease: easeScrub,
              overwrite: "auto",
              scrollTrigger: {
                trigger: updatesEl,
                start: "top bottom",
                end: "bottom top",
                scrub: true,
              },
            }
          );
        }
      }
    }

    // -------------------------------------------------------------------------
    // 5b. #contact 3D Space Starfield Parallax (text/card kept 100% static)
    // -------------------------------------------------------------------------
    const contactEl = document.getElementById("contact");
    if (contactEl) {
      const contactStarsFar = contactEl.querySelector(".contact-stars-far");
      const contactStarsNear = contactEl.querySelector(".contact-stars-near");

      if (contactStarsFar) {
        gsap.fromTo(
          contactStarsFar,
          { yPercent: -8 },
          {
            yPercent: 8,
            ease: easeScrub,
            overwrite: "auto",
            scrollTrigger: {
              trigger: contactEl,
              start: "top bottom",
              end: "bottom top",
              scrub: true,
            },
          }
        );
      }

      if (contactStarsNear) {
        gsap.fromTo(
          contactStarsNear,
          { yPercent: -20 },
          {
            yPercent: 20,
            ease: easeScrub,
            overwrite: "auto",
            scrollTrigger: {
              trigger: contactEl,
              start: "top bottom",
              end: "bottom top",
              scrub: true,
            },
          }
        );
      }
    }

    // -------------------------------------------------------------------------
    // 6. .footer Clamped Bottom Reveal & 3D Space Parallax Depth
    // -------------------------------------------------------------------------
    const footerEl = document.querySelector(".footer");
    if (footerEl) {
      const footerTargets = gsap.utils.toArray(".footer .container");
      createClampedReveal(footerEl, footerTargets, {
        start: "clamp(top 96%)",
        y: 10,
        duration: durFast,
        ease: easeSoft,
        stagger: 0,
      });

      const footerStarsFar = footerEl.querySelector(".footer-stars-far");
      const footerStarsNear = footerEl.querySelector(".footer-stars-near");
      const footerHorizon = footerEl.querySelector(".footer-horizon");
      const footerGridWrap = footerEl.querySelector(".footer-grid-wrap");

      if (footerStarsFar) {
        gsap.fromTo(
          footerStarsFar,
          { yPercent: -8 },
          {
            yPercent: 8,
            ease: easeScrub,
            overwrite: "auto",
            scrollTrigger: {
              trigger: footerEl,
              start: "top bottom",
              end: "bottom bottom",
              scrub: true,
            },
          }
        );
      }

      if (footerStarsNear) {
        gsap.fromTo(
          footerStarsNear,
          { yPercent: -20 },
          {
            yPercent: 20,
            ease: easeScrub,
            overwrite: "auto",
            scrollTrigger: {
              trigger: footerEl,
              start: "top bottom",
              end: "bottom bottom",
              scrub: true,
            },
          }
        );
      }

      if (footerHorizon) {
        gsap.fromTo(
          footerHorizon,
          { yPercent: -12, scale: 0.94 },
          {
            yPercent: 8,
            scale: 1.06,
            ease: easeScrub,
            overwrite: "auto",
            scrollTrigger: {
              trigger: footerEl,
              start: "top bottom",
              end: "bottom bottom",
              scrub: true,
            },
          }
        );
      }

      if (footerGridWrap) {
        gsap.fromTo(
          footerGridWrap,
          { yPercent: 10 },
          {
            yPercent: 0,
            ease: easeScrub,
            overwrite: "auto",
            scrollTrigger: {
              trigger: footerEl,
              start: "top bottom",
              end: "bottom bottom",
              scrub: true,
            },
          }
        );
      }
    }
  });
})();
