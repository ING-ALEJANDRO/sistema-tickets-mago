document.addEventListener('DOMContentLoaded', () => {
    // --- Category filter tabs ---
    const filterButtons = Array.from(document.querySelectorAll('.filter-btn'));
    const cards = Array.from(document.querySelectorAll('#events-grid .event-card'));

    if (filterButtons.length > 0 && cards.length > 0) {
        for (const btn of filterButtons) {
            btn.addEventListener('click', () => {
                const target = btn.dataset.filter || 'all';
                for (const b of filterButtons) {
                    b.classList.toggle('is-active', b === btn);
                }
                for (const card of cards) {
                    const cat = card.dataset.category || '';
                    card.hidden = target !== 'all' && cat !== target;
                }
            });
        }
    }

    // --- Hero looping horizontal carousel ---
    const carousel = document.getElementById('hero-carousel');
    if (!carousel) return;

    const track = carousel.querySelector('.hero-track');
    const originalSlides = track ? Array.from(track.querySelectorAll('.hero-slide')) : [];
    const total = originalSlides.length;
    if (!track || total <= 1) return;

    const indicators = Array.from(carousel.querySelectorAll('.hero-indicator'));
    const prevBtn = carousel.querySelector('[data-carousel-prev]');
    const nextBtn = carousel.querySelector('[data-carousel-next]');
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const AUTO_INTERVAL_MS = 6000;

    // Clone edge slides for seamless continuous horizontal looping
    const firstClone = originalSlides[0].cloneNode(true);
    const lastClone = originalSlides[total - 1].cloneNode(true);
    firstClone.setAttribute('aria-hidden', 'true');
    lastClone.setAttribute('aria-hidden', 'true');
    firstClone.querySelectorAll('a, button').forEach((el) => el.setAttribute('tabindex', '-1'));
    lastClone.querySelectorAll('a, button').forEach((el) => el.setAttribute('tabindex', '-1'));
    track.appendChild(firstClone);
    track.insertBefore(lastClone, originalSlides[0]);

    // Index in track (1..total are real slides; 0 is lastClone, total+1 is firstClone)
    let trackIndex = 1;
    let isTransitioning = false;
    let isPaused = false;
    let autoTimer = null;

    function applyTransform(instant = false) {
        if (instant) {
            track.classList.add('is-instant');
        } else {
            track.classList.remove('is-instant');
        }
        track.style.transform = `translate3d(-${trackIndex * 100}%, 0, 0)`;
        if (instant) {
            void track.offsetHeight;
            track.classList.remove('is-instant');
        }
    }

    function realIndex() {
        if (trackIndex <= 0) return total - 1;
        if (trackIndex > total) return 0;
        return trackIndex - 1;
    }

    function syncIndicators() {
        const active = realIndex();
        indicators.forEach((btn, idx) => {
            const isActive = idx === active;
            btn.classList.remove('is-active');
            btn.setAttribute('aria-selected', String(isActive));
            if (isActive) {
                void btn.offsetWidth;
                btn.classList.add('is-active');
            }
        });
        originalSlides.forEach((slide, idx) => {
            const isCurrent = idx === active;
            slide.setAttribute('aria-hidden', String(!isCurrent));
            slide.querySelectorAll('a, button').forEach((el) => {
                if (isCurrent) el.removeAttribute('tabindex');
                else el.setAttribute('tabindex', '-1');
            });
        });
    }

    function scheduleAuto() {
        if (autoTimer) {
            clearInterval(autoTimer);
            autoTimer = null;
        }
        if (prefersReducedMotion) return;
        autoTimer = setInterval(() => {
            if (!isPaused && !document.hidden) {
                goToTrackIndex(trackIndex + 1);
            }
        }, AUTO_INTERVAL_MS);
    }

    function settleLoop() {
        isTransitioning = false;
        if (trackIndex === total + 1) {
            trackIndex = 1;
            applyTransform(true);
        } else if (trackIndex === 0) {
            trackIndex = total;
            applyTransform(true);
        }
    }

    function goToTrackIndex(targetIdx) {
        if (isTransitioning) return;
        trackIndex = targetIdx;
        if (prefersReducedMotion) {
            applyTransform(true);
            syncIndicators();
            settleLoop();
            return;
        }
        isTransitioning = true;
        applyTransform(false);
        syncIndicators();
    }

    track.addEventListener('transitionend', (e) => {
        if (e.target !== track || e.propertyName !== 'transform') return;
        settleLoop();
    });

    track.addEventListener('transitioncancel', (e) => {
        if (e.target !== track || e.propertyName !== 'transform') return;
        settleLoop();
    });

    prevBtn?.addEventListener('click', () => {
        goToTrackIndex(trackIndex - 1);
        scheduleAuto();
    });

    nextBtn?.addEventListener('click', () => {
        goToTrackIndex(trackIndex + 1);
        scheduleAuto();
    });

    indicators.forEach((btn, idx) => {
        btn.addEventListener('click', () => {
            if (idx === realIndex()) return;
            goToTrackIndex(idx + 1);
            scheduleAuto();
        });
    });

    function setPaused(val) {
        isPaused = val;
        carousel.classList.toggle('is-paused', val);
    }

    carousel.addEventListener('mouseenter', () => setPaused(true));
    carousel.addEventListener('mouseleave', () => setPaused(false));
    carousel.addEventListener('focusin', () => setPaused(true));
    carousel.addEventListener('focusout', (e) => {
        if (!carousel.contains(e.relatedTarget)) {
            setPaused(false);
        }
    });

    carousel.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft') {
            goToTrackIndex(trackIndex - 1);
            scheduleAuto();
        } else if (e.key === 'ArrowRight') {
            goToTrackIndex(trackIndex + 1);
            scheduleAuto();
        }
    });

    // Touch / swipe support
    let pointerStartX = null;
    const viewport = carousel.querySelector('.hero-viewport');
    viewport?.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse') return;
        pointerStartX = e.clientX;
    });
    viewport?.addEventListener('pointerup', (e) => {
        if (pointerStartX === null) return;
        const dx = e.clientX - pointerStartX;
        pointerStartX = null;
        if (Math.abs(dx) > 45) {
            goToTrackIndex(dx < 0 ? trackIndex + 1 : trackIndex - 1);
            scheduleAuto();
        }
    });

    // Set initial position without animation and start loop
    applyTransform(true);
    syncIndicators();
    scheduleAuto();
});
