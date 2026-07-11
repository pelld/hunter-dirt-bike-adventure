(() => {
  "use strict";

  const canvas = document.getElementById("gameCanvas");
  const ctx = canvas.getContext("2d");

  const startPanel = document.getElementById("startPanel");
  const finishPanel = document.getElementById("finishPanel");
  const startButton = document.getElementById("startButton");
  const restartButton = document.getElementById("restartButton");
  const soundButton = document.getElementById("soundButton");
  const finishTitle = document.getElementById("finishTitle");
  const finishMessage = document.getElementById("finishMessage");

  const leftButton = document.getElementById("leftButton");
  const rightButton = document.getElementById("rightButton");
  const goButton = document.getElementById("goButton");
  const trickButton = document.getElementById("trickButton");

  const W = canvas.width;
  const H = canvas.height;
  const HORIZON = 190;
  const PLAYER_Y = 445;
  const TRACK_BOTTOM_HALF = 360;
  const TRACK_TOP_HALF = 58;

  const controls = {
    left: false,
    right: false,
    go: false
  };

  const state = {
    running: false,
    finished: false,
    time: 0,
    distance: 0,
    score: 0,
    stars: 0,
    tricks: 0,
    speed: 0,
    maxSpeed: 1,
    playerX: 0,
    playerLean: 0,
    jumpHeight: 0,
    jumpVelocity: 0,
    rotation: 0,
    trickPose: 0,
    trickLabel: "",
    trickTimer: 0,
    combo: 0,
    shake: 0,
    message: "",
    messageTimer: 0,
    entities: [],
    spawnTimer: 0,
    nextRampDistance: 8,
    best: Number(localStorage.getItem("hunterDirtBikeBest") || 0)
  };

  let lastTime = performance.now();
  let audioContext = null;
  let engineOsc = null;
  let engineGain = null;
  let soundOn = true;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const lerp = (a, b, t) => a + (b - a) * t;
  const random = (min, max) => Math.random() * (max - min) + min;

  function roundedRect(x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function ensureAudio() {
    if (!soundOn || audioContext) return;

    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audioContext.createOscillator();
    engineGain = audioContext.createGain();

    engineOsc.type = "sawtooth";
    engineOsc.frequency.value = 65;
    engineGain.gain.value = 0;

    engineOsc.connect(engineGain);
    engineGain.connect(audioContext.destination);
    engineOsc.start();
  }

  function updateEngineSound() {
    if (!audioContext || !engineOsc || !engineGain) return;

    const now = audioContext.currentTime;
    const throttle = controls.go && state.running ? 1 : 0;
    const targetGain = soundOn && state.running ? 0.018 + state.speed * 0.018 + throttle * 0.012 : 0;
    const targetFrequency = 55 + state.speed * 95 + throttle * 35 + Math.sin(state.time * 22) * 3;

    engineGain.gain.setTargetAtTime(targetGain, now, 0.05);
    engineOsc.frequency.setTargetAtTime(targetFrequency, now, 0.04);
  }

  function playBleep(frequency, duration, volume = 0.07, type = "sine") {
    if (!soundOn) return;
    ensureAudio();
    if (!audioContext) return;

    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    const now = audioContext.currentTime;

    osc.type = type;
    osc.frequency.setValueAtTime(frequency, now);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(audioContext.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function setMessage(text, seconds = 1.4) {
    state.message = text;
    state.messageTimer = seconds;
  }

  function resetGame() {
    state.running = true;
    state.finished = false;
    state.time = 0;
    state.distance = 0;
    state.score = 0;
    state.stars = 0;
    state.tricks = 0;
    state.speed = 0.05;
    state.playerX = 0;
    state.playerLean = 0;
    state.jumpHeight = 0;
    state.jumpVelocity = 0;
    state.rotation = 0;
    state.trickPose = 0;
    state.trickLabel = "";
    state.trickTimer = 0;
    state.combo = 0;
    state.shake = 0;
    state.message = "Rev to get moving!";
    state.messageTimer = 2;
    state.entities = [];
    state.spawnTimer = 0.4;
    state.nextRampDistance = 6;

    startPanel.classList.add("hidden");
    finishPanel.classList.add("hidden");

    ensureAudio();
    if (audioContext?.state === "suspended") audioContext.resume();
  }

  function finishGame() {
    state.running = false;
    state.finished = true;
    state.speed = 0;

    if (state.score > state.best) {
      state.best = state.score;
      localStorage.setItem("hunterDirtBikeBest", String(state.best));
      finishTitle.textContent = "New best score!";
    } else {
      finishTitle.textContent = "Brilliant riding!";
    }

    finishMessage.textContent =
      `Hunter collected ${state.stars} stars, landed ${state.tricks} tricks and scored ${state.score} points.`;

    finishPanel.classList.remove("hidden");
    playBleep(523, 0.18, 0.08);
    setTimeout(() => playBleep(659, 0.18, 0.08), 140);
    setTimeout(() => playBleep(784, 0.35, 0.09), 280);
  }

  function addEntity(type, lane = random(-0.8, 0.8)) {
    state.entities.push({
      type,
      lane,
      depth: 1.02,
      hit: false,
      wobble: random(0, Math.PI * 2),
      variant: Math.random()
    });
  }

  function spawnEntity() {
    const roll = Math.random();

    if (state.distance >= state.nextRampDistance) {
      addEntity("ramp", random(-0.55, 0.55));
      state.nextRampDistance += random(10, 15);
      return;
    }

    if (roll < 0.35) {
      addEntity("star", random(-0.78, 0.78));
    } else if (roll < 0.57) {
      addEntity("puddle", random(-0.72, 0.72));
    } else if (roll < 0.72) {
      addEntity("sheep", random(-0.7, 0.7));
    } else if (roll < 0.88) {
      addEntity("stone", random(-0.75, 0.75));
    } else {
      addEntity("star", random(-0.75, 0.75));
      addEntity("star", random(-0.75, 0.75));
    }
  }

  function screenPosition(entity) {
    const progress = clamp(1 - entity.depth, 0, 1);
    const curved = progress * progress;
    const y = HORIZON + curved * (PLAYER_Y - HORIZON + 30);
    const halfWidth = lerp(TRACK_TOP_HALF, TRACK_BOTTOM_HALF, curved);
    const x = W / 2 + entity.lane * halfWidth;
    const scale = lerp(0.12, 1.08, curved);
    return { x, y, scale, progress, halfWidth };
  }

  function doTrick() {
    if (!state.running) return;

    if (state.jumpHeight > 15) {
      const names = ["STAR JUMP!", "NO-HANDER!", "SUPERMAN!", "SKY HIGH!"];
      const name = names[Math.floor(Math.random() * names.length)];
      state.trickPose = 1;
      state.trickLabel = name;
      state.trickTimer = 0.65;
      state.combo += 1;
      state.score += 150 * state.combo;
      setMessage(`${name} +${150 * state.combo}`, 1.1);
      playBleep(660 + state.combo * 55, 0.16, 0.06, "square");
    } else {
      setMessage("Hit a ramp first!", 1.0);
      playBleep(180, 0.1, 0.035);
    }
  }

  function update(dt) {
    state.time += dt;

    if (!state.running) {
      updateEngineSound();
      return;
    }

    if (controls.go) {
      state.speed += dt * 0.62;
    } else {
      state.speed -= dt * 0.2;
    }
    state.speed = clamp(state.speed, 0, state.maxSpeed);

    const airborne = state.jumpHeight > 0.1;

    let steering = 0;
    if (controls.left) steering -= 1;
    if (controls.right) steering += 1;

    if (airborne) {
      state.rotation += steering * dt * 4.8;
      state.playerLean = lerp(state.playerLean, steering * 0.55, 0.12);
    } else {
      state.playerX += steering * dt * (0.72 + state.speed * 0.62);
      state.playerX = clamp(state.playerX, -0.88, 0.88);
      state.playerLean = lerp(state.playerLean, steering * 0.42, 0.16);
      state.rotation = lerp(state.rotation, 0, 0.12);
      state.combo = 0;
    }

    if (steering === 0) {
      state.playerLean = lerp(state.playerLean, 0, 0.12);
    }

    state.distance += state.speed * dt * 3.5;

    if (state.distance >= 100) {
      finishGame();
      return;
    }

    if (state.jumpHeight > 0 || state.jumpVelocity > 0) {
      state.jumpVelocity -= 430 * dt;
      state.jumpHeight += state.jumpVelocity * dt;

      if (state.jumpHeight <= 0) {
        const turns = Math.abs(state.rotation) / (Math.PI * 2);
        const fullSpins = Math.floor(turns + 0.15);

        state.jumpHeight = 0;
        state.jumpVelocity = 0;
        state.trickPose = 0;

        if (fullSpins > 0) {
          const reward = fullSpins * 300;
          state.score += reward;
          state.tricks += fullSpins;
          setMessage(`${fullSpins} full spin${fullSpins > 1 ? "s" : ""}! +${reward}`, 1.4);
          playBleep(740, 0.14, 0.07, "square");
          setTimeout(() => playBleep(880, 0.18, 0.06, "square"), 90);
        } else if (Math.abs(state.rotation) > 1.1) {
          state.score += 100;
          state.tricks += 1;
          setMessage("Nice trick! +100", 1.2);
          playBleep(700, 0.18, 0.06);
        }

        state.rotation = 0;
      }
    }

    if (state.trickTimer > 0) {
      state.trickTimer -= dt;
      if (state.trickTimer <= 0) state.trickPose = 0;
    }

    state.spawnTimer -= dt * (0.45 + state.speed);
    if (state.spawnTimer <= 0) {
      spawnEntity();
      state.spawnTimer = random(0.62, 1.05);
    }

    const movement = dt * (0.11 + state.speed * 0.42);

    state.entities.forEach((entity) => {
      entity.depth -= movement;
      entity.wobble += dt * 3;

      const pos = screenPosition(entity);
      const horizontalDistance = Math.abs(entity.lane - state.playerX);

      if (!entity.hit && pos.progress > 0.81 && pos.progress < 0.98 && horizontalDistance < 0.19) {
        entity.hit = true;

        if (entity.type === "ramp") {
          if (!airborne && state.speed > 0.18) {
            state.jumpVelocity = 250 + state.speed * 115;
            state.jumpHeight = 1;
            state.rotation = 0;
            state.score += 75;
            setMessage("RAMP! Do a trick!", 1.2);
            playBleep(250, 0.13, 0.05, "square");
            setTimeout(() => playBleep(420, 0.16, 0.05, "square"), 70);
          }
        } else if (entity.type === "star") {
          state.stars += 1;
          state.score += 100;
          setMessage("Star collected! +100", 0.8);
          playBleep(880, 0.16, 0.065);
        } else if (!airborne) {
          state.speed *= 0.45;
          state.shake = 0.45;
          state.score = Math.max(0, state.score - 25);

          const messages = {
            puddle: "Splash! Keep going!",
            sheep: "Baa! Gently around the sheep!",
            stone: "Bump! You're okay!"
          };
          setMessage(messages[entity.type], 1.1);
          playBleep(115, 0.2, 0.05, "sawtooth");
        }
      }
    });

    state.entities = state.entities.filter((entity) => entity.depth > -0.08 && !(entity.hit && entity.type === "star"));

    if (state.shake > 0) state.shake -= dt;
    if (state.messageTimer > 0) state.messageTimer -= dt;

    updateEngineSound();
  }

  function drawSkyAndLandscape() {
    const sky = ctx.createLinearGradient(0, 0, 0, HORIZON + 120);
    sky.addColorStop(0, "#9edfff");
    sky.addColorStop(1, "#eef9d6");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = "#fff5b6";
    ctx.beginPath();
    ctx.arc(800, 74, 44, 0, Math.PI * 2);
    ctx.fill();

    drawCloud(135, 78, 1.05);
    drawCloud(520, 55, 0.78);

    drawHillLayer("#6e9b70", 0.42, 38, 0.9);
    drawHillLayer("#4f7f58", 0.66, 28, 1.4);
    drawHillLayer("#315f45", 0.86, 18, 2.1);

    ctx.fillStyle = "#6d8f4e";
    ctx.fillRect(0, HORIZON, W, H - HORIZON);

    drawHeather();
    drawStoneWalls();
  }

  function drawCloud(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = "rgba(255,255,255,0.86)";
    ctx.beginPath();
    ctx.arc(-32, 3, 20, 0, Math.PI * 2);
    ctx.arc(-8, -8, 28, 0, Math.PI * 2);
    ctx.arc(22, 2, 22, 0, Math.PI * 2);
    ctx.arc(0, 10, 31, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawHillLayer(colour, baseFactor, amplitude, frequency) {
    const baseY = HORIZON * baseFactor + 38;
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(0, HORIZON + 35);
    for (let x = 0; x <= W; x += 20) {
      const y = baseY - Math.sin(x / (110 / frequency)) * amplitude - Math.sin(x / (54 / frequency)) * amplitude * 0.24;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, HORIZON + 45);
    ctx.lineTo(0, HORIZON + 45);
    ctx.closePath();
    ctx.fill();
  }

  function drawHeather() {
    ctx.fillStyle = "#87517f";
    for (let i = 0; i < 60; i++) {
      const x = (i * 149 + 33) % W;
      const y = HORIZON + 30 + ((i * 83) % 145);
      const size = 2 + ((i * 17) % 5);
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawStoneWalls() {
    ctx.strokeStyle = "#aa9d77";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, HORIZON + 100);
    ctx.lineTo(280, HORIZON + 80);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(W, HORIZON + 110);
    ctx.lineTo(W - 285, HORIZON + 82);
    ctx.stroke();

    ctx.strokeStyle = "#756d57";
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const x1 = i * 40;
      const x2 = W - i * 40;
      ctx.beginPath();
      ctx.moveTo(x1, HORIZON + 102 - i * 3);
      ctx.lineTo(x1 + 22, HORIZON + 98 - i * 3);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, HORIZON + 110 - i * 4);
      ctx.lineTo(x2 - 22, HORIZON + 106 - i * 4);
      ctx.stroke();
    }
  }

  function drawTrack() {
    const track = ctx.createLinearGradient(0, HORIZON, 0, H);
    track.addColorStop(0, "#a88055");
    track.addColorStop(1, "#7d5335");

    ctx.fillStyle = track;
    ctx.beginPath();
    ctx.moveTo(W / 2 - TRACK_TOP_HALF, HORIZON);
    ctx.lineTo(W / 2 + TRACK_TOP_HALF, HORIZON);
    ctx.lineTo(W / 2 + TRACK_BOTTOM_HALF, H);
    ctx.lineTo(W / 2 - TRACK_BOTTOM_HALF, H);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = "rgba(255, 232, 179, 0.36)";
    ctx.lineWidth = 5;
    ctx.setLineDash([18, 18]);
    ctx.beginPath();
    ctx.moveTo(W / 2, HORIZON + 4);
    ctx.lineTo(W / 2, H);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = "#e5c394";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(W / 2 - TRACK_TOP_HALF, HORIZON);
    ctx.lineTo(W / 2 - TRACK_BOTTOM_HALF, H);
    ctx.moveTo(W / 2 + TRACK_TOP_HALF, HORIZON);
    ctx.lineTo(W / 2 + TRACK_BOTTOM_HALF, H);
    ctx.stroke();
  }

  function drawEntity(entity) {
    const { x, y, scale } = screenPosition(entity);
    if (scale <= 0.12 || y > H + 70) return;

    ctx.save();
    ctx.translate(x, y);

    if (entity.type === "star") {
      if (entity.hit) {
        ctx.restore();
        return;
      }
      ctx.translate(0, Math.sin(entity.wobble) * 6 * scale);
      ctx.rotate(entity.wobble * 0.4);
      drawStar(0, 0, 18 * scale, 8 * scale, 5);
      ctx.fillStyle = "#ffd83d";
      ctx.fill();
      ctx.strokeStyle = "#ad6a1d";
      ctx.lineWidth = 3 * scale;
      ctx.stroke();
    }

    if (entity.type === "ramp") {
      ctx.scale(scale, scale);
      ctx.fillStyle = "#915b32";
      ctx.beginPath();
      ctx.moveTo(-52, 24);
      ctx.lineTo(52, 24);
      ctx.lineTo(34, -18);
      ctx.lineTo(-34, -18);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "#57351f";
      ctx.lineWidth = 5;
      ctx.stroke();

      ctx.fillStyle = "#f0bb5e";
      for (let i = -2; i <= 2; i++) {
        ctx.fillRect(i * 17 - 5, -16, 10, 36);
      }
    }

    if (entity.type === "puddle") {
      ctx.scale(scale, scale);
      ctx.fillStyle = "#4aa8ca";
      ctx.beginPath();
      ctx.ellipse(0, 10, 48, 18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.5)";
      ctx.beginPath();
      ctx.ellipse(-12, 6, 17, 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    if (entity.type === "stone") {
      ctx.scale(scale, scale);
      ctx.fillStyle = "#827d72";
      ctx.beginPath();
      ctx.moveTo(-32, 18);
      ctx.lineTo(-24, -16);
      ctx.lineTo(2, -28);
      ctx.lineTo(30, -10);
      ctx.lineTo(34, 18);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = "#514e49";
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    if (entity.type === "sheep") {
      ctx.scale(scale, scale);
      const bob = Math.sin(entity.wobble) * 2;
      ctx.translate(0, bob);

      ctx.fillStyle = "#f7f2e3";
      for (const [sx, sy, sr] of [[-20,0,20],[0,-6,23],[20,1,19],[-5,9,22]]) {
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = "#3e413e";
      ctx.beginPath();
      ctx.ellipse(28, -8, 13, 15, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(-18, 16, 7, 22);
      ctx.fillRect(15, 15, 7, 23);

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(32, -12, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawStar(cx, cy, outerRadius, innerRadius, points) {
    let rotation = -Math.PI / 2;
    const step = Math.PI / points;

    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(rotation) * outerRadius, cy + Math.sin(rotation) * outerRadius);

    for (let i = 0; i < points; i++) {
      rotation += step;
      ctx.lineTo(cx + Math.cos(rotation) * innerRadius, cy + Math.sin(rotation) * innerRadius);
      rotation += step;
      ctx.lineTo(cx + Math.cos(rotation) * outerRadius, cy + Math.sin(rotation) * outerRadius);
    }

    ctx.closePath();
  }


  function drawBike() {
    const trackHalfAtPlayer = TRACK_BOTTOM_HALF * 0.86;
    const x = W / 2 + state.playerX * trackHalfAtPlayer;
    const y = PLAYER_Y - state.jumpHeight;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(state.rotation + state.playerLean * 0.2);
    ctx.scale(1.02, 1.02);

    const bounce = state.jumpHeight === 0 && state.speed > 0.2 ? Math.sin(state.time * 18) * 1.1 : 0;
    ctx.translate(0, bounce);

    const pose = state.trickPose;
    const wheelSpin = state.time * (6 + state.speed * 8);

    // Wheels in a forward-facing / uphill orientation
    ctx.fillStyle = "#26342d";
    ctx.beginPath();
    ctx.ellipse(-14, 20, 14, 18, 0, 0, Math.PI * 2);
    ctx.ellipse(14, 20, 14, 18, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#a9b4ae";
    ctx.lineWidth = 3;
    for (const [wx, rx, ry] of [[-14, 6, 10], [14, 6, 10]]) {
      ctx.beginPath();
      ctx.ellipse(wx, 20, rx, ry, wheelSpin, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(wx, 20, rx, ry, wheelSpin + Math.PI / 2, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Bike frame
    ctx.strokeStyle = "#e25b28";
    ctx.lineWidth = 8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-14, 20);
    ctx.lineTo(-8, -2);
    ctx.lineTo(8, -2);
    ctx.lineTo(14, 20);
    ctx.moveTo(-8, -2);
    ctx.lineTo(0, 10);
    ctx.lineTo(8, -2);
    ctx.stroke();

    ctx.fillStyle = "#f59436";
    roundedRect(-16, -13, 32, 13, 7);
    ctx.fill();

    // Handlebars
    ctx.strokeStyle = "#243027";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.lineTo(0, -18);
    ctx.moveTo(-10, -18);
    ctx.lineTo(10, -18);
    ctx.stroke();

    // Rider
    ctx.save();
    ctx.translate(0, -8);

    ctx.fillStyle = "#245fbc";
    roundedRect(-12, -32, 24, 28, 8);
    ctx.fill();

    ctx.strokeStyle = "#f3c49f";
    ctx.lineWidth = 7;
    ctx.lineCap = "round";

    if (pose) {
      // arms out for tricks
      ctx.beginPath();
      ctx.moveTo(-4, -23);
      ctx.lineTo(-30, -34);
      ctx.moveTo(4, -23);
      ctx.lineTo(30, -34);
      ctx.stroke();

      ctx.strokeStyle = "#27332c";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-5, -4);
      ctx.lineTo(-28, 18);
      ctx.moveTo(5, -4);
      ctx.lineTo(28, 18);
      ctx.stroke();
    } else {
      // hands on bars, legs on bike
      ctx.beginPath();
      ctx.moveTo(-4, -23);
      ctx.lineTo(-10, -18);
      ctx.moveTo(4, -23);
      ctx.lineTo(10, -18);
      ctx.stroke();

      ctx.strokeStyle = "#27332c";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(-5, -4);
      ctx.lineTo(-12, 18);
      ctx.moveTo(5, -4);
      ctx.lineTo(12, 18);
      ctx.stroke();
    }

    // Head and helmet looking up the track
    ctx.fillStyle = "#f3c49f";
    ctx.beginPath();
    ctx.arc(0, -42, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#f3d33f";
    ctx.beginPath();
    ctx.arc(0, -44, 15, Math.PI, Math.PI * 2);
    ctx.lineTo(15, -42);
    ctx.lineTo(-15, -42);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#f3d33f";
    roundedRect(-13, -46, 26, 12, 5);
    ctx.fill();

    ctx.fillStyle = "#1d2a23";
    roundedRect(-12, -43, 24, 5, 3);
    ctx.fill();

    ctx.restore();

    // Exhaust flame straight back/down the track
    if (controls.go && state.running) {
      ctx.fillStyle = "#f8d34c";
      ctx.beginPath();
      ctx.moveTo(0, 30);
      ctx.lineTo(-6, 44 + Math.random() * 8);
      ctx.lineTo(6, 44 + Math.random() * 8);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#ef7135";
      ctx.beginPath();
      ctx.moveTo(0, 31);
      ctx.lineTo(-4, 40 + Math.random() * 6);
      ctx.lineTo(4, 40 + Math.random() * 6);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();

    if (state.trickTimer > 0 && state.trickLabel) {
      ctx.save();
      ctx.translate(x, y - 100);
      ctx.rotate(-0.03);
      ctx.font = '800 28px "Baloo 2", sans-serif';
      ctx.textAlign = "center";
      ctx.lineWidth = 7;
      ctx.strokeStyle = "#173127";
      ctx.strokeText(state.trickLabel, 0, 0);
      ctx.fillStyle = "#ffdb38";
      ctx.fillText(state.trickLabel, 0, 0);
      ctx.restore();
    }
  }


  function drawHud() {
    ctx.save();

    roundedRect(18, 16, 250, 78, 18);
    ctx.fillStyle = "rgba(255,248,223,0.94)";
    ctx.fill();
    ctx.strokeStyle = "#173127";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = "#173127";
    ctx.font = '800 22px "Baloo 2", sans-serif';
    ctx.fillText(`⭐ ${state.stars}`, 34, 47);
    ctx.fillText(`SCORE ${state.score}`, 105, 47);
    ctx.font = '700 16px "Nunito", sans-serif';
    ctx.fillText(`BEST ${state.best}`, 105, 74);

    roundedRect(W - 285, 16, 267, 78, 18);
    ctx.fillStyle = "rgba(255,248,223,0.94)";
    ctx.fill();
    ctx.strokeStyle = "#173127";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.font = '800 18px "Baloo 2", sans-serif';
    ctx.fillText("FINISH", W - 258, 43);

    roundedRect(W - 258, 55, 220, 18, 9);
    ctx.fillStyle = "#d7dcc8";
    ctx.fill();

    const progress = clamp(state.distance / 100, 0, 1);
    roundedRect(W - 258, 55, 220 * progress, 18, 9);
    ctx.fillStyle = "#f08a36";
    ctx.fill();

    ctx.restore();

    if (state.messageTimer > 0 && state.message) {
      ctx.save();
      ctx.font = '800 26px "Baloo 2", sans-serif';
      const width = ctx.measureText(state.message).width + 42;
      roundedRect(W / 2 - width / 2, 112, width, 50, 18);
      ctx.fillStyle = "rgba(255,248,223,0.95)";
      ctx.fill();
      ctx.strokeStyle = "#173127";
      ctx.lineWidth = 4;
      ctx.stroke();

      ctx.textAlign = "center";
      ctx.fillStyle = "#173127";
      ctx.fillText(state.message, W / 2, 145);
      ctx.restore();
    }

    if (state.speed < 0.08 && state.running) {
      ctx.save();
      ctx.font = '800 24px "Baloo 2", sans-serif';
      ctx.textAlign = "center";
      ctx.fillStyle = "#fff8df";
      ctx.lineWidth = 7;
      ctx.strokeStyle = "#173127";
      ctx.strokeText("Hold REV & GO!", W / 2, H - 24);
      ctx.fillText("Hold REV & GO!", W / 2, H - 24);
      ctx.restore();
    }
  }

  function draw() {
    ctx.save();

    if (state.shake > 0) {
      ctx.translate(random(-6, 6), random(-4, 4));
    }

    drawSkyAndLandscape();
    drawTrack();

    const ordered = [...state.entities].sort((a, b) => b.depth - a.depth);
    ordered.forEach(drawEntity);

    drawBike();
    drawHud();

    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min((now - lastTime) / 1000, 0.035);
    lastTime = now;

    update(dt);
    draw();
    requestAnimationFrame(loop);
  }

  function setControl(name, pressed, button) {
    controls[name] = pressed;
    button?.classList.toggle("pressed", pressed);

    if (pressed) {
      ensureAudio();
      if (audioContext?.state === "suspended") audioContext.resume();
    }
  }

  function bindHoldButton(button, controlName) {
    const press = (event) => {
      event.preventDefault();
      setControl(controlName, true, button);
    };

    const release = (event) => {
      event.preventDefault();
      setControl(controlName, false, button);
    };

    button.addEventListener("pointerdown", press);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("pointerleave", release);
  }

  bindHoldButton(leftButton, "left");
  bindHoldButton(rightButton, "right");
  bindHoldButton(goButton, "go");

  trickButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    trickButton.classList.add("pressed");
    doTrick();
  });

  trickButton.addEventListener("pointerup", () => trickButton.classList.remove("pressed"));
  trickButton.addEventListener("pointercancel", () => trickButton.classList.remove("pressed"));
  trickButton.addEventListener("pointerleave", () => trickButton.classList.remove("pressed"));

  window.addEventListener("keydown", (event) => {
    const key = event.key.toLowerCase();

    if (["arrowup", "arrowleft", "arrowright", " ", "w", "a", "d"].includes(key)) {
      event.preventDefault();
    }

    if (key === "arrowup" || key === "w") setControl("go", true, goButton);
    if (key === "arrowleft" || key === "a") setControl("left", true, leftButton);
    if (key === "arrowright" || key === "d") setControl("right", true, rightButton);
    if (key === " " && !event.repeat) {
      trickButton.classList.add("pressed");
      doTrick();
    }
  });

  window.addEventListener("keyup", (event) => {
    const key = event.key.toLowerCase();

    if (key === "arrowup" || key === "w") setControl("go", false, goButton);
    if (key === "arrowleft" || key === "a") setControl("left", false, leftButton);
    if (key === "arrowright" || key === "d") setControl("right", false, rightButton);
    if (key === " ") trickButton.classList.remove("pressed");
  });

  window.addEventListener("blur", () => {
    setControl("go", false, goButton);
    setControl("left", false, leftButton);
    setControl("right", false, rightButton);
    trickButton.classList.remove("pressed");
  });

  startButton.addEventListener("click", resetGame);
  restartButton.addEventListener("click", resetGame);

  soundButton.addEventListener("click", () => {
    soundOn = !soundOn;
    soundButton.textContent = soundOn ? "🔊 Sound" : "🔇 Muted";

    if (soundOn) {
      ensureAudio();
      if (audioContext?.state === "suspended") audioContext.resume();
    }

    updateEngineSound();
  });

  draw();
  requestAnimationFrame(loop);
})();
