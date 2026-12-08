(function () {
  var DESKTOP_MIN_WIDTH = 1024;
  var W = 1200;
  var H = 780;
  var paintCleanup = null;

  function applyAadiMask(el) {
    el.style.visibility = 'hidden';

    var c = document.createElement('canvas');
    var mw = 1200, mh = 740, s = 2;
    c.width = mw * s;
    c.height = mh * s;
    var ctx = c.getContext('2d');
    if (!ctx) {
      el.style.visibility = 'visible';
      return;
    }
    var text = 'आदि';
    var baselineY = 690;
    var font = '600 620px "Poppins"';

    ctx.scale(s, s);
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'white';
    ctx.fillText(text, mw / 2, baselineY);

    var pixels = ctx.getImageData(0, 0, c.width, c.height).data;
    var minX = c.width;
    var maxX = -1;
    for (var y = 0; y < c.height; y += 1) {
      for (var x = 0; x < c.width; x += 1) {
        if (pixels[(y * c.width + x) * 4 + 3] > 0) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }

    if (maxX >= minX) {
      var glyphCenter = (minX + maxX) / 2;
      var visualCenterCorrection = (c.width / 2 - glyphCenter) / s;
      ctx.clearRect(0, 0, mw, mh);
      ctx.font = font;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = 'white';
      ctx.fillText(text, mw / 2 + visualCenterCorrection, baselineY);
    }

    var url = 'url(' + c.toDataURL('image/png') + ')';
    el.style.webkitMaskImage = url;
    el.style.maskImage = url;
    el.style.visibility = 'visible';
  }

  function loadVideo(el) {
    var v = el.querySelector('video');
    if (!v || v.dataset.loaded === 'true') return;
    var src = v.dataset.src;
    if (!src) return;
    v.src = src;
    v.preload = 'metadata';
    v.dataset.loaded = 'true';
    v.addEventListener('playing', function () {
      el.classList.add('video-footer__word--video-playing');
    }, { once: true });
    v.addEventListener('error', function () {
      el.classList.remove('video-footer__word--video-playing');
    });
    v.load();
    v.play().catch(function () {});
  }

  function setupVideoLoading(el) {
    var footerNear = false;
    var pointerCleanup = null;

    function stopWatchingPointer() {
      if (pointerCleanup) {
        pointerCleanup();
        pointerCleanup = null;
      }
    }

    function maybeLoadFromPointer(e) {
      if (!footerNear || window.innerWidth < DESKTOP_MIN_WIDTH) return;
      var rect = el.getBoundingClientRect();
      var proximity = 180;
      var withinX = e.clientX >= rect.left - proximity && e.clientX <= rect.right + proximity;
      var withinY = e.clientY >= rect.top - proximity && e.clientY <= rect.bottom + proximity;
      if (withinX && withinY) {
        loadVideo(el);
        stopWatchingPointer();
      }
    }

    function startWatchingPointer() {
      if (pointerCleanup || window.innerWidth < DESKTOP_MIN_WIDTH) return;
      window.addEventListener('pointermove', maybeLoadFromPointer, { passive: true });
      var onEnter = function () {
        loadVideo(el);
        stopWatchingPointer();
      };
      el.addEventListener('pointerenter', onEnter);
      pointerCleanup = function () {
        window.removeEventListener('pointermove', maybeLoadFromPointer);
        el.removeEventListener('pointerenter', onEnter);
      };
    }

    var observer = new IntersectionObserver(
      function (entries) {
        if (!entries[0].isIntersecting) return;
        footerNear = true;
        observer.disconnect();
        if (window.innerWidth < DESKTOP_MIN_WIDTH) {
          loadVideo(el);
        } else {
          startWatchingPointer();
        }
      },
      { rootMargin: '700px 0px' }
    );
    observer.observe(el);

    var mq = window.matchMedia('(min-width: ' + DESKTOP_MIN_WIDTH + 'px)');
    var onChange = function () {
      if (!footerNear) return;
      if (mq.matches) {
        startWatchingPointer();
      } else {
        stopWatchingPointer();
        loadVideo(el);
      }
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  function setupHomeSectionLinks() {
    document.querySelectorAll('.video-footer a[href^="/#"]').forEach(function (link) {
      link.addEventListener('click', function (event) {
        var href = link.getAttribute('href');
        if (!href) return;
        var hashIndex = href.indexOf('#');
        if (hashIndex === -1) return;
        event.preventDefault();
        sessionStorage.setItem('pending-home-section', href.slice(hashIndex));
        window.location.href = '/';
      });
    });
  }

  function setupPaint(el) {
    if (paintCleanup) {
      paintCleanup();
      paintCleanup = null;
    }

    var existing = el.querySelector('.video-footer__paint');

    if (window.innerWidth < DESKTOP_MIN_WIDTH) {
      if (existing) existing.remove();
      return;
    }

    var canvas = existing;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'video-footer__paint';
      canvas.setAttribute('aria-hidden', 'true');
      el.appendChild(canvas);
    }
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, W, H);

    var lastX = null, lastY = null;
    var lastClientX = null, lastClientY = null;
    var scrollRaf = 0;

    function erase(x, y, radius) {
      ctx.globalCompositeOperation = 'destination-out';
      var grad = ctx.createRadialGradient(x, y, 0, x, y, radius);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(0.55, 'rgba(0,0,0,0.5)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }

    function paintAtClient(cx, cy) {
      var rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      if (cx < rect.left || cx > rect.right || cy < rect.top || cy > rect.bottom) {
        lastX = null; lastY = null;
        return;
      }
      var x = ((cx - rect.left) / rect.width) * W;
      var y = ((cy - rect.top) / rect.height) * H;
      var radius = 110;
      if (lastX !== null && lastY !== null) {
        var dx = x - lastX, dy = y - lastY;
        var dist = Math.hypot(dx, dy);
        var steps = Math.max(1, Math.ceil(dist / (radius * 0.3)));
        for (var i = 1; i <= steps; i++) {
          var t = i / steps;
          erase(lastX + dx * t, lastY + dy * t, radius);
        }
      } else {
        erase(x, y, radius);
      }
      lastX = x; lastY = y;
    }

    function onMove(e) {
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      paintAtClient(e.clientX, e.clientY);
    }

    function onScroll() {
      if (lastClientX === null || lastClientY === null) return;
      if (scrollRaf) return;
      scrollRaf = requestAnimationFrame(function () {
        scrollRaf = 0;
        if (lastClientX !== null && lastClientY !== null) {
          paintAtClient(lastClientX, lastClientY);
        }
      });
    }

    window.addEventListener('pointermove', onMove);
    window.addEventListener('scroll', onScroll, { passive: true });

    paintCleanup = function () {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
    };
  }

  function setupFooterClocks() {
    var content = document.querySelector('.video-footer__content');
    if (!content || content.querySelector('.video-footer__clocks')) return;

    var zones = [
      { city: 'Ithaca, NY', note: 'Cornell', timeZone: 'America/New_York' },
      { city: 'Omaha, NE', note: 'Nebraska', timeZone: 'America/Chicago' }
    ];

    var wrap = document.createElement('div');
    wrap.className = 'video-footer__clocks';
    wrap.setAttribute('aria-label', "Adi's time zones");

    var refs = zones.map(function (z) {
      var item = document.createElement('div');
      item.className = 'video-footer__clock';
      item.innerHTML =
        '<svg class="video-footer__clock-face" width="52" height="52" viewBox="0 0 56 56" fill="none" aria-hidden="true">' +
          '<circle cx="28" cy="28" r="25.5" stroke="rgba(255, 255, 255, 0.28)" stroke-width="1.5" />' +
          '<line x1="28" y1="6" x2="28" y2="9.5" stroke="rgba(255, 255, 255, 0.5)" stroke-width="1.5" stroke-linecap="round" />' +
          '<line x1="50" y1="28" x2="46.5" y2="28" stroke="rgba(255, 255, 255, 0.5)" stroke-width="1.5" stroke-linecap="round" />' +
          '<line x1="28" y1="50" x2="28" y2="46.5" stroke="rgba(255, 255, 255, 0.5)" stroke-width="1.5" stroke-linecap="round" />' +
          '<line x1="6" y1="28" x2="9.5" y2="28" stroke="rgba(255, 255, 255, 0.5)" stroke-width="1.5" stroke-linecap="round" />' +
          '<line data-hand="hour" x1="28" y1="28" x2="28" y2="16" stroke="#ffffff" stroke-width="2" stroke-linecap="round" />' +
          '<line data-hand="minute" x1="28" y1="28" x2="28" y2="11.5" stroke="rgba(255, 255, 255, 0.9)" stroke-width="1.5" stroke-linecap="round" />' +
          '<line data-hand="second" x1="28" y1="31" x2="28" y2="10.5" stroke="#38BDF8" stroke-width="1.1" stroke-linecap="round" />' +
          '<circle cx="28" cy="28" r="2.2" fill="#ffffff" />' +
        '</svg>' +
        '<div class="video-footer__clock-meta">' +
          '<div class="video-footer__clock-time"><span data-time></span><span class="video-footer__clock-tz" data-tz></span></div>' +
          '<div class="video-footer__clock-place">' + z.city + ' &middot; ' + z.note + '</div>' +
        '</div>';
      wrap.appendChild(item);
      return {
        timeZone: z.timeZone,
        hour: item.querySelector('[data-hand="hour"]'),
        minute: item.querySelector('[data-hand="minute"]'),
        second: item.querySelector('[data-hand="second"]'),
        time: item.querySelector('[data-time]'),
        tz: item.querySelector('[data-tz]')
      };
    });

    content.insertBefore(wrap, content.firstChild);

    function tick() {
      var now = new Date();
      refs.forEach(function (r) {
        var parts = new Intl.DateTimeFormat('en-US', {
          timeZone: r.timeZone,
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
          timeZoneName: 'short'
        }).formatToParts(now);

        function read(type) {
          for (var i = 0; i < parts.length; i++) {
            if (parts[i].type === type) return parts[i].value;
          }
          return '';
        }

        var h = Number(read('hour')) % 24;
        var m = Number(read('minute'));
        var s = Number(read('second'));

        r.hour.setAttribute('transform', 'rotate(' + (((h % 12) + m / 60) * 30) + ' 28 28)');
        r.minute.setAttribute('transform', 'rotate(' + ((m + s / 60) * 6) + ' 28 28)');
        r.second.setAttribute('transform', 'rotate(' + (s * 6) + ' 28 28)');
        r.time.textContent = new Intl.DateTimeFormat('en-US', {
          timeZone: r.timeZone,
          hour: 'numeric',
          minute: '2-digit',
          hour12: true
        }).format(now);
        r.tz.textContent = read('timeZoneName');
      });
    }

    tick();
    window.setInterval(tick, 1000);
  }

  function init() {
    setupHomeSectionLinks();
    setupFooterClocks();
    var el = document.querySelector('.video-footer__word');
    if (!el) return;
    setupVideoLoading(el);
    applyAadiMask(el);
    setupPaint(el);

    var mq = window.matchMedia('(min-width: ' + DESKTOP_MIN_WIDTH + 'px)');
    var onChange = function () {
      applyAadiMask(el);
      setupPaint(el);
    };
    if (mq.addEventListener) mq.addEventListener('change', onChange);
    else if (mq.addListener) mq.addListener(onChange);
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(init);
  } else if (document.readyState === 'complete') {
    init();
  } else {
    window.addEventListener('load', init);
  }
})();
