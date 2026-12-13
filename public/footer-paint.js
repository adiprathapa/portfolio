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

    var metrics = ctx.measureText(text);
    var visualCenterCorrection = 0;
    if (
      typeof metrics.actualBoundingBoxLeft === 'number' &&
      typeof metrics.actualBoundingBoxRight === 'number'
    ) {
      visualCenterCorrection = (metrics.actualBoundingBoxLeft - metrics.actualBoundingBoxRight) / 2;
    }
    ctx.fillText(text, mw / 2 + visualCenterCorrection, baselineY);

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

    function paintAtClient(cx, cy, rect) {
      var bounds = rect || el.getBoundingClientRect();
      if (bounds.width === 0 || bounds.height === 0) return;
      if (cx < bounds.left || cx > bounds.right || cy < bounds.top || cy > bounds.bottom) {
        lastX = null; lastY = null;
        return;
      }
      var x = ((cx - bounds.left) / bounds.width) * W;
      var y = ((cy - bounds.top) / bounds.height) * H;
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
      var rect = el.getBoundingClientRect();
      var coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
      if (coalesced && coalesced.length > 0) {
        for (var i = 0; i < coalesced.length; i++) {
          var pt = coalesced[i];
          lastClientX = pt.clientX;
          lastClientY = pt.clientY;
          paintAtClient(pt.clientX, pt.clientY, rect);
        }
      } else {
        lastClientX = e.clientX;
        lastClientY = e.clientY;
        paintAtClient(e.clientX, e.clientY, rect);
      }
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
      { city: 'Ithaca, NY', timeZone: 'America/New_York', lat: 42.44, lon: -76.5, id: 'ithaca' },
      { city: 'Omaha, NE', timeZone: 'America/Chicago', lat: 41.26, lon: -95.93, id: 'omaha' },
      { city: 'San Francisco, CA', timeZone: 'America/Los_Angeles', lat: 37.77, lon: -122.42, id: 'sf' }
    ];

    var RIM_RADIUS = 46;
    var RIM_CIRCUMFERENCE = 2 * Math.PI * RIM_RADIUS;
    var DEG_TO_RAD = Math.PI / 180;
    var RAD_TO_DEG = 180 / Math.PI;
    var ESCAPEMENT_WN = 36;
    var ESCAPEMENT_ZETA = 0.38;
    var ESCAPEMENT_WD = ESCAPEMENT_WN * Math.sqrt(1 - ESCAPEMENT_ZETA * ESCAPEMENT_ZETA);
    var ESCAPEMENT_ZETA_RATIO = ESCAPEMENT_ZETA / Math.sqrt(1 - ESCAPEMENT_ZETA * ESCAPEMENT_ZETA);

    function getSolarAltitudeDeg(date, latDeg, lonDeg) {
      var startOfYear = Date.UTC(date.getUTCFullYear(), 0, 1);
      var dayOfYear = Math.floor((date.getTime() - startOfYear) / 86400000) + 1;
      var utcHours =
        date.getUTCHours() +
        date.getUTCMinutes() / 60 +
        date.getUTCSeconds() / 3600;
      var gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);
      var eqTime =
        229.18 *
        (0.000075 +
          0.001868 * Math.cos(gamma) -
          0.032077 * Math.sin(gamma) -
          0.014615 * Math.cos(2 * gamma) -
          0.040849 * Math.sin(2 * gamma));
      var decl =
        0.006918 -
        0.399912 * Math.cos(gamma) +
        0.070257 * Math.sin(gamma) -
        0.006758 * Math.cos(2 * gamma) +
        0.000907 * Math.sin(2 * gamma) -
        0.002697 * Math.cos(3 * gamma) +
        0.00148 * Math.sin(3 * gamma);
      var trueSolarMin = (((utcHours * 60 + eqTime + 4 * lonDeg) % 1440) + 1440) % 1440;
      var hourAngle = (trueSolarMin / 4 - 180) * DEG_TO_RAD;
      var latRad = latDeg * DEG_TO_RAD;
      var sinAlt =
        Math.sin(latRad) * Math.sin(decl) +
        Math.cos(latRad) * Math.cos(decl) * Math.cos(hourAngle);
      return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * RAD_TO_DEG;
    }

    function getSolarState(altitude) {
      if (altitude >= 6) {
        var dayFactor = Math.max(0, Math.min(1, (altitude - 6) / 65));
        var dayNorm = Math.max(0.04, Math.min(1, (altitude + 6) / 81));
        return {
          altitude: altitude,
          phase: 'day',
          arcLength: dayNorm * RIM_CIRCUMFERENCE,
          arcStroke: 'rgba(255, 255, 255, 0.86)',
          rimStroke: 'rgba(255, 255, 255, 0.36)',
          dialTop: 'rgba(255, 255, 255, ' + (0.15 + dayFactor * 0.09).toFixed(3) + ')',
          dialBottom: 'rgba(255, 255, 255, ' + (0.05 + dayFactor * 0.05).toFixed(3) + ')',
          digitalBg: 'linear-gradient(180deg, rgba(255, 255, 255, 0.20), rgba(255, 255, 255, 0.10))',
          digitalBorder: 'rgba(255, 255, 255, 0.58)',
          periodGlyph: '☀',
          phaseLabel: 'daylight'
        };
      }
      if (altitude > -6) {
        var horizon = 1 - Math.abs(altitude) / 6;
        var twiNorm = Math.max(0.04, Math.min(1, (altitude + 6) / 81));
        return {
          altitude: altitude,
          phase: 'twilight',
          arcLength: twiNorm * RIM_CIRCUMFERENCE,
          arcStroke: 'rgba(186, 230, 253, 0.88)',
          rimStroke: 'rgba(186, 230, 253, 0.42)',
          dialTop: 'rgba(186, 230, 253, ' + (0.16 + horizon * 0.08).toFixed(3) + ')',
          dialBottom: 'rgba(8, 42, 72, 0.24)',
          digitalBg: 'linear-gradient(180deg, rgba(186, 230, 253, 0.20), rgba(8, 42, 72, 0.26))',
          digitalBorder: 'rgba(186, 230, 253, 0.56)',
          periodGlyph: '◐',
          phaseLabel: 'twilight'
        };
      }
      var nightDepth = Math.max(0, Math.min(1, (-altitude - 6) / 45));
      var nightNorm = Math.max(0.06, Math.min(0.32, ((-altitude - 6) / 72) * 0.26 + 0.06));
      return {
        altitude: altitude,
        phase: 'night',
        arcLength: nightNorm * RIM_CIRCUMFERENCE,
        arcStroke: 'rgba(186, 230, 253, 0.44)',
        rimStroke: 'rgba(186, 224, 248, 0.28)',
        dialTop: 'rgba(11, 37, 63, ' + (0.3 + nightDepth * 0.12).toFixed(3) + ')',
        dialBottom: 'rgba(6, 22, 39, ' + (0.38 + nightDepth * 0.14).toFixed(3) + ')',
        digitalBg: 'linear-gradient(180deg, rgba(11, 37, 63, 0.34), rgba(6, 22, 39, 0.44))',
        digitalBorder: 'rgba(186, 224, 248, 0.44)',
        periodGlyph: '☾',
        phaseLabel: 'night'
      };
    }

    function getEscapementSecondAngle(date) {
      var s = date.getUTCSeconds();
      var t = date.getUTCMilliseconds() / 1000;
      if (t >= 0.4) return s * 6;
      var decay = Math.exp(-ESCAPEMENT_ZETA * ESCAPEMENT_WN * t);
      var step =
        1 - decay * (Math.cos(ESCAPEMENT_WD * t) + ESCAPEMENT_ZETA_RATIO * Math.sin(ESCAPEMENT_WD * t));
      return (s - 1) * 6 + step * 6;
    }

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

      var gradId = 'shared-footer-clock-dial-' + clock.id;
      var defs = document.createElementNS(NS, 'defs');
      var grad = document.createElementNS(NS, 'linearGradient');
      grad.setAttribute('id', gradId);
      grad.setAttribute('x1', '0%');
      grad.setAttribute('y1', '0%');
      grad.setAttribute('x2', '0%');
      grad.setAttribute('y2', '100%');
      var stopTop = document.createElementNS(NS, 'stop');
      stopTop.setAttribute('offset', '0%');
      stopTop.setAttribute('stop-color', 'rgba(255, 255, 255, 0.14)');
      var stopBottom = document.createElementNS(NS, 'stop');
      stopBottom.setAttribute('offset', '100%');
      stopBottom.setAttribute('stop-color', 'rgba(255, 255, 255, 0.06)');
      grad.appendChild(stopTop);
      grad.appendChild(stopBottom);
      defs.appendChild(grad);
      svg.appendChild(defs);

      var face = document.createElementNS(NS, 'circle');
      face.setAttribute('cx', '50');
      face.setAttribute('cy', '50');
      face.setAttribute('r', String(RIM_RADIUS));
      face.setAttribute('fill', 'url(#' + gradId + ')');
      face.setAttribute('stroke', 'rgba(255, 255, 255, 0.36)');
      face.setAttribute('stroke-width', '1.4');
      svg.appendChild(face);

      var solarArc = document.createElementNS(NS, 'circle');
      solarArc.setAttribute('cx', '50');
      solarArc.setAttribute('cy', '50');
      solarArc.setAttribute('r', String(RIM_RADIUS));
      solarArc.setAttribute('fill', 'none');
      solarArc.setAttribute('stroke', 'rgba(255, 255, 255, 0.86)');
      solarArc.setAttribute('stroke-width', '2');
      solarArc.setAttribute('stroke-linecap', 'round');
      solarArc.setAttribute('transform', 'rotate(-90 50 50)');
      svg.appendChild(solarArc);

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
        lat: clock.lat,
        lon: clock.lon,
        formatter: new Intl.DateTimeFormat('en-US', {
          timeZone: clock.timeZone,
          hour: 'numeric',
          minute: 'numeric',
          second: 'numeric',
          hour12: false,
          timeZoneName: 'short'
        }),
        item: item,
        face: face,
        solarArc: solarArc,
        stopTop: stopTop,
        stopBottom: stopBottom,
        digitalEl: digitalEl,
        h: hLine,
        m: mLine,
        s: sLine,
        period: periodEl,
        time: timeEl,
        sub: subEl
      });
    });

    content.insertBefore(wrap, content.firstChild);

    var mqDesktop = window.matchMedia('(min-width: ' + DESKTOP_MIN_WIDTH + 'px)');
    var mqReduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    var inView = false;
    var intervalId = 0;
    var rafId = 0;
    var lastAngle = NaN;

    function update() {
      var now = new Date();
      var useEscapement = !mqReduced.matches;
      var secAngle = useEscapement ? getEscapementSecondAngle(now) : now.getUTCSeconds() * 6;
      hands.forEach(function (entry) {
        var parts = entry.formatter.formatToParts(now);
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
        var solar = getSolarState(getSolarAltitudeDeg(now, entry.lat, entry.lon));
        var timeText = h12 + ':' + String(m).padStart(2, '0');
        var secText = String(s).padStart(2, '0');

        entry.item.setAttribute('data-solar-phase', solar.phase);
        entry.stopTop.setAttribute('stop-color', solar.dialTop);
        entry.stopBottom.setAttribute('stop-color', solar.dialBottom);
        entry.face.setAttribute('stroke', solar.rimStroke);
        entry.solarArc.setAttribute('stroke', solar.arcStroke);
        entry.solarArc.setAttribute(
          'stroke-dasharray',
          solar.arcLength.toFixed(2) + ' ' + RIM_CIRCUMFERENCE.toFixed(2)
        );
        entry.digitalEl.style.background = solar.digitalBg;
        entry.digitalEl.style.borderColor = solar.digitalBorder;

        entry.h.setAttribute('transform', 'rotate(' + ((h24 % 12) * 30 + m * 0.5) + ' 50 50)');
        entry.m.setAttribute('transform', 'rotate(' + (m * 6 + s * 0.1) + ' 50 50)');
        entry.s.setAttribute('transform', 'rotate(' + secAngle.toFixed(2) + ' 50 50)');
        entry.period.textContent = solar.periodGlyph + ' ' + tz;
        entry.time.textContent = timeText;
        entry.sub.textContent = ':' + secText + ' ' + ampm;
        entry.item.title =
          entry.city +
          ': ' +
          timeText +
          ' ' +
          ampm +
          ' ' +
          tz +
          ' (' +
          solar.phaseLabel +
          ', ' +
          Math.round(solar.altitude) +
          '° sun) — click to toggle digital';
      });
    }

    function stopRaf() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastAngle = NaN;
    }

    function tickEscapement() {
      rafId = 0;
      if (!inView || !mqDesktop.matches || document.hidden || mqReduced.matches) return;
      var angle = getEscapementSecondAngle(new Date());
      if (isNaN(lastAngle) || Math.abs(angle - lastAngle) > 0.005) {
        lastAngle = angle;
        var transform = 'rotate(' + angle.toFixed(2) + ' 50 50)';
        for (var i = 0; i < hands.length; i++) {
          hands[i].s.setAttribute('transform', transform);
        }
      }
      rafId = window.requestAnimationFrame(tickEscapement);
    }

    function syncClocks() {
      var shouldRun = inView && mqDesktop.matches && !document.hidden;
      if (shouldRun && !intervalId) {
        update();
        intervalId = window.setInterval(update, 1000);
      } else if (!shouldRun && intervalId) {
        window.clearInterval(intervalId);
        intervalId = 0;
      }

      if (shouldRun && !mqReduced.matches) {
        if (!rafId) rafId = window.requestAnimationFrame(tickEscapement);
      } else {
        stopRaf();
      }
    }

    update();

    if (typeof IntersectionObserver !== 'undefined') {
      var clockObserver = new IntersectionObserver(
        function (entries) {
          inView = Boolean(entries[0] && entries[0].isIntersecting);
          syncClocks();
        },
        { threshold: 0 }
      );
      clockObserver.observe(wrap);
    } else {
      inView = true;
      syncClocks();
    }

    if (mqDesktop.addEventListener) mqDesktop.addEventListener('change', syncClocks);
    else if (mqDesktop.addListener) mqDesktop.addListener(syncClocks);
    if (mqReduced.addEventListener) mqReduced.addEventListener('change', syncClocks);
    else if (mqReduced.addListener) mqReduced.addListener(syncClocks);
    document.addEventListener('visibilitychange', syncClocks);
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
    setupStaticCommandPalette();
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

  function setupStaticCommandPalette() {
    if (window.__adiStaticPaletteMounted) return;
    window.__adiStaticPaletteMounted = true;

    var ITEMS = [
      { group: 'Sections', label: 'Home', subtitle: '/', href: '/' },
      { group: 'Sections', label: 'About', subtitle: 'Homepage · #about', href: '/#about' },
      { group: 'Sections', label: 'Projects', subtitle: 'Homepage · #projects', href: '/#projects' },
      { group: 'Sections', label: 'Experience', subtitle: 'Homepage · #experience', href: '/#experience' },
      { group: 'Sections', label: 'Education', subtitle: 'Homepage · #education', href: '/#education' },
      { group: 'Sections', label: 'Open Source', subtitle: 'Homepage · #open-source', href: '/#open-source' },
      { group: 'Sections', label: 'Contact', subtitle: 'Homepage · #contact', href: '/#contact' },
      { group: 'Pages', label: 'All Projects', subtitle: '/projects/', href: '/projects/' },
      { group: 'Pages', label: 'Arcade Leaderboard', subtitle: '/arcade/', href: '/arcade/' },
      { group: 'Pages', label: 'Anime', subtitle: '/anime/', href: '/anime/' },
      { group: 'Pages', label: 'Support', subtitle: '/support/', href: '/support/' },
      { group: 'Pages', label: 'Calendar', subtitle: '/calendar.html', href: '/calendar.html' },
      { group: 'Pages', label: 'Privacy', subtitle: '/privacy.html', href: '/privacy.html' }
    ];

    var backdrop = null;
    var input = null;
    var listEl = null;
    var activeIdx = 0;
    var filtered = ITEMS;
    var prevHtmlOverflow = '';
    var prevBodyOverflow = '';
    var prevBodyPadding = '';

    var prevFocusedEl = null;

    function closePalette() {
      if (!backdrop) return;
      backdrop.remove();
      backdrop = null;
      input = null;
      listEl = null;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.paddingRight = prevBodyPadding;
      if (prevFocusedEl && typeof prevFocusedEl.focus === 'function') {
        prevFocusedEl.focus();
      }
      prevFocusedEl = null;
    }

    function navigate(item) {
      closePalette();
      if (item.href.indexOf('/#') === 0) {
        try { sessionStorage.setItem(HOME_SECTION_KEY, item.href.slice(1)); } catch (e) {}
        window.location.href = '/';
      } else {
        window.location.href = item.href;
      }
    }

    function renderList() {
      if (!listEl) return;
      listEl.innerHTML = '';
      if (filtered.length === 0) {
        var empty = document.createElement('div');
        empty.textContent = 'No matching commands.';
        empty.style.cssText = 'padding:20px 16px;text-align:center;color:#64748B;font-size:13px;';
        listEl.appendChild(empty);
        return;
      }
      var lastGroup = '';
      for (var i = 0; i < filtered.length; i++) {
        (function (idx, item) {
          if (item.group !== lastGroup) {
            lastGroup = item.group;
            var hdr = document.createElement('div');
            hdr.textContent = item.group;
            hdr.style.cssText = 'padding:8px 16px 4px;font-size:11px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:#64748B;';
            listEl.appendChild(hdr);
          }
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.style.cssText =
            'width:100%;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 16px;border:0;text-align:left;cursor:pointer;font-family:inherit;' +
            (idx === activeIdx ? 'background:#EFF6FB;color:#0671A4;' : 'background:transparent;color:#0F172A;');
          var lbl = document.createElement('span');
          lbl.textContent = item.label;
          lbl.style.cssText = 'font-size:14px;font-weight:500;';
          var sub = document.createElement('span');
          sub.textContent = item.subtitle;
          sub.style.cssText = 'font-size:12px;color:#64748B;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;';
          btn.appendChild(lbl);
          btn.appendChild(sub);
          btn.addEventListener('mouseenter', function () {
            activeIdx = idx;
            renderList();
          });
          btn.addEventListener('click', function () { navigate(item); });
          listEl.appendChild(btn);
        })(i, filtered[i]);
      }
    }

    function openPalette() {
      if (backdrop) return;
      prevFocusedEl = document.activeElement;
      prevHtmlOverflow = document.documentElement.style.overflow;
      prevBodyOverflow = document.body.style.overflow;
      prevBodyPadding = document.body.style.paddingRight;
      var sbw = window.innerWidth - document.documentElement.clientWidth;
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      if (sbw > 0) document.body.style.paddingRight = sbw + 'px';

      backdrop = document.createElement('div');
      backdrop.setAttribute('role', 'dialog');
      backdrop.setAttribute('aria-modal', 'true');
      backdrop.setAttribute('aria-label', 'Command palette');
      backdrop.style.cssText =
        'position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-start;justify-content:center;' +
        'padding:min(12vh,96px) 16px 24px;background:rgba(15,23,42,0.36);backdrop-filter:blur(4px);' +
        '-webkit-backdrop-filter:blur(4px);overscroll-behavior:contain;touch-action:none;';
      backdrop.addEventListener('click', function (e) {
        if (e.target === backdrop) closePalette();
      });
      backdrop.addEventListener('wheel', function (e) {
        if (e.target === backdrop) e.preventDefault();
      }, { passive: false });

      var panel = document.createElement('div');
      panel.style.cssText =
        'width:100%;max-width:560px;background:#FFFFFF;color:#0F172A;border:1px solid #CBD5E1;border-radius:12px;' +
        'box-shadow:0 24px 64px rgba(15,23,42,0.22),0 2px 8px rgba(15,23,42,0.08);overflow:hidden;' +
        'font-family:"Poppins",-apple-system,BlinkMacSystemFont,sans-serif;';

      var head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;gap:10px;padding:12px 16px;border-bottom:1px solid #E2E8F0;background:#FAFCFE;';
      var prompt = document.createElement('span');
      prompt.textContent = '>_';
      prompt.style.cssText = 'font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;color:#0671A4;font-weight:600;';
      input = document.createElement('input');
      input.type = 'text';
      input.placeholder = 'Jump to a section or page...';
      input.style.cssText = 'flex:1;border:0;outline:none;background:transparent;font-size:14px;color:#0F172A;font-family:inherit;';
      var esc = document.createElement('kbd');
      esc.textContent = 'ESC';
      esc.style.cssText = 'font-size:11px;color:#64748B;border:1px solid #CBD5E1;border-radius:4px;padding:1px 6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;';
      head.appendChild(prompt);
      head.appendChild(input);
      head.appendChild(esc);

      listEl = document.createElement('div');
      listEl.style.cssText = 'max-height:min(55vh,400px);overflow-y:auto;padding:6px 0;overscroll-behavior:contain;';

      panel.appendChild(head);
      panel.appendChild(listEl);
      backdrop.appendChild(panel);
      document.body.appendChild(backdrop);

      filtered = ITEMS;
      activeIdx = 0;
      renderList();

      input.addEventListener('input', function () {
        var q = input.value.trim().toLowerCase();
        filtered = !q ? ITEMS : ITEMS.filter(function (it) {
          return (it.label + ' ' + it.subtitle + ' ' + it.group).toLowerCase().indexOf(q) !== -1;
        });
        activeIdx = 0;
        renderList();
      });

      input.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (filtered.length) { activeIdx = (activeIdx + 1) % filtered.length; renderList(); }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (filtered.length) { activeIdx = (activeIdx - 1 + filtered.length) % filtered.length; renderList(); }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (filtered[activeIdx]) navigate(filtered[activeIdx]);
        }
      });

      requestAnimationFrame(function () { if (input) input.focus(); });
    }

    window.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (backdrop) closePalette();
        else openPalette();
      } else if (backdrop && e.key === 'Escape') {
        e.preventDefault();
        closePalette();
      } else if (backdrop && e.key === 'Tab') {
        var focusables = backdrop.querySelectorAll('input, button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])');
        if (focusables.length > 0) {
          var first = focusables[0];
          var last = focusables[focusables.length - 1];
          if (e.shiftKey) {
            if (document.activeElement === first || !backdrop.contains(document.activeElement)) {
              e.preventDefault();
              last.focus();
            }
          } else if (document.activeElement === last || !backdrop.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
      } else if (
        backdrop &&
        e.target !== input &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'PageUp' || e.key === 'PageDown' || e.key === 'Home' || e.key === 'End' || e.key === ' ')
      ) {
        e.preventDefault();
      }
    });
  }

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(init);
  } else if (document.readyState === 'complete') {
    init();
  } else {
    window.addEventListener('load', init);
  }
})();
