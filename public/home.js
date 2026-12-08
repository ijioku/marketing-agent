// home.js: the moving parts of the public home page.
// Before/after inbox slider (the signature effect), sticky bar line, scroll reveals and the back-to-top ring.
// Lives in its own file so the Content-Security-Policy can block inline scripts.
(function () {
  // The page's root element.
  var root = document.documentElement;
  // Tell the stylesheet scripts are running (so reveal sections may start hidden).
  root.classList.add('js');
  // True when the visitor asked for less motion.
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- Before/after inbox ---------- */
  // The figure, the slider and the stage inside the phone.
  var ba = document.getElementById('ba');
  var range = document.getElementById('baRange');
  var stage = ba ? ba.querySelector('.ba-stage') : null;
  // Set where the divider sits, from 0 (all "with") to 100 (all "without").
  function setPos(value) {
    // Keep it between 0 and 100.
    var v = Math.max(0, Math.min(100, value));
    // Move the clip and the line through one CSS variable.
    ba.style.setProperty('--pos', v + '%');
    // Keep the slider in step when the position came from elsewhere.
    if (String(range.value) !== String(Math.round(v))) range.value = Math.round(v);
  }
  // Only run when the hero is on this page.
  if (ba && range && stage) {
    // True once the visitor has moved the slider themselves (stops the hint animation).
    var touched = false;
    // Moving the slider (mouse, finger or arrow keys) moves the divider.
    range.addEventListener('input', function () { touched = true; setPos(Number(range.value)); });
    // With a mouse, you can also drag right on the phone.
    var dragging = false;
    // Turn a mouse position into a percentage across the stage.
    function posFromEvent(e) { var r = stage.getBoundingClientRect(); return (e.clientX - r.left) / r.width * 100; }
    // Mouse button down on the phone: start dragging.
    stage.addEventListener('pointerdown', function (e) {
      // Fingers use the slider instead, so page scrolling still works on phones.
      if (e.pointerType !== 'mouse') return;
      // Remember we're dragging and keep getting moves even outside the phone.
      dragging = true; touched = true; stage.setPointerCapture(e.pointerId);
      // Jump to where they clicked.
      setPos(posFromEvent(e));
    });
    // Mouse moving while held: follow it.
    stage.addEventListener('pointermove', function (e) { if (dragging) setPos(posFromEvent(e)); });
    // Mouse released: stop dragging.
    stage.addEventListener('pointerup', function () { dragging = false; });
    // Show the drag cursor on the phone for mouse users.
    stage.style.cursor = 'ew-resize';

    // A one-time hint: the divider sweeps right, then left, then settles, so people see it moves.
    function playHint() {
      // Skip it for "less motion" visitors or if they already moved it.
      if (reduceMotion || touched) return;
      // The stops of the sweep (percent) and how long it takes.
      var stops = [50, 80, 22, 50], duration = 2400, start = null;
      // One frame of the sweep.
      function step(now) {
        // Stop at once if the visitor grabs the slider.
        if (touched) return;
        // First frame: remember the start time.
        if (start === null) start = now;
        // How far through the sweep we are, 0 to 1.
        var t = Math.min(1, (now - start) / duration);
        // Which pair of stops we're between, and how far between them.
        var seg = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1)));
        var local = t * (stops.length - 1) - seg;
        // Ease in and out so it glides.
        var eased = local < 0.5 ? 2 * local * local : 1 - Math.pow(-2 * local + 2, 2) / 2;
        // Place the divider.
        setPos(stops[seg] + (stops[seg + 1] - stops[seg]) * eased);
        // Keep going until the end.
        if (t < 1) requestAnimationFrame(step);
      }
      // Start the sweep.
      requestAnimationFrame(step);
    }
    // Play the hint once, when the phone is mostly on screen.
    if ('IntersectionObserver' in window) {
      // Watch the phone.
      var hintWatch = new IntersectionObserver(function (entries) {
        // Once it's 60% visible, play and stop watching.
        if (entries[0].isIntersecting) { hintWatch.disconnect(); setTimeout(playHint, 500); }
      }, { threshold: 0.6 });
      // Start watching.
      hintWatch.observe(ba);
    }
  }

  /* ---------- Scroll reveal (each section fades up once) ---------- */
  // All sections marked to reveal.
  var reveals = document.querySelectorAll('.reveal');
  // Older browsers or "less motion": just show everything.
  if (reduceMotion || !('IntersectionObserver' in window)) {
    // Mark each as shown.
    reveals.forEach(function (el) { el.classList.add('in'); });
  } else {
    // Show a section when 15% of it is on screen, then stop watching it.
    var revealWatch = new IntersectionObserver(function (entries) {
      // For each section that came into view...
      entries.forEach(function (entry) {
        // ...show it and forget it.
        if (entry.isIntersecting) { entry.target.classList.add('in'); revealWatch.unobserve(entry.target); }
      });
    }, { threshold: 0.15 });
    // Watch every reveal section.
    reveals.forEach(function (el) { revealWatch.observe(el); });
  }

  /* ---------- Top bar line and back-to-top ring ---------- */
  // The top bar and the back-to-top button.
  var bar = document.querySelector('.bar');
  var toTop = document.getElementById('toTop');
  // Whether an update is already waiting for the next frame.
  var queued = false;
  // Update both from the scroll position.
  function onScroll() {
    // Let the next scroll queue a new update.
    queued = false;
    // How far down the page we are.
    var y = window.scrollY;
    // How far down the page can go.
    var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    // A line under the bar once we've left the very top.
    if (bar) bar.classList.toggle('scrolled', y > 8);
    // The back-to-top button appears after one screen...
    if (toTop) {
      toTop.classList.toggle('show', y > window.innerHeight * 0.9);
      // ...and its ring fills to show how far down we are.
      toTop.style.setProperty('--p', (y / max * 100).toFixed(1));
    }
  }
  // At most one update per frame while scrolling.
  window.addEventListener('scroll', function () { if (!queued) { queued = true; requestAnimationFrame(onScroll); } }, { passive: true });
  // Set the starting state.
  onScroll();
  // Back to top: scroll up and move keyboard focus to the content start.
  if (toTop) toTop.addEventListener('click', function (e) {
    // Do our own scrolling instead of jumping.
    e.preventDefault();
    // Smooth unless the visitor asked for less motion.
    window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
    // Put focus on the top bar's logo link so keyboard users start from the top.
    var brand = document.querySelector('.brand');
    if (brand) brand.focus({ preventScroll: true });
  });
})();
