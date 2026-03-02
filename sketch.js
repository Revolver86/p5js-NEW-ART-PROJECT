/*
  AUDIO-REACTIVE WAR CITYSCAPE
  p5.js 2.2.2 + p5.sound 0.2.0

  - Image 1 fades in over 0–10 seconds
  - Image 2 fades in over 10–20 seconds, fully replacing Image 1
  - Image 2 subtly vibrates to the audio
  - Bomb/explosion effects along the cityscape horizon (bottom ~25%)
  - Effects build in intensity over the 3-minute song
  - Falling ash appears in the second half of the song

  CONTROLS: Click anywhere to start / pause
*/

// ── Core assets ──────────────────────────────────────────────
let img1, img2, sound;
let fft, amp;

// ── State ────────────────────────────────────────────────────
let soundStarted = false;
let startTime    = 0;
let prevBass     = 0;

// ── Particle pools ───────────────────────────────────────────
let particles    = [];  // explosion smoke / fire / embers
let flashes      = [];  // quick bright flashes
let ashParts     = [];  // falling ash

const MAX_PARTICLES = 450;
const MAX_ASH       = 120;

// ── Explosion timer ──────────────────────────────────────────
let lastExplosionMs = 0;

// ─────────────────────────────────────────────────────────────
//  PRELOAD
// ─────────────────────────────────────────────────────────────
function preload() {
  img1  = loadImage('https://i.imgur.com/X6SHSWg.png');
  img2  = loadImage('https://i.imgur.com/TmBRUpA.png');
  sound = loadSound('demodemo.m4a');
}

// ─────────────────────────────────────────────────────────────
//  SETUP
// ─────────────────────────────────────────────────────────────
function setup() {
  createCanvas(windowWidth, windowHeight);
  imageMode(CORNER);
  colorMode(RGB, 255, 255, 255, 255);
  noStroke();

  fft = new p5.FFT(0.85, 1024);
  amp = new p5.Amplitude(0.9);
  fft.setInput(sound);
  amp.setInput(sound);
}

// ─────────────────────────────────────────────────────────────
//  DRAW
// ─────────────────────────────────────────────────────────────
function draw() {
  background(0);

  // ── Before playback: show start prompt ───────────────────
  if (!soundStarted) {
    fill(255, 255, 255, 210);
    noStroke();
    textAlign(CENTER, CENTER);
    textSize(min(width, height) * 0.028);
    text('Click to Begin', width / 2, height / 2);
    return;
  }

  // ── Timing ───────────────────────────────────────────────
  let elapsed      = (millis() - startTime) / 1000; // seconds
  let songProgress = constrain(elapsed / 180.0, 0, 1); // 0→1 over 3 min

  // ── Audio analysis ───────────────────────────────────────
  fft.analyze();
  let level  = amp.getLevel();
  let bass   = fft.getEnergy('bass');
  let lowMid = fft.getEnergy('lowMid');

  let bassNorm  = bass / 255.0;
  let levelNorm = constrain(level * 6.0, 0, 1);

  // Bass transient detection (sudden hit)
  let bassTransient = (bass - prevBass) > 45 && bass > 145;
  prevBass = lerp(prevBass, bass, 0.28);

  // ─────────────────────────────────────────────────────────
  //  IMAGE LAYER 1  — fades in 0-10s, fades out 10-20s
  // ─────────────────────────────────────────────────────────
  let alpha1 = 0;
  if      (elapsed < 10) { alpha1 = map(elapsed, 0, 10, 0, 255); }
  else if (elapsed < 20) { alpha1 = map(elapsed, 10, 20, 255, 0); }

  if (alpha1 > 1) {
    tint(255, alpha1);
    image(img1, 0, 0, width, height);
    noTint();
  }

  // ─────────────────────────────────────────────────────────
  //  IMAGE LAYER 2  — fades in 10-20s, stays for rest of song
  //  Subtle audio-reactive vibration + very slow warm tint
  // ─────────────────────────────────────────────────────────
  let alpha2 = constrain(map(elapsed, 10, 20, 0, 255), 0, 255);

  if (alpha2 > 1) {
    // Vibration: ±1–3px scaled by amplitude and song progress
    let vibeMag = map(songProgress, 0.0, 1.0, 0.8, 3.2);
    let vibeX   = (random() * 2.0 - 1.0) * levelNorm * vibeMag;
    let vibeY   = (random() * 2.0 - 1.0) * levelNorm * vibeMag;

    // Very subtle warm-orange tint that accumulates slowly toward end
    let warmG = floor(map(songProgress, 0.0, 1.0, 255, 205));
    let warmB = floor(map(songProgress, 0.0, 1.0, 255, 160));

    tint(255, warmG, warmB, alpha2);
    // Draw slightly oversized so vibration never reveals black edges
    image(img2, -3 + vibeX, -3 + vibeY, width + 6, height + 6);
    noTint();
  }

  // ─────────────────────────────────────────────────────────
  //  ATMOSPHERIC HAZE & HORIZON GLOW
  // ─────────────────────────────────────────────────────────
  if (songProgress > 0.04) {
    drawAtmosphere(songProgress, bassNorm);
  }

  // ─────────────────────────────────────────────────────────
  //  EXPLOSION EFFECTS
  // ─────────────────────────────────────────────────────────
  if (elapsed > 4.0) {
    manageExplosions(songProgress, bass, bassTransient);
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    particles[i].update();
    particles[i].draw();
    if (particles[i].isDead()) particles.splice(i, 1);
  }

  for (let i = flashes.length - 1; i >= 0; i--) {
    flashes[i].update();
    flashes[i].draw();
    if (flashes[i].isDead()) flashes.splice(i, 1);
  }

  // ─────────────────────────────────────────────────────────
  //  FALLING ASH (second half of song)
  // ─────────────────────────────────────────────────────────
  if (songProgress > 0.28) {
    manageAsh(songProgress);
  }
}

