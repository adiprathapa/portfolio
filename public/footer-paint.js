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

    var CLOCKS = [
      { city: 'Ithaca, NY', timeZone: 'America/New_York' },
      { city: 'Omaha, NE', timeZone: 'America/Chicago' },
      { city: 'San Francisco, CA', timeZone: 'America/Los_Angeles' }
    ];

    var NS = 'http://www.w3.org/2000/svg';
    var wrap = document.createElement('div');
    wrap.className = 'video-footer__clocks';
    wrap.setAttribute('aria-label', 'Local times');

    var hands = [];

    CLOCKS.forEach(function (clock) {
      var item = document.createElement('button');
      item.type = 'button';
      item.className = 'video-footer__clock';
      item.setAttribute('aria-pressed', 'false');

      var faceWrap = document.createElement('span');
      faceWrap.className = 'video-footer__clock-face';

      var svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 100 100');
      svg.setAttribute('class', 'video-footer__clock-dial');
      svg.setAttribute('aria-hidden', 'true');

      var face = document.createElementNS(NS, 'circle');
      face.setAttribute('cx', '50');
      face.setAttribute('cy', '50');
      face.setAttribute('r', '46');
      face.setAttribute('fill', 'rgba(255, 255, 255, 0.08)');
      face.setAttribute('stroke', 'rgba(255, 255, 255, 0.42)');
      face.setAttribute('stroke-width', '1.4');
      svg.appendChild(face);

      for (var i = 0; i < 12; i++) {
        var isQuarter = i % 3 === 0;
        var tick = document.createElementNS(NS, 'line');
        tick.setAttribute('x1', '50');
        tick.setAttribute('y1', isQuarter ? '9' : '11');
        tick.setAttribute('x2', '50');
        tick.setAttribute('y2', '16');
        tick.setAttribute('stroke', isQuarter ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 255, 255, 0.36)');
        tick.setAttribute('stroke-width', isQuarter ? '1.8' : '1.1');
        tick.setAttribute('stroke-linecap', 'round');
        tick.setAttribute('transform', 'rotate(' + (i * 30) + ' 50 50)');
        svg.appendChild(tick);
      }

      var hLine = document.createElementNS(NS, 'line');
      hLine.setAttribute('x1', '50'); hLine.setAttribute('y1', '50');
      hLine.setAttribute('x2', '50'); hLine.setAttribute('y2', '27');
      hLine.setAttribute('stroke', '#ffffff'); hLine.setAttribute('stroke-width', '2.8');
      hLine.setAttribute('stroke-linecap', 'round');
      svg.appendChild(hLine);

      var mLine = document.createElementNS(NS, 'line');
      mLine.setAttribute('x1', '50'); mLine.setAttribute('y1', '50');
      mLine.setAttribute('x2', '50'); mLine.setAttribute('y2', '19');
      mLine.setAttribute('stroke', 'rgba(255, 255, 255, 0.92)'); mLine.setAttribute('stroke-width', '2');
      mLine.setAttribute('stroke-linecap', 'round');
      svg.appendChild(mLine);

      var sLine = document.createElementNS(NS, 'line');
      sLine.setAttribute('x1', '50'); sLine.setAttribute('y1', '56');
      sLine.setAttribute('x2', '50'); sLine.setAttribute('y2', '16');
      sLine.setAttribute('stroke', 'rgba(255, 255, 255, 0.55)'); sLine.setAttribute('stroke-width', '1.1');
      sLine.setAttribute('stroke-linecap', 'round');
      svg.appendChild(sLine);

      var dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('cx', '50'); dot.setAttribute('cy', '50'); dot.setAttribute('r', '2.6');
      dot.setAttribute('fill', '#ffffff');
      svg.appendChild(dot);

      var digitalEl = document.createElement('span');
      digitalEl.className = 'video-footer__clock-digital';
      digitalEl.style.display = 'none';
      var periodEl = document.createElement('span');
      periodEl.className = 'video-footer__clock-period';
      var timeEl = document.createElement('span');
      timeEl.className = 'video-footer__clock-time';
      var subEl = document.createElement('span');
      subEl.className = 'video-footer__clock-sub';
      digitalEl.appendChild(periodEl);
      digitalEl.appendChild(timeEl);
      digitalEl.appendChild(subEl);

      faceWrap.appendChild(svg);
      faceWrap.appendChild(digitalEl);

      var label = document.createElement('span');
      label.className = 'video-footer__clock-city';
      label.textContent = clock.city;

      item.appendChild(faceWrap);
      item.appendChild(label);

      item.addEventListener('click', function () {
        var isDig = item.classList.toggle('video-footer__clock--digital');
        item.setAttribute('aria-pressed', String(isDig));
        svg.style.display = isDig ? 'none' : 'block';
        digitalEl.style.display = isDig ? 'flex' : 'none';
      });

      wrap.appendChild(item);
      hands.push({
        city: clock.city,
        timeZone: clock.timeZone,
        item: item,
        h: hLine,
        m: mLine,
        s: sLine,
        period: periodEl,
        time: timeEl,
        sub: subEl
      });
    });

    content.insertBefore(wrap, content.firstChild);

    function update() {
      var now = new Date();
      hands.forEach(function (entry) {
        var parts = new Intl.DateTimeFormat('en-US', {
          timeZone: entry.timeZone,
          hour: 'numeric',
          minute: 'numeric',
          second: 'numeric',
          hour12: false,
          timeZoneName: 'short'
        }).formatToParts(now);
        var get = function (t) {
          for (var k = 0; k < parts.length; k++) {
            if (parts[k].type === t) return parts[k].value;
          }
          return '';
        };
        var h24 = Number(get('hour') || 0) % 24;
        var h12 = (h24 % 12) || 12;
        var m = Number(get('minute') || 0);
        var s = Number(get('second') || 0);
        var tz = get('timeZoneName');
        var ampm = h24 >= 12 ? 'PM' : 'AM';
        var isDay = h24 >= 6 && h24 < 19;
        var timeText = h12 + ':' + String(m).padStart(2, '0');
        var secText = String(s).padStart(2, '0');
        entry.h.setAttribute('transform', 'rotate(' + ((h24 % 12) * 30 + m * 0.5) + ' 50 50)');
        entry.m.setAttribute('transform', 'rotate(' + (m * 6 + s * 0.1) + ' 50 50)');
        entry.s.setAttribute('transform', 'rotate(' + (s * 6) + ' 50 50)');
        entry.period.textContent = (isDay ? '☀ ' : '☾ ') + tz;
        entry.time.textContent = timeText;
        entry.sub.textContent = ':' + secText + ' ' + ampm;
        entry.item.title = entry.city + ': ' + timeText + ' ' + ampm + ' ' + tz + ' — click to toggle digital';
      });
    }

    update();
    window.setInterval(update, 1000);
  }

  function setupFooterSafeAreaTint() {
    var footer = document.querySelector('.video-footer');
    if (!footer || typeof IntersectionObserver === 'undefined') return;
    var io = new IntersectionObserver(function (entries) {
      var color = entries[0] && entries[0].isIntersecting ? '#1a7ba9' : '';
      document.documentElement.style.backgroundColor = color;
      document.body.style.backgroundColor = color;
    }, { threshold: 0.02 });
    io.observe(footer);
  }

  function init() {
    var year = String(new Date().getFullYear());
    document.querySelectorAll('[data-year]').forEach(function (node) {
      node.textContent = year;
    });
    setupFooterSafeAreaTint();
    setupFooterClocks();
    setupHomeSectionLinks();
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
