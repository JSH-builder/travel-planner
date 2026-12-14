/* 커플 게임 소리: 배경 음악(반복) + 효과음. 파일 없이 Web Audio로 직접 만듦 (저작권 걱정 없음)
 * const snd = makeSound(audioContext); snd.bgm("fruit"); snd.pop(3); snd.stop();  음소거: snd.setMute(true) (localStorage gameMute) */

const midi = (m) => 440 * 2 ** ((m - 69) / 12);
// 노래: 8분음표 32개(4마디) 멜로디 + 마디별 화음. null = 쉼표
const SONGS = {
  fruit: {
    bpm: 104,
    chords: [[48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50]], // C Am F G
    mel: [72, null, 76, 79, 81, 79, 76, null, 72, null, 74, 76, 74, 72, 69, null,
      69, null, 72, 74, 77, 76, 74, null, 74, 76, 74, 72, 71, null, 67, null],
  },
  match: {
    bpm: 122,
    chords: [[41, 45, 48], [43, 47, 50], [48, 52, 55], [45, 48, 52]], // F G C Am
    mel: [77, null, 77, 76, 74, null, 72, null, 74, null, 74, 76, 79, null, 76, null,
      72, 76, 79, 76, 84, null, 79, null, 81, null, 79, 76, 74, null, 76, null],
    clap: true,
  },
  blocks: {
    bpm: 96,
    chords: [[45, 48, 52], [41, 45, 48], [48, 52, 55], [43, 47, 50]], // Am F C G
    mel: [76, null, 72, null, 74, 76, 79, null, 77, null, 76, 74, 72, null, null, null,
      74, null, 72, null, 71, 72, 74, null, 76, 74, 72, null, 69, null, null, null],
  },
  cart: {
    bpm: 118,
    chords: [[48, 52, 55], [45, 48, 52], [43, 47, 50], [41, 45, 48]], // C Am G F
    mel: [72, null, 74, 76, 79, null, 76, null, 74, null, 72, 74, 76, null, null, null,
      77, null, 76, 74, 72, null, 74, null, 76, null, 74, 72, 71, null, 72, null],
    clap: true,
  },
  stack: {
    bpm: 112,
    chords: [[48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48]], // C G Am F
    mel: [79, null, 76, null, 72, 74, 76, null, 79, null, 74, null, 71, 72, 74, null,
      76, null, 72, null, 69, 71, 72, null, 74, 72, 69, null, 72, null, null, null],
  },
};