// ─────────────────────────────────────────────────────────────
//  ATMOSPHERE — rolling smoke haze + distant orange glow
// ─────────────────────────────────────────────────────────────
function drawAtmosphere(progress, bassNorm) {
  // Dark smoke haze rising from the horizon band (bottom 28%)
  let hazeTop    = height * 0.72;
  let maxHazeAlpha = map(progress, 0.04, 1.0, 0, 52);

  noStroke();
  for (let y = hazeTop; y < height; y += 5) {
    let t = map(y, hazeTop, height, 0, 1);
    fill(12, 6, 3, maxHazeAlpha * t * t);
    rect(0, y, width, 5);
  }

  // Distant orange glow points along the horizon
  if (progress > 0.12) {
    let glowAlpha = map(progress, 0.12, 1.0, 0, 32) + bassNorm * 12;
    // Three independent glow pockets
    let pockets = [
      { x: width * 0.20, w: 320, h: 0.42 },
      { x: width * 0.52, w: 240, h: 0.38 },
      { x: width * 0.78, w: 190, h: 0.36 }
    ];
    for (let p of pockets) {
      let sz = p.w * map(progress, 0.12, 1.0, 0.25, 1.0);
      for (let r = sz; r > 0; r -= 18) {
        let a = map(r, sz, 0, 0, glowAlpha * 0.55);
        fill(175 + random(15), 48 + random(18), 4, a);
        ellipse(p.x, height * 0.77, r * 2.0, r * p.h);
      }
    }
  }
}

// ─────────────────────────────────────────────────────────────
//  EXPLOSION MANAGEMENT
// ─────────────────────────────────────────────────────────────
function manageExplosions(progress, bass, bassTransient) {
  let horizonY = height * 0.72;  // top of cityscape zone
  let groundY  = height * 0.97;

  // Timed spawns — interval shrinks from 5000ms → 550ms over song
  let spawnInterval = map(progress, 0.0, 1.0, 5000, 550);
  let now = millis();

  if (now - lastExplosionMs > spawnInterval && particles.length < MAX_PARTICLES) {
    let count = floor(map(progress, 0.0, 1.0, 1, 4));
    for (let i = 0; i < count; i++) {
      spawnExplosion(
        random(width * 0.04, width * 0.96),
        random(horizonY, groundY),
        progress
      );
    }
    lastExplosionMs = now;
  }

  // Reactive spawn on strong bass transients
  if (bassTransient && particles.length < MAX_PARTICLES) {
    let chance = map(progress, 0.0, 1.0, 0.12, 0.72);
    if (random() < chance) {
      spawnExplosion(
        random(width * 0.08, width * 0.92),
        random(horizonY, height * 0.93),
        progress
      );
    }
  }
}

// ─────────────────────────────────────────────────────────────
//  SPAWN ONE EXPLOSION
// ─────────────────────────────────────────────────────────────
function spawnExplosion(x, y, progress) {
  // Brief flash
  if (random() < 0.45 + progress * 0.35) {
    flashes.push(new ExplosionFlash(x, y, progress));
  }

  // Particle burst — count grows from 4→18 over the song
  let n = floor(map(progress, 0.0, 1.0, 4, 18));
  for (let i = 0; i < n; i++) {
    let r = random();
    let type = r < 0.25 ? 'fire' : r < 0.72 ? 'smoke' : 'ember';
    particles.push(new ExplosionParticle(x, y, type, progress));
  }
}

// ─────────────────────────────────────────────────────────────
//  ASH RAIN
// ─────────────────────────────────────────────────────────────
function manageAsh(progress) {
  let spawnRate = map(progress, 0.28, 1.0, 0.4, 3.5);
  if (ashParts.length < MAX_ASH && random() < spawnRate) {
    ashParts.push(new AshParticle(progress));
  }
  for (let i = ashParts.length - 1; i >= 0; i--) {
    ashParts[i].update();
    ashParts[i].draw();
    if (ashParts[i].isDead()) ashParts.splice(i, 1);
  }
}

