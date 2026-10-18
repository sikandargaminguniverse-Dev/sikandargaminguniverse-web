/* ========================================================================
   SGU EXPERIENCE
   Theme switcher, lightweight pixel trail and original procedural lofi/SFX.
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
     Pixel pointer trail and subtle background parallax.
     ---------------------------------------------------------------------- */
  var pixelLayer = document.createElement("div");
  pixelLayer.className = "sgu-pixel-layer";
  pixelLayer.setAttribute("aria-hidden", "true");
  document.body.appendChild(pixelLayer);

  var pixelColors = ["#8df5b7", "#62dfff", "#ff73bc", "#ffd36a"];
  var lastX = -100;
  var lastY = -100;
  var lastPixelTime = 0;
  var pointerFrame = 0;
  var pointerX = window.innerWidth / 2;
  var pointerY = Math.min(180, window.innerHeight / 3);

  function paintPointer() {
    pointerFrame = 0;
    root.style.setProperty("--pointer-x", pointerX + "px");
    root.style.setProperty("--pointer-y", pointerY + "px");
    var shiftX = (pointerX / Math.max(window.innerWidth, 1) - 0.5) * -8;
    var shiftY = (pointerY / Math.max(window.innerHeight, 1) - 0.5) * -5;
    root.style.setProperty("--scene-x", shiftX.toFixed(2) + "px");
    root.style.setProperty("--scene-y", shiftY.toFixed(2) + "px");
  }

  function spawnPixel(x, y, burst) {
    if (!finePointer || reduceMotion) return;
    var pixel = document.createElement("span");
    var size = burst ? 7 + Math.random() * 5 : 4 + Math.random() * 5;
    pixel.className = "sgu-pixel";
    pixel.style.left = x - size / 2 + "px";
    pixel.style.top = y - size / 2 + "px";
    pixel.style.width = size + "px";
    pixel.style.height = size + "px";
    pixel.style.setProperty(
      "--pixel-color",
      pixelColors[Math.floor(Math.random() * pixelColors.length)]
    );
    pixel.style.setProperty(
      "--pixel-dx",
      ((Math.random() - 0.5) * (burst ? 42 : 16)).toFixed(1) + "px"
    );
    pixel.style.setProperty(
      "--pixel-dy",
      ((Math.random() - 0.2) * (burst ? 42 : 20)).toFixed(1) + "px"
    );
    pixelLayer.appendChild(pixel);
    pixel.addEventListener(
      "animationend",
      function () {
        pixel.remove();
      },
      { once: true }
    );
  }

  if (finePointer && !reduceMotion) {
    document.addEventListener(
      "pointermove",
      function (event) {
        pointerX = event.clientX;
        pointerY = event.clientY;
        if (!pointerFrame) pointerFrame = window.requestAnimationFrame(paintPointer);

        var distance = Math.hypot(event.clientX - lastX, event.clientY - lastY);
        var now = performance.now();
        if (distance > 12 && now - lastPixelTime > 24) {
          spawnPixel(event.clientX, event.clientY, false);
          lastX = event.clientX;
          lastY = event.clientY;
          lastPixelTime = now;
        }
      },
      { passive: true }
    );

    document.addEventListener(
      "pointerdown",
      function (event) {
        for (var i = 0; i < 7; i += 1) spawnPixel(event.clientX, event.clientY, true);
      },
      { passive: true }
    );
  }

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
})();