export function makeSound(ac) {
  let muted = false;
  try {
    muted = localStorage.getItem("gameMute") === "1";
  } catch {}
  const master = ac.createGain();
  master.gain.value = muted ? 0 : 1;
  master.connect(ac.destination);
  const music = ac.createGain();
  music.gain.value = 0.32;
  music.connect(master);
  const fx = ac.createGain();
  fx.gain.value = 0.9;
  fx.connect(master);
  const noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.6, ac.sampleRate);
  noiseBuf.getChannelData(0).forEach((_, i, a) => (a[i] = Math.random() * 2 - 1));

  function tone(t, f, len, { type = "sine", vol = 0.3, to = null, out = fx, attack = 0.004 } = {}) {
    const o = ac.createOscillator();
    const v = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + len);
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(vol, t + attack);
    v.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(v).connect(out);
    o.start(t);
    o.stop(t + len + 0.03);
  }
  function noise(t, len, { vol = 0.2, hp = 3000, lp = 0, out = fx } = {}) {
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    let node = s;
    if (hp) {
      const f = ac.createBiquadFilter();
      f.type = "highpass";
      f.frequency.value = hp;
      node = node.connect(f);
    }
    if (lp) {
      const f = ac.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = lp;
      node = node.connect(f);
    }
    const v = ac.createGain();
    v.gain.setValueAtTime(vol, t);
    v.gain.exponentialRampToValueAtTime(0.0001, t + len);
    node.connect(v).connect(out);
    s.start(t);
    s.stop(t + len + 0.03);
  }
  /** 마림바 비슷한 소리 (사인 + 배음, 빨리 사라짐) */
  function mallet(t, m, vol = 0.22, out = music) {
    tone(t, midi(m), 0.32, { vol, out });
    tone(t, midi(m) * 4, 0.08, { vol: vol * 0.25, out });
  }

  // ---------- 배경 음악 ----------
  let timer = 0;
  function bgm(name) {
    stopBgm();
    const S = SONGS[name];
    if (!S) return;
    const e8 = 60 / S.bpm / 2;
    let step = 0;
    let at = ac.currentTime + 0.15;
    music.gain.cancelScheduledValues(ac.currentTime);
    music.gain.setValueAtTime(0.32, ac.currentTime);
    timer = setInterval(() => {
      if (at < ac.currentTime) at = ac.currentTime + 0.05; // 화면이 잠깐 멈췄다 오면 밀린 음을 한꺼번에 몰아 치지 않고 지금부터 이어서
      while (at < ac.currentTime + 0.25) {
        const i = step % 32;
        const bar = Math.floor(i / 8);
        const ch = S.chords[bar];
        const n = S.mel[i];
        if (n) mallet(at, n);
        if (i % 4 === 0) { // 한 박에 한 번: 베이스 + 쿵
          tone(at, midi(ch[0] - 12), e8 * 1.8, { type: "triangle", vol: 0.16, out: music });
          if (i % 8 === 0) tone(at, 120, 0.12, { vol: 0.35, to: 50, out: music });
        }
        if (i % 4 === 2) ch.forEach((m) => tone(at, midi(m + 12), 0.14, { vol: 0.035, out: music, type: "triangle" })); // 뒷박 화음
        if (S.clap && i % 8 === 4) noise(at, 0.09, { vol: 0.12, hp: 1500, out: music });
        noise(at, 0.025, { vol: 0.04, hp: 7000, out: music }); // 찰찰
        step++;
        at += e8;
      }
    }, 25);
  }
  function stopBgm() {
    clearInterval(timer);
    timer = 0;
    music.gain.cancelScheduledValues(ac.currentTime);
    music.gain.setTargetAtTime(0, ac.currentTime, 0.08);
  }

  const now = () => ac.currentTime + 0.005;
  return {
    master,
    bgm,
    stopBgm,
    stop() {
      stopBgm();
    },
    get muted() {
      return muted;
    },
    setMute(v) {
      muted = v;
      try {
        localStorage.setItem("gameMute", v ? "1" : "0");
      } catch {}
      master.gain.setTargetAtTime(v ? 0 : 1, ac.currentTime, 0.03);
    },
    // ---------- 효과음 ----------
    drop() { const t = now(); tone(t, 520, 0.12, { vol: 0.25, to: 300 }); }, // 퐁 (떨어뜨림)
    land(force = 0.5) { const t = now(); tone(t, 180, 0.08, { vol: 0.12 * force, to: 120 }); noise(t, 0.03, { vol: 0.05 * force, hp: 1200 }); }, // 톡 (닿음)
    pop(level = 0, chain = 1) { // 뽁 (합쳐짐/터짐): 단계·연쇄가 높을수록 높고 화려하게
      const t = now();
      const base = 380 + level * 55 + (chain - 1) * 60;
      tone(t, base, 0.09, { vol: 0.32, to: base * 2.2 });
      tone(t + 0.03, base * 1.5, 0.12, { vol: 0.14, type: "triangle" });
      noise(t, 0.04, { vol: 0.12, hp: 4000 });
      if (level >= 4 || chain >= 3) [0, 4, 7, 12].forEach((s, k) => tone(t + 0.05 + k * 0.05, midi(76 + s + Math.min(chain, 4)), 0.18, { vol: 0.1 })); // 반짝 아르페지오
    },
    swap() { const t = now(); noise(t, 0.08, { vol: 0.08, hp: 2500 }); tone(t, 600, 0.06, { vol: 0.08, to: 900 }); }, // 슥
    bad() { const t = now(); tone(t, 300, 0.12, { vol: 0.18, to: 200, type: "triangle" }); tone(t + 0.1, 280, 0.12, { vol: 0.15, to: 190, type: "triangle" }); }, // 띠용
    zap() { const t = now(); tone(t, 1600, 0.3, { vol: 0.16, to: 200, type: "sawtooth" }); noise(t, 0.25, { vol: 0.15, hp: 2000 }); }, // 줄 지우기
    tick(hi = false) { tone(now(), hi ? 1500 : 1100, 0.04, { vol: 0.12 }); },
    combo(n) { const t = now(); [0, 4, 7].forEach((s, k) => tone(t + k * 0.06, midi(72 + s + n * 2), 0.15, { vol: 0.14, type: "triangle" })); },
    big() { const t = now(); [0, 4, 7, 12, 16].forEach((s, k) => tone(t + k * 0.07, midi(72 + s), 0.3, { vol: 0.13 })); tone(t, 90, 0.4, { vol: 0.4, to: 45 }); },
    end() { const t = now(); [72, 67, 64, 60].forEach((m, k) => tone(t + k * 0.16, midi(m), 0.3, { vol: 0.2, type: "triangle" })); },
    fanfare() { const t = now(); [60, 64, 67, 72, 76, 79, 84].forEach((m, k) => tone(t + k * 0.07, midi(m), 0.35, { vol: 0.14 })); },
    vroom() { const t = now(); tone(t, 90, 0.38, { type: "sawtooth", vol: 0.08, to: 230 }); tone(t, 140, 0.32, { type: "square", vol: 0.035, to: 340 }); }, // 부릉 (카트 출발)
    honk() { const t = now(); [0, 0.13].forEach((d) => { tone(t + d, 415, 0.1, { type: "square", vol: 0.07 }); tone(t + d, 523, 0.1, { type: "square", vol: 0.05 }); }); }, // 빵빵 (막힘)
    hop(n = 0) { tone(now(), 600 + n * 120, 0.12, { vol: 0.2, to: 1100 + n * 150 }); }, // 폴짝 (탑승)
    whoosh() { const t = now(); noise(t, 0.35, { vol: 0.12, hp: 600, lp: 4000 }); tone(t, 300, 0.35, { vol: 0.1, to: 900, type: "triangle" }); }, // 휭 (출발)
    warn() { tone(now(), 880, 0.08, { vol: 0.08, type: "square" }); },
  };
}