// ─────────────────────────────────────────────────────────────
//  CLASS — ExplosionParticle
// ─────────────────────────────────────────────────────────────
class ExplosionParticle {
  constructor(x, y, type, progress) {
    this.x    = x;
    this.y    = y;
    this.type = type;

    let speedMult = map(progress, 0.0, 1.0, 0.65, 2.1);
    let angle     = random(-PI * 0.96, -PI * 0.04); // upward arc
    let speed     = random(0.4, 2.6) * speedMult;

    this.vx   = cos(angle) * speed * random(0.55, 1.5);
    this.vy   = sin(angle) * speed;
    this.grav = type === 'ember' ? 0.065 : 0.018;

    let baseSize = type === 'ember' ? random(2, 7) : random(9, 40);
    this.size    = baseSize * map(progress, 0.0, 1.0, 0.65, 1.65);

    this.maxLife = type === 'smoke' ? random(75, 185) : random(38, 105);
    this.life    = this.maxLife;

    if (type === 'fire') {
      this.r = random(210, 255);
      this.g = random(38, 135);
      this.b = 0;
      this.maxAlpha = map(progress, 0.0, 1.0, 32, 118);
    } else if (type === 'smoke') {
      let g = random(22, 82);
      this.r = g;
      this.g = floor(g * 0.90);
      this.b = floor(g * 0.84);
      this.maxAlpha = map(progress, 0.0, 1.0, 38, 142);
    } else {
      // ember
      this.r = random(220, 255);
      this.g = random(95, 200);
      this.b = 0;
      this.maxAlpha = map(progress, 0.0, 1.0, 55, 175);
    }
  }

  update() {
    this.x  += this.vx;
    this.y  += this.vy;
    this.vy += this.grav;
    this.vx *= 0.983;
    if (this.type === 'smoke') {
      this.vx  += random(-0.07, 0.07);
      this.size *= 1.013;
    }
    this.life--;
  }

  draw() {
    let lr = this.life / this.maxLife;
    let alpha;
    if      (this.type === 'fire')  { alpha = this.maxAlpha * lr * lr; }
    else if (this.type === 'smoke') { alpha = this.maxAlpha * sin(lr * PI); }
    else                            { alpha = this.maxAlpha * lr; }

    noStroke();
    fill(this.r, this.g, this.b, alpha);
    ellipse(this.x, this.y, this.size, this.size);
  }

  isDead() { return this.life <= 0 || this.y > height + 25; }
}

// ─────────────────────────────────────────────────────────────
//  CLASS — ExplosionFlash
// ─────────────────────────────────────────────────────────────
class ExplosionFlash {
  constructor(x, y, progress) {
    this.x        = x;
    this.y        = y;
    this.maxSize  = random(18, 72) * map(progress, 0.0, 1.0, 0.45, 2.6);
    this.maxAlpha = map(progress, 0.0, 1.0, 12, 62);
    this.life     = floor(random(5, 15));
    this.maxLife  = this.life;
  }

  update() { this.life--; }

  draw() {
    let lr    = this.life / this.maxLife;
    let sz    = this.maxSize * (1.0 - lr * lr);
    let alpha = this.maxAlpha * lr;
    noStroke();
    // wide warm outer glow
    fill(235, 130, 22, alpha * 0.55);
    ellipse(this.x, this.y, sz * 1.5, sz * 0.65);
    // bright core
    fill(255, 242, 185, alpha);
    ellipse(this.x, this.y, sz * 0.45, sz * 0.22);
  }

  isDead() { return this.life <= 0; }
}

// ─────────────────────────────────────────────────────────────
//  CLASS — AshParticle
// ─────────────────────────────────────────────────────────────
class AshParticle {
  constructor(progress) {
    this.x        = random(width);
    this.y        = random(-8, height * 0.45);
    this.vx       = random(-0.25, 0.25);
    this.vy       = random(0.18, 0.75);
    this.size     = random(1.2, 3.8);
    this.wobble   = random(TWO_PI);
    let g = random(115, 185);
    this.r = g; this.g = g; this.b = g;
    this.maxAlpha = map(progress, 0.28, 1.0, 8, 52);
    this.life     = floor(random(140, 360));
    this.maxLife  = this.life;
  }

  update() {
    this.wobble += 0.04;
    this.x += this.vx + sin(this.wobble) * 0.18;
    this.y += this.vy;
    this.life--;
  }

  draw() {
    let lr = this.life / this.maxLife;
    noStroke();
    fill(this.r, this.g, this.b, this.maxAlpha * lr);
    ellipse(this.x, this.y, this.size, this.size);
  }

  isDead() { return this.life <= 0 || this.y > height + 6; }
}

// ─────────────────────────────────────────────────────────────
//  INPUT & RESIZE
// ─────────────────────────────────────────────────────────────
function mousePressed() {
  if (!soundStarted) {
    sound.play();
    soundStarted = true;
    startTime    = millis();
  } else if (sound.isPlaying()) {
    sound.pause();
  } else {
    sound.play();
  }
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
