// Zero-dependency Web Audio API tabletop sound engine for Desi Monopoly

// Indian clips are served by jsDelivr (GitHub CDN) so the app server sends
// no audio bytes. The commit is pinned so a file cannot change underneath us.
const CLIP_CDN = "https://cdn.jsdelivr.net/gh/xauravww/desimonopolybot@69f9ba8/miniapp/public/sounds";

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = localStorage.getItem("dm_muted") === "1";
    this.voiceMuted = localStorage.getItem("dm_voice_muted") === "1";
    this.currentSource = null;
    this.currentAudio = null;
    this.speechQueue = [];
    this.speaking = false;
    this.watchdog = null;
    this.failedClips = new Set();
  }

  // Bundled Indian clips in /sounds. A file that fails to load is disabled
  // once, and the synthesized sound takes over from then on.
  clip(name, volume = 0.6) {
    if (this.muted || this.failedClips.has(name)) return false;
    try {
      const audio = new Audio(`${CLIP_CDN}/${name}.mp3`);
      audio.volume = volume;
      audio.preload = "auto";
      let tries = 0;
      audio.addEventListener("error", () => {
        tries += 1;
        if (tries === 1) {
          // CDN blocked or offline: use the copy that ships with the app
          audio.src = `/sounds/${name}.mp3`;
          audio.play().catch(() => {});
        } else {
          this.failedClips.add(name);
        }
      });
      // A blocked autoplay must not disable the clip for the whole session
      audio.play().catch(() => {});
      return true;
    } catch {
      this.failedClips.add(name);
      return false;
    }
  }

  setVoiceMuted(m) {
    this.voiceMuted = Boolean(m);
    localStorage.setItem("dm_voice_muted", this.voiceMuted ? "1" : "0");
    if (this.voiceMuted) this.stopSpeech();
  }

  stopSpeech() {
    this.speechQueue = [];
    this.speaking = false;
    clearTimeout(this.watchdog);
    this.watchdog = null;
    try {
      if (this.currentSource) {
        this.currentSource.onended = null;
        this.currentSource.stop();
        this.currentSource.disconnect();
        this.currentSource = null;
      }
    } catch {}
    try {
      if (this.currentAudio) {
        this.currentAudio.pause();
        this.currentAudio.src = "";
        this.currentAudio = null;
      }
      window.speechSynthesis?.cancel?.();
    } catch {}
  }

  speak(text, persona = "narrator", interrupt = false) {
    if (this.muted || this.voiceMuted) return;
    const clean = String(text || "").replace(/[^\w\s₹.,!?'"-]/g, "").trim().slice(0, 150);
    if (!clean) return;
    if (interrupt) this.stopSpeech();
    if (this.speechQueue.length >= 4) this.speechQueue.shift();
    this.speechQueue.push({ clean, persona });
    if (!this.speaking) this._drainSpeech();
  }

  async _drainSpeech() {
    clearTimeout(this.watchdog);
    this.watchdog = null;
    if (this.muted || this.voiceMuted || this.speechQueue.length === 0) {
      this.speaking = false;
      return;
    }
    this.speaking = true;
    const { clean, persona } = this.speechQueue.shift();
    let advanced = false;
    const next = () => {
      if (advanced) return;
      advanced = true;
      clearTimeout(this.watchdog);
      this.watchdog = null;
      this.currentSource = null;
      this.currentAudio = null;
      setTimeout(() => this._drainSpeech(), 90);
    };

    // Safety watchdog: speaking queue can NEVER permanently deadlock!
    this.watchdog = setTimeout(next, 9000);

    const fallbackBrowser = () => {
      try {
        if (!window.speechSynthesis) return next();
        const u = new SpeechSynthesisUtterance(clean);
        u.lang = "en-IN";
        u.rate = 1.03;
        u.onend = next;
        u.onerror = next;
        window.speechSynthesis.speak(u);
      } catch {
        next();
      }
    };

    const url = `/api/tts?persona=${encodeURIComponent(persona)}&text=${encodeURIComponent(clean)}`;

    // PRIMARY: Play MP3 directly through Web Audio API (same AudioContext that plays dice/hop SFX!)
    // Bypasses HTMLAudioElement autoplay blocks on ALL desktop/mobile browsers & background polls!
    try {
      this.unlock();
      if (this.ctx) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`TTS HTTP ${res.status}`);
        const arr = await res.arrayBuffer();
        const audioBuf = await this.ctx.decodeAudioData(arr);
        if (this.ctx.state === "suspended") {
          await this.ctx.resume().catch(() => {});
        }
        const src = this.ctx.createBufferSource();
        src.buffer = audioBuf;
        const gain = this.ctx.createGain();
        gain.gain.value = 1.0;
        src.connect(gain);
        gain.connect(this.ctx.destination);
        this.currentSource = src;
        src.onended = next;
        src.start(0);
        return;
      }
    } catch {
      // Fall through to HTMLAudio / Web Speech fallback
    }

    // SECONDARY: HTMLAudio fallback
    try {
      const audio = new Audio(url);
      audio.volume = 0.95;
      this.currentAudio = audio;
      audio.onended = next;
      audio.onerror = fallbackBrowser;
      audio.play().catch(fallbackBrowser);
    } catch {
      fallbackBrowser();
    }
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(m) {
    this.muted = Boolean(m);
    localStorage.setItem("dm_muted", this.muted ? "1" : "0");
  }

  tone(freq, dur = 0.12, type = "triangle", gainPeak = 0.14, delay = 0, freqEnd = null) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    }
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  noiseBurst(dur = 0.04, gainPeak = 0.12, delay = 0, bandFreq = 1600) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * dur));
    const buf = this.ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = bandFreq;
    filter.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.value = gainPeak;
    src.connect(filter);
    filter.connect(g);
    g.connect(this.ctx.destination);
    src.start(this.ctx.currentTime + delay);
  }

  click() {
    this.tone(520, 0.05, "triangle", 0.08, 0, 320);
  }

  diceRoll() {
    // Realistic multi-bounce wooden dice clatter
    const offsets = [0, 0.06, 0.11, 0.18, 0.25, 0.34, 0.45];
    offsets.forEach((d, i) => {
      const f = 900 + Math.random() * 1400;
      this.noiseBurst(0.035, 0.18 - i * 0.015, d, f);
      this.tone(180 + Math.random() * 110, 0.03, "square", 0.04, d, 90);
    });
  }

  hop(stepIndex = 0) {
    const pitch = 290 + (stepIndex % 8) * 32;
    this.tone(pitch, 0.065, "triangle", 0.13, 0, pitch * 1.18);
    this.noiseBurst(0.02, 0.05, 0, 1200);
  }

  passGo() {
    if (this.clip("horn", 0.5)) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(f, 0.22, "triangle", 0.12, i * 0.075);
    });
  }

  buy() {
    if (this.clip("wow", 0.5)) return;
    // Cash register ka-ching!
    this.tone(1046.5, 0.12, "sine", 0.14, 0);
    this.tone(1567.98, 0.34, "sine", 0.16, 0.06);
    this.noiseBurst(0.05, 0.07, 0, 3800);
  }

  rent() {
    if (this.clip("oops", 0.55)) return;
    this.tone(440, 0.13, "sawtooth", 0.07, 0, 310);
    this.tone(310, 0.22, "sawtooth", 0.07, 0.11, 190);
  }

  build() {
    this.noiseBurst(0.04, 0.16, 0, 650);
    this.tone(180, 0.08, "triangle", 0.18, 0, 95);
    this.noiseBurst(0.04, 0.16, 0.12, 750);
    this.tone(240, 0.09, "triangle", 0.16, 0.12, 120);
    this.tone(784, 0.2, "sine", 0.09, 0.22);
  }

  kismat() {
    if (this.clip("tunak", 0.5)) return;
    [587.33, 739.99, 880, 1174.66, 1479.98].forEach((f, i) => {
      this.tone(f, 0.24, "sine", 0.1, i * 0.055);
    });
  }

  chanda() {
    if (this.clip("sajjan", 0.5)) return;
    [392, 523.25, 659.25, 783.99].forEach((f, i) => {
      this.tone(f, 0.26, "triangle", 0.11, i * 0.07);
    });
  }

  jail() {
    if (this.clip("drama", 0.5)) return;
    this.tone(680, 0.16, "sawtooth", 0.08, 0, 440);
    this.tone(680, 0.16, "sawtooth", 0.08, 0.18, 440);
    this.tone(560, 0.25, "sawtooth", 0.07, 0.36, 300);
  }

  // Out of THANA: doubles, bail or a VIP pass. Own bright gate-open chime.
  jailOut() {
    [392, 587.33, 783.99, 1174.66].forEach((f, i) => this.tone(f, 0.18, "sine", 0.12, i * 0.06));
    this.noiseBurst(0.05, 0.06, 0.24, 2600);
  }

  // Still locked in THANA: the table laughs, then a dull wooden thud.
  jailStuck() {
    this.clip("laugh", 0.42);
    this.tone(220, 0.15, "square", 0.07, 0.05, 150);
    this.tone(160, 0.26, "square", 0.06, 0.2, 110);
  }

  doubleRoll() {
    [783.99, 1046.5].forEach((f, i) => this.tone(f, 0.12, "triangle", 0.1, i * 0.06));
  }

  // Tax or a card charge: a small sad slide, its own voice.
  tax() {
    this.tone(349.23, 0.18, "sine", 0.1, 0, 261.63);
    this.tone(261.63, 0.28, "sine", 0.09, 0.17, 174.61);
  }

  // Someone scooped the Chai Tapri pot: a coin cascade of its own.
  potWon() {
    [1046.5, 1318.5, 1567.98, 2093].forEach((f, i) => this.tone(f, 0.1, "triangle", 0.1, i * 0.05));
    this.tone(523.25, 0.3, "sine", 0.12, 0.18);
    this.noiseBurst(0.04, 0.06, 0.02, 4200);
  }

  // Full set owned: its own rising prize chime, no shared clip.
  monopoly() {
    [659.25, 830.61, 1046.5, 1318.5, 1567.98].forEach((f, i) => {
      this.tone(f, 0.24, "sine", 0.13, i * 0.07);
    });
    this.noiseBurst(0.05, 0.07, 0.4, 3200);
  }

  sell() {
    this.tone(320, 0.1, "triangle", 0.1, 0, 220);
    this.noiseBurst(0.03, 0.09, 0.05, 900);
  }

  mortgage() {
    this.tone(260, 0.14, "sawtooth", 0.06, 0, 180);
    this.noiseBurst(0.04, 0.1, 0.05, 520);
  }

  unmortgage() {
    [523.25, 659.25].forEach((f, i) => this.tone(f, 0.15, "sine", 0.1, i * 0.07));
  }

  // A debt is due, or the bank is taking assets.
  debt() {
    this.tone(300, 0.18, "square", 0.08, 0, 200);
    this.tone(240, 0.22, "square", 0.07, 0.2, 160);
  }

  // Bankrupt: a long falling sigh, kept apart from the THANA sound.
  bankrupt() {
    this.tone(329.63, 0.24, "sine", 0.1, 0, 246.94);
    this.tone(246.94, 0.3, "sine", 0.09, 0.22, 164.81);
    this.tone(164.81, 0.6, "sine", 0.08, 0.52, 82.41);
  }

  // A debt got cleared: light two-note chime.
  payOk() {
    this.tone(659.25, 0.11, "sine", 0.09, 0);
    this.tone(880, 0.16, "sine", 0.09, 0.09);
  }

  join() {
    this.tone(587.33, 0.09, "sine", 0.09, 0);
    this.tone(880, 0.12, "sine", 0.08, 0.07);
  }

  // Small tick when a token stops on a tile, so the table hears the landing.
  land() {
    this.tone(660, 0.07, "triangle", 0.09, 0, 520);
    this.noiseBurst(0.02, 0.04, 0, 1500);
  }

  leave() {
    this.tone(523.25, 0.12, "sine", 0.09, 0);
    this.tone(392, 0.18, "sine", 0.08, 0.1);
  }

  win() {
    if (this.clip("jaihind", 0.7)) return;
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this.tone(f, 0.45, "triangle", 0.14, i * 0.09);
    });
  }

}

window.dmSfx = new SoundEngine();
