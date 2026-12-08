// Venom button for the Marketing Agent home page (copied from the Palmwine Court Hotel sample).
// Lavender tendrils grow out of the main "Try the live demo" button and reach for the mouse as it comes near;
// the before/after phone leans gently towards the mouse too, so the page feels like it reacts. Tendrils use the
// second base colour (lavender) with tangerine tips (the action colour), drawn on one canvas that never blocks clicks.
// Phones and "less motion" visitors do not run this at all; the stylesheet gives the button a soft breathing glow instead.

// Wrap everything so our names don't clash with other scripts
(function () {
  // The button marked data-venom (only one per page)
  var btn = document.querySelector("[data-venom]");
  // Stop if it isn't on this page
  if (!btn) return;
  // Only with a real mouse, and only when motion is welcome
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  // True when the visitor asked for less motion
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // Phones and reduced-motion visitors keep the plain button
  if (!finePointer || reduceMotion) return;

  // The hero section (so the phone can react) and its phone
  var hero = btn.closest(".hero");
  // The phone that leans towards the mouse
  var art = hero ? hero.querySelector(".phone") : null;

  // Make the full-screen drawing layer for the tendrils
  var canvas = document.createElement("canvas");
  // Its class (positioning lives in the stylesheet)
  canvas.className = "venom-canvas";
  // Hidden from screen readers (it's decoration)
  canvas.setAttribute("aria-hidden", "true");
  // Put it on the page
  document.body.appendChild(canvas);
  // The 2D pen for drawing
  var pen = canvas.getContext("2d");
  // Sharpness on high-resolution screens, capped at 2 so cheap laptops stay smooth
  var ratio = Math.min(window.devicePixelRatio || 1, 2);

  // Resize the canvas to fill the window
  function fit() {
    // Real pixel size
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    // Draw in normal CSS pixels from now on
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  }
  // Fit now and whenever the window changes size
  fit();
  window.addEventListener("resize", fit);

  // Where the mouse is (starts far away)
  var mouseX = -9999, mouseY = -9999;
  // Keep track of the mouse
  window.addEventListener("mousemove", function (e) {
    // Remember the position
    mouseX = e.clientX; mouseY = e.clientY;
    // Wake the animation if it's asleep
    wake();
  }, { passive: true });

  // How many tendrils grow from the button
  var COUNT = 11;
  // How far (pixels) the mouse can be for the tendrils to notice it
  var SENSE = 300;
  // The longest a tendril can stretch
  var MAX_REACH = 230;
  // How grown the tendrils are, from 0 (hidden inside the button) to 1 (fully out)
  var grow = 0;
  // Whether the animation loop is running
  var running = false;

  // Read a colour from the site's CSS variables, so tendrils follow light and dark mode
  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

  // Start the loop if it isn't running
  function wake() { if (!running) { running = true; requestAnimationFrame(draw); } }

  // One frame of the animation
  function draw(now) {
    // Seconds, for the wiggle
    var t = now / 1000;
    // Where the button is right now (it moves when the page scrolls)
    var r = btn.getBoundingClientRect();
    // The button's centre
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    // Distance from the mouse to the button's edge (roughly)
    var gap = Math.max(0, Math.hypot(mouseX - cx, mouseY - cy) - Math.max(r.width, r.height) / 2);
    // Grow out when the mouse is near, shrink back when it leaves
    var target = gap < SENSE ? 1 - gap / SENSE * 0.35 : 0;
    // Ease towards the target (quick to grow, a little slower to retreat)
    grow += (target - grow) * (target > grow ? 0.12 : 0.08);

    // Clear the last frame
    pen.clearRect(0, 0, window.innerWidth, window.innerHeight);

    // Draw only when the tendrils are visible
    if (grow > 0.01) {
      // Tendril colour (lavender) and tip colour (action tangerine), from the theme
      var stem = cssVar("--venom-stem") || "#6d5ce8";
      var tip = cssVar("--action") || "#e85d04";
      // Draw each tendril
      for (var i = 0; i < COUNT; i++) {
        // Where around the button this tendril starts (spread round an oval)
        var a = (i / COUNT) * Math.PI * 2 + 0.3;
        // Its root on the button's edge
        var sx = cx + Math.cos(a) * r.width * 0.46, sy = cy + Math.sin(a) * r.height * 0.42;
        // Direction and distance to the mouse
        var dx = mouseX - sx, dy = mouseY - sy, dist = Math.hypot(dx, dy) || 1;
        // Each tendril breathes in and out a little at its own pace
        var breathe = 0.7 + 0.3 * Math.sin(t * 2.1 + i * 1.3);
        // How far it reaches this frame
        var reach = Math.min(dist, MAX_REACH) * grow * breathe;
        // Mix the mouse direction with the tendril's own outward direction, so they fan out instead of all overlapping
        var ox = Math.cos(a), oy = Math.sin(a);
        var ux = dx / dist * 0.65 + ox * 0.35, uy = dy / dist * 0.65 + oy * 0.35;
        // Normalise that direction
        var ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
        // The tip of the tendril
        var ex = sx + ux * reach, ey = sy + uy * reach;
        // A sideways bend that wiggles over time (like a living vine)
        var bend = Math.sin(t * 3 + i * 1.7) * 26 * grow;
        // The bend's control point, halfway along and pushed sideways
        var qx = (sx + ex) / 2 - uy * bend, qy = (sy + ey) / 2 + ux * bend;
        // Draw it in 14 short pieces that get thinner towards the tip
        var steps = 14, px = sx, py = sy;
        // Rounded line ends
        pen.lineCap = "round";
        // Tendril colour
        pen.strokeStyle = stem;
        // Walk along the curve
        for (var k = 1; k <= steps; k++) {
          // How far along, 0 to 1
          var u = k / steps;
          // Point on the curve (quadratic Bezier)
          var nx = (1 - u) * (1 - u) * sx + 2 * (1 - u) * u * qx + u * u * ex;
          var ny = (1 - u) * (1 - u) * sy + 2 * (1 - u) * u * qy + u * u * ey;
          // Thick at the root, thin at the tip
          pen.lineWidth = Math.max(1.2, 13 * Math.pow(1 - u, 0.8) * grow);
          // Draw this piece
          pen.beginPath(); pen.moveTo(px, py); pen.lineTo(nx, ny); pen.stroke();
          // Move on
          px = nx; py = ny;
        }
        // A small tangerine bud on the tip
        pen.fillStyle = tip;
        pen.beginPath(); pen.arc(ex, ey, 4.5 * grow, 0, Math.PI * 2); pen.fill();
      }
    }

    // The page reacts: the phone leans slightly towards the mouse while the tendrils are out
    if (art) {
      // Mouse offset from the button, scaled down a lot
      var lx = (mouseX - cx) * 0.02 * grow, ly = (mouseY - cy) * 0.02 * grow;
      // Hand it to the stylesheet (limited to a few pixels)
      art.style.setProperty("--venom-x", Math.max(-14, Math.min(14, lx)).toFixed(1) + "px");
      art.style.setProperty("--venom-y", Math.max(-10, Math.min(10, ly)).toFixed(1) + "px");
    }
    // The button glows while the tendrils are out
    btn.classList.toggle("is-venom", grow > 0.2);

    // Keep animating while visible or while the mouse is near; otherwise go to sleep (saves battery)
    if (grow > 0.01 || target > 0) requestAnimationFrame(draw);
    // Asleep until the mouse moves again
    else { running = false; pen.clearRect(0, 0, window.innerWidth, window.innerHeight); }
  }
  // Scrolling moves the button, so redraw then too
  window.addEventListener("scroll", wake, { passive: true });
})();
