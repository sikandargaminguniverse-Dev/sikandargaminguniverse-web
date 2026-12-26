/* ========================================================================
   SGU EXPERIENCE
   Theme switcher, scroll-reactive background world and original procedural
   lofi/SFX.
   No external music files, ads, trackers or copyrighted audio are used.
   ======================================================================== */
(function () {
  "use strict";

  var root = document.documentElement;
  var reduceMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer =
    window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var SOUND_PREF_KEY = "sgu_sound_enabled_v1";
  var SOUND_STARTED_KEY = "sgu_sound_started_at_v1";

  function soundWanted() {
    try {
      return localStorage.getItem(SOUND_PREF_KEY) === "1";
    } catch (error) {
      return false;
    }
  }

  function setSoundWanted(enabled) {
    try {
      localStorage.setItem(SOUND_PREF_KEY, enabled ? "1" : "0");
      if (enabled && !localStorage.getItem(SOUND_STARTED_KEY)) {
        localStorage.setItem(SOUND_STARTED_KEY, String(Date.now()));
      }
      if (!enabled) localStorage.removeItem(SOUND_STARTED_KEY);
    } catch (error) {}
  }

  function soundStartedAt() {
    try {
      var value = Number(localStorage.getItem(SOUND_STARTED_KEY));
      return Number.isFinite(value) && value > 0 ? value : Date.now();
    } catch (error) {
      return Date.now();
    }
  }

  var controls = document.createElement("aside");
  controls.className = "sgu-experience-controls";
  controls.setAttribute("aria-label", "Theme and sound controls");

  var themeButton = document.createElement("button");
  themeButton.type = "button";
  themeButton.className = "sgu-experience-button";
  themeButton.setAttribute("data-sgu-no-sfx", "");

  var soundButton = document.createElement("button");
  soundButton.type = "button";
  soundButton.className = "sgu-experience-button";
  soundButton.setAttribute("data-sgu-no-sfx", "");
  soundButton.textContent = "♫";
  soundButton.dataset.label = "Start lofi + sounds";
  soundButton.title = "Start original lofi background and UI sounds";
  soundButton.setAttribute("aria-label", soundButton.title);
  soundButton.setAttribute("aria-pressed", "false");

  controls.append(themeButton, soundButton);
  document.body.appendChild(controls);

  var toast = document.createElement("div");
  toast.className = "sgu-vibe-toast";
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  document.body.appendChild(toast);
  var toastTimer = 0;

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("show");
    }, 2400);
  }

  function currentTheme() {
    return root.getAttribute("data-theme") === "light" ? "light" : "dark";
  }

  function updateThemeButton() {
    var light = currentTheme() === "light";
    themeButton.textContent = light ? "🌙" : "☀";
    themeButton.dataset.label = light ? "Dark mode" : "Light mode";
    themeButton.title = light ? "Switch to dark mode" : "Switch to light mode";
    themeButton.setAttribute("aria-label", themeButton.title);
    themeButton.setAttribute("aria-pressed", String(light));
  }

  function applyTheme(theme, remember) {
    root.setAttribute("data-theme", theme);
    root.style.colorScheme = theme;
    if (remember) {
      try {
        localStorage.setItem("sgu_theme", theme);
      } catch (error) {}
    }
    updateThemeButton();
  }

  updateThemeButton();
  themeButton.addEventListener("click", function () {
    var next = currentTheme() === "dark" ? "light" : "dark";
    root.classList.add("theme-switching");
    applyTheme(next, true);
    showToast(next === "light" ? "Light mode unlocked ☀" : "Back to dark mode 🌙");
    if (sound.enabled) sound.toggleTone();
    window.setTimeout(function () {
      root.classList.remove("theme-switching");
    }, 360);
  });

  /* ----------------------------------------------------------------------
     Scroll-reactive background scene.
     The world behind the page now moves with the reader: two dust layers
     drift at different speeds, a soft aurora glow sweeps across as the page
     scrolls, and the ambient hue shifts to match the section on screen.
     Everything is transform/opacity/compositor work driven by ONE
     requestAnimationFrame per frame. With reduced motion on, nothing moves.
     ---------------------------------------------------------------------- */
  var scene = document.createElement("div");
  scene.className = "sgu-scene";
  scene.setAttribute("aria-hidden", "true");
  var sceneVeil = document.createElement("span");
  sceneVeil.className = "sgu-scene-veil";
  scene.appendChild(sceneVeil);
  document.body.appendChild(scene);

  // One hue per major block, in reading order: night blue → teal → violet →
  // magenta → cyan → amber. The observer swaps them as you pass each block.
  var SCENE_HUES = [210, 176, 266, 292, 196, 40];
  var sceneVarCache = Object.create(null);

  function setSceneVar(name, value) {
    if (sceneVarCache[name] === value) return;
    sceneVarCache[name] = value;
    root.style.setProperty(name, value);
  }

  /* One writer for the ambient hue. When the channel backdrops are running
     they own the base colour (one palette per picture) and the section you
     are reading only nudges it; without them the old per-section sweep is
     used. Two writers would fight over the same custom property. */
  var ambient = { themed: false, hue: 210, alt: 176, step: 0 };

  function applyAmbientHue() {
    if (!ambient.themed) {
      setSceneVar("--scene-hue", String(SCENE_HUES[ambient.step % SCENE_HUES.length]));
      setSceneVar("--scene-hue-alt", String(SCENE_HUES[(ambient.step + 3) % SCENE_HUES.length]));
      return;
    }
    var nudge = ambient.step * 14;
    setSceneVar("--scene-hue", String(Math.round((ambient.hue + nudge) % 360)));
    setSceneVar("--scene-hue-alt", String(Math.round((ambient.alt + nudge) % 360)));
    // The picture itself pans a little per section, so the background visibly
    // changes as you read rather than only shifting in colour.
    setSceneVar("--channel-step", String(ambient.step));
  }

  var pointerFrame = 0;
  var pointerX = window.innerWidth / 2;
  var pointerY = Math.min(180, window.innerHeight / 3);

  function paintPointer() {
    pointerFrame = 0;
    setSceneVar("--pointer-x", pointerX + "px");
    setSceneVar("--pointer-y", pointerY + "px");
    var shiftX = (pointerX / Math.max(window.innerWidth, 1) - 0.5) * -8;
    var shiftY = (pointerY / Math.max(window.innerHeight, 1) - 0.5) * -5;
    setSceneVar("--scene-x", shiftX.toFixed(2) + "px");
    setSceneVar("--scene-y", shiftY.toFixed(2) + "px");
  }

  var scrollFrame = 0;
  var lastScrollTop = 0;
  var travelled = 0;

  function paintScrollScene() {
    scrollFrame = 0;
    var top = window.pageYOffset || document.documentElement.scrollTop || 0;
    var viewport = Math.max(1, window.innerHeight);
    var maxScroll = Math.max(1, document.documentElement.scrollHeight - viewport);
    var progress = Math.min(1, Math.max(0, top / maxScroll));
    var depth = Math.min(1, top / viewport);
    travelled += Math.abs(top - lastScrollTop);
    lastScrollTop = top;
    // Saturating parallax: quick near the top, then settles, so the image
    // never runs out of slack however long the page is.
    setSceneVar("--scene-shift", (60 * (top / (top + 600))).toFixed(1) + "px");
    setSceneVar("--scroll-progress", progress.toFixed(4));
    setSceneVar("--scroll-depth", depth.toFixed(4));
    setSceneVar("--scene-drift", ((travelled * 0.12) % 1200).toFixed(1) + "px");
    if (top > 24) root.setAttribute("data-scrolled", "true");
    else root.removeAttribute("data-scrolled");
  }

  function requestScrollScene() {
    if (scrollFrame) return;
    scrollFrame = window.requestAnimationFrame(paintScrollScene);
  }

  function watchSectionMoods() {
    if (!("IntersectionObserver" in window)) return;
    var blocks = document.querySelectorAll(
      "body section, body .hero, body .page-header, body footer"
    );
    if (!blocks.length) return;
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          ambient.step = Number(entry.target.getAttribute("data-scene-mood") || 0);
          applyAmbientHue();
        });
      },
      { rootMargin: "-45% 0px -45% 0px" }
    );
    // Spread the palette across the page instead of cycling it, so a short
    // page still ends on amber and a long one never flickers between hues.
    var lastStep = Math.max(1, blocks.length - 1);
    Array.prototype.forEach.call(blocks, function (node, index) {
      var step = Math.round((index / lastStep) * (SCENE_HUES.length - 1));
      node.setAttribute("data-scene-mood", String(step));
      observer.observe(node);
    });
  }

  paintScrollScene();

  if (!reduceMotion) {
    window.addEventListener("scroll", requestScrollScene, { passive: true });
    window.addEventListener("resize", requestScrollScene, { passive: true });
    watchSectionMoods();
    if (finePointer) {
      document.addEventListener(
        "pointermove",
        function (event) {
          pointerX = event.clientX;
          pointerY = event.clientY;
          if (!pointerFrame) pointerFrame = window.requestAnimationFrame(paintPointer);
        },
        { passive: true }
      );
    }
  }

  /* ----------------------------------------------------------------------
     CHANNEL BACKDROPS — the world behind the page comes from the channel.
     Every visit builds a different set of backdrops out of the channel's own
     thumbnails (content/videos.json → i.ytimg.com), each paired with its own
     colour theme, and crossfades to the next one while you read. Nothing is
     paid for and nothing is fetched from a third party beyond YouTube's own
     image CDN, which already hosts the channel's pictures.
     ?bg=0 turns the rotation off; ?bg=static keeps one picture per visit.
     ---------------------------------------------------------------------- */
  var CHANNEL_THEMES = [
    { hue: 34, alt: 12, pos: "center 32%", zoom: 1.18 },
    { hue: 214, alt: 192, pos: "center 46%", zoom: 1.1 },
    { hue: 162, alt: 188, pos: "center 62%", zoom: 1.2 },
    { hue: 274, alt: 308, pos: "center 38%", zoom: 1.14 },
    { hue: 320, alt: 284, pos: "center 54%", zoom: 1.16 },
    { hue: 194, alt: 174, pos: "center 24%", zoom: 1.12 },
  ];
  var CHANNEL_ROTATE_MS = 12000;
  var CHANNEL_KEY = "sgu_backdrop_turn";

  function initChannelBackdrops() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("bg") === "0") return;
    var still = params.get("bg") === "static" || reduceMotion;

    var backdrop = document.createElement("div");
    backdrop.className = "sgu-channel";
    backdrop.setAttribute("aria-hidden", "true");
    var frames = [];
    for (var i = 0; i < 2; i += 1) {
      var frame = document.createElement("div");
      frame.className = "sgu-channel-frame";
      var img = document.createElement("span");
      img.className = "sgu-channel-img";
      frame.appendChild(img);
      backdrop.appendChild(frame);
      frames.push(frame);
    }
    document.body.insertBefore(backdrop, document.body.firstChild);

    var live = 0;
    var themeIndex = 0;
    var pictures = [];
    var urls = [];
    var cursor = 0;
    var candidateAt = 0;
    var inFlight = 0;
    var rotateTimer = 0;
    var started = false;

    // A rotating counter keeps the set moving forward visit after visit
    // instead of re-shuffling into the same few pictures by chance.
    function visitTurn() {
      try {
        var turn = Number(localStorage.getItem(CHANNEL_KEY) || 0) + 1;
        localStorage.setItem(CHANNEL_KEY, String(turn % 100000));
        return turn;
      } catch (error) {
        return Math.floor(Math.random() * 1000);
      }
    }

    function shuffle(list, seed) {
      var out = list.slice();
      var random = seed;
      for (var i = out.length - 1; i > 0; i -= 1) {
        random = (random * 1103515245 + 12345) % 2147483648;
        var swap = Math.abs(random) % (i + 1);
        var keep = out[i];
        out[i] = out[swap];
        out[swap] = keep;
      }
      return out;
    }

    function paint(index, url) {
      var theme = CHANNEL_THEMES[themeIndex % CHANNEL_THEMES.length];
      var img = frames[index].firstChild;
      img.style.backgroundImage = 'url("' + url + '")';
      img.style.setProperty("--channel-pos", theme.pos);
      img.style.setProperty("--channel-zoom", String(theme.zoom));
      themeIndex += 1;
      ambient.themed = true;
      ambient.hue = theme.hue;
      ambient.alt = theme.alt;
      applyAmbientHue();
    }

    function reveal(index) {
      frames.forEach(function (frame, position) {
        frame.classList.toggle("is-live", position === index);
      });
      live = index;
    }

    // Only pictures that actually loaded make it into the playlist, so the
    // backdrop never blanks out mid-visit on a dead thumbnail.
    function fill() {
      if (urls.length >= 4 || candidateAt >= pictures.length || inFlight >= 2) return;
      var entry = pictures[candidateAt];
      candidateAt += 1;
      inFlight += 1;
      loadPicture(entry, function (url) {
        inFlight -= 1;
        if (url) urls.push(url);
        if (!started) {
          if (urls.length) start();
          else fill();
          return;
        }
        // A second picture just became available: (re)arm the rotation.
        schedule();
        if (!url) fill();
      });
    }

    function advance() {
      if (urls.length < 2) return;
      cursor = (cursor + 1) % urls.length;
      var next = live === 0 ? 1 : 0;
      paint(next, urls[cursor]);
      reveal(next);
    }

    function schedule() {
      if (still || urls.length < 2) return;
      window.clearTimeout(rotateTimer);
      rotateTimer = window.setTimeout(function () {
        if (!document.hidden) advance();
        schedule();
      }, CHANNEL_ROTATE_MS);
    }

    function start() {
      if (started || !urls.length) return;
      started = true;
      paint(0, urls[0]);
      reveal(0);
      root.setAttribute("data-channel", "on");
      schedule();
      fill();
    }

    // Load the picture before showing it, and fall back to the smaller
    // thumbnail if the channel has no 1280px frame for that video.
    function loadPicture(entry, next) {
      var full = entry.thumbnail
        ? entry.thumbnail.replace(/\/(hq|sd|mq)default\.jpg$/, "/maxresdefault.jpg")
        : "https://i.ytimg.com/vi/" + entry.sourceId + "/maxresdefault.jpg";
      var small = entry.thumbnail || "https://i.ytimg.com/vi/" + entry.sourceId + "/hqdefault.jpg";
      var image = new Image();
      var settled = false;
      image.onload = function () {
        if (settled) return;
        settled = true;
        next(full);
      };
      image.onerror = function () {
        if (settled) return;
        settled = true;
        if (full === small) {
          next("");
          return;
        }
        var fallback = new Image();
        fallback.onload = function () {
          next(small);
        };
        fallback.onerror = function () {
          next("");
        };
        fallback.src = small;
      };
      image.src = full;
    }

    fetch(new URL("content/videos.json", window.location.href).href, { cache: "force-cache" })
      .then(function (response) {
        return response.ok ? response.json() : null;
      })
      .then(function (data) {
        var items =
          (data && (data.items || data.videos || (Array.isArray(data) ? data : []))) || [];
        var seen = Object.create(null);
        var candidates = items.filter(function (item) {
          if (!item || !item.sourceId || item.hidden || seen[item.sourceId]) return false;
          seen[item.sourceId] = true;
          return true;
        });
        // Long-form videos carry the channel's real artwork; shorts only fill
        // in when there are not enough of them.
        var long = candidates.filter(function (item) {
          return item.type !== "short";
        });
        var shorts = candidates.filter(function (item) {
          return item.type === "short";
        });
        candidates = long.concat(shorts).slice(0, 48);
        if (!candidates.length) return;
        pictures = shuffle(candidates, visitTurn() + 7);
        fill();
        fill();
      })
      .catch(function () {
        // No channel data on this page: the bundled open-world backdrop stays.
      });

    document.addEventListener("visibilitychange", function () {
      if (!started) return;
      if (document.hidden) window.clearTimeout(rotateTimer);
      else schedule();
    });
  }

  initChannelBackdrops();

  /* ----------------------------------------------------------------------
     Original procedural lofi engine. Audio begins only after a user click.
     ---------------------------------------------------------------------- */
  function SGUSound() {
    this.context = null;
    this.master = null;
    this.compressor = null;
    this.noiseSource = null;
    this.crackleSource = null;
    this.chordTimer = 0;
    this.beatTimer = 0;
    this.chordIndex = 0;
    this.beatIndex = 0;
    this.enabled = false;
    this.startPromise = null;
    this.lastHoverAt = 0;
  }

  SGUSound.prototype.ensureContext = async function () {
    if (!this.context) {
      var Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) throw new Error("Web Audio is not supported");
      this.context = new Context();
      this.compressor = this.context.createDynamicsCompressor();
      this.compressor.threshold.value = -24;
      this.compressor.knee.value = 20;
      this.compressor.ratio.value = 5;
      this.compressor.attack.value = 0.012;
      this.compressor.release.value = 0.24;
      this.master = this.context.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.compressor);
      this.compressor.connect(this.context.destination);
    }
    if (this.context.state === "suspended") await this.context.resume();
  };

  SGUSound.prototype.makeNoiseBuffer = function (seconds, smooth) {
    var length = Math.max(1, Math.floor(this.context.sampleRate * seconds));
    var buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    var data = buffer.getChannelData(0);
    var value = 0;
    for (var i = 0; i < length; i += 1) {
      var random = Math.random() * 2 - 1;
      value = smooth ? value * 0.975 + random * 0.025 : random;
      data[i] = value;
    }
    return buffer;
  };

  SGUSound.prototype.startAmbience = function () {
    var context = this.context;

    var noise = context.createBufferSource();
    var noiseFilter = context.createBiquadFilter();
    var noiseGain = context.createGain();
    noise.buffer = this.makeNoiseBuffer(2, true);
    noise.loop = true;
    noiseFilter.type = "lowpass";
    noiseFilter.frequency.value = 620;
    noiseFilter.Q.value = 0.35;
    noiseGain.gain.value = 0.034;
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(this.master);
    noise.start();
    this.noiseSource = noise;

    var crackle = context.createBufferSource();
    var crackleFilter = context.createBiquadFilter();
    var crackleGain = context.createGain();
    crackle.buffer = this.makeNoiseBuffer(1.7, false);
    crackle.loop = true;
    crackleFilter.type = "highpass";
    crackleFilter.frequency.value = 3600;
    crackleGain.gain.value = 0.0028;
    crackle.connect(crackleFilter);
    crackleFilter.connect(crackleGain);
    crackleGain.connect(this.master);
    crackle.start();
    this.crackleSource = crackle;
  };

  SGUSound.prototype.playChord = function () {
    if (!this.enabled || !this.context) return;
    var progressions = [
      [130.81, 164.81, 196.0, 246.94],
      [110.0, 130.81, 164.81, 196.0],
      [87.31, 130.81, 164.81, 196.0],
      [98.0, 123.47, 146.83, 164.81],
    ];
    var notes = progressions[this.chordIndex % progressions.length];
    var now = this.context.currentTime;
    var master = this.master;
    var context = this.context;
    notes.forEach(function (frequency, index) {
      var oscillator = context.createOscillator();
      var filter = context.createBiquadFilter();
      var gain = context.createGain();
      oscillator.type = index % 2 ? "sine" : "triangle";
      oscillator.frequency.value = frequency;
      oscillator.detune.value = (index - 1.5) * 2.2;
      filter.type = "lowpass";
      filter.frequency.value = 900;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.024, now + 0.75);
      gain.gain.exponentialRampToValueAtTime(0.014, now + 2.6);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 4.05);
      oscillator.connect(filter);
      filter.connect(gain);
      gain.connect(master);
      oscillator.start(now);
      oscillator.stop(now + 4.15);
    });
    this.chordIndex += 1;
  };

  SGUSound.prototype.kick = function () {
    var now = this.context.currentTime;
    var oscillator = this.context.createOscillator();
    var gain = this.context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(105, now);
    oscillator.frequency.exponentialRampToValueAtTime(44, now + 0.16);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start(now);
    oscillator.stop(now + 0.22);
  };

  SGUSound.prototype.noiseHit = function (highpass, volume, duration) {
    var now = this.context.currentTime;
    var source = this.context.createBufferSource();
    var filter = this.context.createBiquadFilter();
    var gain = this.context.createGain();
    source.buffer = this.makeNoiseBuffer(duration + 0.05, false);
    filter.type = "highpass";
    filter.frequency.value = highpass;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(now);
    source.stop(now + duration + 0.02);
  };

  SGUSound.prototype.playBeat = function () {
    if (!this.enabled || !this.context) return;
    if (this.beatIndex % 2 === 0) this.kick();
    if (this.beatIndex % 4 === 1 || this.beatIndex % 4 === 3) this.noiseHit(900, 0.022, 0.13);
    this.noiseHit(5200, 0.007, 0.035);
    this.beatIndex = (this.beatIndex + 1) % 4;
  };

  SGUSound.prototype.start = function (startedAt) {
    if (this.enabled) return Promise.resolve();
    if (this.startPromise) return this.startPromise;

    var self = this;
    this.startPromise = (async function () {
      await self.ensureContext();
      if (self.enabled) return;

      // Continue at approximately the same chord/beat position after moving
      // between pages. A full navigation replaces the AudioContext, but the
      // shared start timestamp makes the lofi feel continuous when resumed.
      var elapsedSeconds = Math.max(0, (Date.now() - Number(startedAt || Date.now())) / 1000);
      self.chordIndex = Math.floor(elapsedSeconds / 4.2) % 4;
      self.beatIndex = Math.floor(elapsedSeconds / 0.81) % 4;
      self.enabled = true;
      self.startAmbience();
      self.playChord();
      self.playBeat();
      self.chordTimer = window.setInterval(function () {
        self.playChord();
      }, 4200);
      self.beatTimer = window.setInterval(function () {
        self.playBeat();
      }, 810);
      self.toggleTone();
    })();

    return this.startPromise.finally(function () {
      self.startPromise = null;
    });
  };

  SGUSound.prototype.stop = function () {
    this.enabled = false;
    window.clearInterval(this.chordTimer);
    window.clearInterval(this.beatTimer);
    this.chordTimer = 0;
    this.beatTimer = 0;
    [this.noiseSource, this.crackleSource].forEach(function (source) {
      if (!source) return;
      try {
        source.stop();
      } catch (error) {}
      try {
        source.disconnect();
      } catch (error) {}
    });
    this.noiseSource = null;
    this.crackleSource = null;
    if (this.context && this.context.state === "running") {
      this.context.suspend().catch(function () {});
    }
  };

  SGUSound.prototype.tone = function (startFrequency, endFrequency, duration, volume, type) {
    if (!this.enabled || !this.context || this.context.state !== "running") return;
    var now = this.context.currentTime;
    var oscillator = this.context.createOscillator();
    var gain = this.context.createGain();
    oscillator.type = type || "sine";
    oscillator.frequency.setValueAtTime(startFrequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(this.master);
    oscillator.start(now);
    oscillator.stop(now + duration + 0.01);
  };

  SGUSound.prototype.hover = function () {
    var now = performance.now();
    if (now - this.lastHoverAt < 90) return;
    this.lastHoverAt = now;
    this.tone(650, 820, 0.045, 0.011, "sine");
  };
  SGUSound.prototype.click = function () {
    this.tone(260, 170, 0.075, 0.024, "triangle");
  };
  SGUSound.prototype.hit = function () {
    this.tone(92, 38, 0.14, 0.075, "sine");
    this.noiseHit(260, 0.032, 0.11);
  };
  SGUSound.prototype.toggleTone = function () {
    this.tone(440, 660, 0.12, 0.026, "sine");
    var self = this;
    window.setTimeout(function () {
      self.tone(660, 880, 0.12, 0.02, "sine");
    }, 85);
  };

  var sound = new SGUSound();

  function updateSoundButton() {
    var wanted = soundWanted();
    soundButton.classList.toggle("is-active", wanted);
    soundButton.setAttribute("aria-pressed", String(wanted));

    if (!wanted) {
      soundButton.textContent = "♫";
      soundButton.dataset.label = "Start lofi + sounds";
      soundButton.title = "Start original lofi background and UI sounds";
    } else if (sound.enabled) {
      soundButton.textContent = "♬";
      soundButton.dataset.label = "Stop lofi + sounds";
      soundButton.title = "Stop lofi background and UI sounds on every page";
    } else {
      soundButton.textContent = "▶";
      soundButton.dataset.label = "Resume lofi + sounds";
      soundButton.title = "Sound is on — tap to resume after page navigation";
    }
    soundButton.setAttribute("aria-label", soundButton.title);
  }

  async function resumeWantedSound(showMessage) {
    if (!soundWanted() || sound.enabled) return;
    try {
      await sound.start(soundStartedAt());
      updateSoundButton();
      if (showMessage) showToast("SGU lofi resumed across pages ♬");
    } catch (error) {
      updateSoundButton();
      if (showMessage) showToast("Tap the ▶ sound button to resume");
    }
  }

  updateSoundButton();

  // A user gesture is required on many phones after a full page navigation.
  // Keeping this listener on every page makes the single On/Off preference
  // global while respecting browser autoplay rules.
  if (soundWanted()) {
    document.addEventListener(
      "pointerdown",
      function resumeOnPointer(event) {
        if (event.target.closest && event.target.closest(".sgu-experience-controls")) return;
        resumeWantedSound(false);
      },
      { capture: true, passive: true }
    );
    document.addEventListener(
      "keydown",
      function resumeOnKeyboard() {
        resumeWantedSound(false);
      },
      { capture: true }
    );

    if (navigator.userActivation && navigator.userActivation.hasBeenActive) {
      resumeWantedSound(false);
    }
  }

  soundButton.addEventListener("click", async function () {
    if (sound.enabled) {
      sound.stop();
      setSoundWanted(false);
      updateSoundButton();
      showToast("Vibe sounds off on every page");
      return;
    }

    try {
      if (!soundWanted()) setSoundWanted(true);
      await sound.start(soundStartedAt());
      updateSoundButton();
      showToast("SGU lofi + UI sounds on for every page ♬");
    } catch (error) {
      updateSoundButton();
      showToast("Sound is not supported on this browser");
    }
  });

  var lastHoverTarget = null;
  document.addEventListener(
    "pointerover",
    function (event) {
      if (!sound.enabled || !finePointer) return;
      var target = event.target.closest(
        "a,button,.video-card,.game-card,.loadout-card,.social-card"
      );
      if (!target || target === lastHoverTarget || target.hasAttribute("data-sgu-no-sfx")) return;
      lastHoverTarget = target;
      sound.hover();
    },
    { passive: true }
  );

  document.addEventListener(
    "pointerout",
    function (event) {
      if (lastHoverTarget && !lastHoverTarget.contains(event.relatedTarget)) lastHoverTarget = null;
    },
    { passive: true }
  );

  document.addEventListener("click", function (event) {
    if (!sound.enabled) return;
    var interactive = event.target.closest("a,button");
    if (!interactive || interactive.hasAttribute("data-sgu-no-sfx")) return;
    if (interactive.id === "bossTarget") sound.hit();
    else sound.click();
  });

  document.addEventListener("visibilitychange", function () {
    if (!sound.context || !sound.enabled) return;
    if (document.hidden && sound.context.state === "running") {
      sound.context.suspend().catch(function () {});
    }
    if (!document.hidden && sound.context.state === "suspended") {
      sound.context.resume().catch(function () {});
    }
  });

  /* ----------------------------------------------------------------------
     FLOW — every block eases up into place as it arrives.
     Blocks already on screen at load are shown immediately (in the same
     task, so nothing flashes); everything below the fold starts lowered,
     softened and blurred, then lifts in with a short stagger as you reach
     it. A timer shows anything the observer somehow missed, so no content
     can ever be left invisible.
     ---------------------------------------------------------------------- */
  function initFlowReveals() {
    if (reduceMotion || !("IntersectionObserver" in window)) return;
    var candidates = document.querySelectorAll(
      "body > section, body > main > section, body > footer, body .page, body .about-format, body .quest-card, body .channel-tips"
    );
    if (!candidates.length) return;
    var pending = [];
    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-in");
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.04 }
    );
    var viewport = window.innerHeight;
    Array.prototype.forEach.call(candidates, function (node, index) {
      var rect = node.getBoundingClientRect();
      if (rect.top < viewport * 0.9) {
        // Already in view: no entrance, but still part of the stagger group.
        node.classList.add("sgu-flow", "is-in");
        return;
      }
      node.style.setProperty("--flow-index", String(index % 4));
      node.classList.add("sgu-flow");
      pending.push(node);
      observer.observe(node);
    });
    window.setTimeout(function () {
      pending.forEach(function (node) {
        if (node.classList.contains("is-in")) return;
        if (node.getBoundingClientRect().top < window.innerHeight) {
          node.classList.add("is-in");
          observer.unobserve(node);
        }
      });
    }, 2600);
  }

  /* ----------------------------------------------------------------------
     FLOW — desktop wheel scrolling eases instead of jumping.
     Phones, reduced motion and nested scrollers keep their native behaviour,
     and ?flow=0 turns it off.
     ---------------------------------------------------------------------- */
  var flowScroll = { enabled: false, target: 0, frame: 0, moving: false };

  function maxScrollTop() {
    return Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
  }

  function insideScroller(node) {
    var element = node && node.nodeType === 1 ? node : null;
    while (element && element !== document.body && element !== document.documentElement) {
      var style = window.getComputedStyle(element);
      var overflowY = style && style.overflowY;
      if (
        (overflowY === "auto" || overflowY === "scroll") &&
        element.scrollHeight > element.clientHeight + 4
      )
        return true;
      element = element.parentElement;
    }
    return false;
  }

  function jumpTo(top) {
    try {
      window.scrollTo({ top: top, left: window.pageXOffset, behavior: "instant" });
    } catch (error) {
      window.scrollTo(window.pageXOffset, top);
    }
  }

  function flowTick() {
    flowScroll.frame = 0;
    var current = window.pageYOffset;
    var delta = flowScroll.target - current;
    if (Math.abs(delta) < 1.2) {
      jumpTo(flowScroll.target);
      flowScroll.moving = false;
      return;
    }
    flowScroll.moving = true;
    jumpTo(current + delta * 0.18);
    flowScroll.frame = window.requestAnimationFrame(flowTick);
  }

  function onFlowWheel(event) {
    if (!flowScroll.enabled || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    if (insideScroller(event.target)) return;
    var max = maxScrollTop();
    if (!max) return;
    event.preventDefault();
    var base = flowScroll.moving ? flowScroll.target : window.pageYOffset;
    flowScroll.target = Math.max(0, Math.min(max, base + event.deltaY));
    if (!flowScroll.frame) flowScroll.frame = window.requestAnimationFrame(flowTick);
  }

  function initFlowScroll() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("flow") === "0") return;
    if (reduceMotion || !finePointer) return;
    flowScroll.enabled = true;
    flowScroll.target = window.pageYOffset;
    window.addEventListener("wheel", onFlowWheel, { passive: false });
    window.addEventListener(
      "scroll",
      function () {
        if (!flowScroll.moving) flowScroll.target = window.pageYOffset;
      },
      { passive: true }
    );
    window.addEventListener(
      "resize",
      function () {
        flowScroll.target = Math.min(flowScroll.target, maxScrollTop());
      },
      { passive: true }
    );
  }

  /* ----------------------------------------------------------------------
     FIRST LOOK — one black screen, only on a first visit, with no words on
     it at all. The page is simply black; it opens like a curtain wherever the
     visitor first points or touches (and by itself after a moment for anyone
     who just waits), holds for a couple of seconds, then the black is gone
     for good.
     ?intro=1 replays it, ?intro=0 suppresses it.
     ---------------------------------------------------------------------- */
  var FIRST_LOOK_KEY = "sgu_first_look_v1";
  var FIRST_LOOK_HOLD_MS = 2600;
  var FIRST_LOOK_AUTO_MS = 1100;

  function wantsFirstLook() {
    var params = new URLSearchParams(window.location.search);
    if (params.get("intro") === "0") return false;
    if (params.get("intro") === "1") return true;
    if (reduceMotion) return false;
    try {
      return localStorage.getItem(FIRST_LOOK_KEY) !== "1";
    } catch (error) {
      return false;
    }
  }

  function startFirstLook() {
    var fill = document.createElement("div");
    fill.className = "sgu-first-look-fill";
    fill.setAttribute("aria-hidden", "true");

    // The hole's shadow fills the screen; this wrapper clips its paint to the
    // viewport so huge spreads never cost memory on low-end phones.
    var windowLayer = document.createElement("div");
    windowLayer.className = "sgu-first-look-window";
    windowLayer.setAttribute("aria-hidden", "true");
    var spot = document.createElement("span");
    spot.className = "sgu-first-look-spot";
    windowLayer.appendChild(spot);

    document.body.append(fill, windowLayer);
    // The pre-paint placeholder from theme-init.js is no longer needed.
    root.removeAttribute("data-intro");

    var started = false;
    var finished = false;
    var holdTimer = 0;
    var autoTimer = 0;
    var safetyTimer = 0;

    function paint(x, y) {
      spot.style.setProperty("--look-x", x + "px");
      spot.style.setProperty("--look-y", y + "px");
    }

    function openAt(x, y) {
      paint(x, y);
      if (started || finished) return;
      started = true;
      window.clearTimeout(autoTimer);
      fill.classList.add("is-open");
      spot.classList.add("is-open");
      holdTimer = window.setTimeout(close, FIRST_LOOK_HOLD_MS);
    }

    function onPointer(event) {
      openAt(event.clientX, event.clientY);
    }

    function onTouch(event) {
      var touch = event.touches && event.touches[0];
      if (touch) openAt(touch.clientX, touch.clientY);
    }

    function close() {
      if (finished) return;
      finished = true;
      window.clearTimeout(holdTimer);
      window.clearTimeout(autoTimer);
      window.clearTimeout(safetyTimer);
      try {
        localStorage.setItem(FIRST_LOOK_KEY, "1");
      } catch (error) {}
      fill.classList.add("is-leaving");
      spot.classList.add("is-leaving");
      window.removeEventListener("pointermove", onPointer);
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("touchmove", onTouch);
      window.removeEventListener("touchstart", onTouch);
      window.removeEventListener("keydown", close);
      window.setTimeout(function () {
        fill.remove();
        windowLayer.remove();
      }, 900);
    }

    paint(window.innerWidth / 2, window.innerHeight * 0.42);
    window.addEventListener("pointermove", onPointer, { passive: true });
    window.addEventListener("pointerdown", onPointer, { passive: true });
    window.addEventListener("touchmove", onTouch, { passive: true });
    window.addEventListener("touchstart", onTouch, { passive: true });
    window.addEventListener("keydown", close, { passive: true });
    // If nobody moves, it opens on its own a beat later.
    autoTimer = window.setTimeout(function () {
      openAt(window.innerWidth / 2, window.innerHeight * 0.42);
    }, FIRST_LOOK_AUTO_MS);
    // Nobody gets stuck on a black screen.
    safetyTimer = window.setTimeout(close, 8000);
  }

  initFlowReveals();
  initFlowScroll();
  if (wantsFirstLook()) startFirstLook();
  else root.removeAttribute("data-intro");
})();
