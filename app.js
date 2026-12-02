"use strict";

// =========================
// Vanilla Bowling page
// No framework. No backend created here.
// =========================

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 6;
const TOTAL_FRAMES = 10;

// API base URL for 'live' mode. Set to the backend origin (not /api) because
// this code appends "/api/game/..." itself.
// API base URL for the backend origin (not /api) because
// this code appends "/api/game/..." itself. Target: https://localhost:8000
const API_BASE_URL = "https://localhost:8000";

// ---------- DOM ----------
const playerCountInput = document.getElementById("player-count");
const playerNamesEl = document.getElementById("player-names");
const startButton = document.getElementById("start-game");
const setupStatusEl = document.getElementById("setup-status");
const scoreboardEl = document.getElementById("scoreboard");
const turnOrderEl = document.getElementById("turn-order");
const scoreboardTableEl = document.getElementById("scoreboard-table");

// turn-based scoring + explainer
const turnControlsEl = document.getElementById("turn-controls");
const currentPlayerEl = document.getElementById("current-player");
const currentSessionEl = document.getElementById("current-session");
const turnKindEl = document.getElementById("turn-kind");
const lastOutcomeEl = document.getElementById("last-outcome");
const pinsKnockedEl = document.getElementById("pins-knocked");
const pinButtonsEl = document.getElementById("pin-buttons");
const selectedPinsValueEl = document.getElementById("selected-pins-value");
const strikeShortcutButton = document.getElementById("strike-shortcut");
const submitRollButton = document.getElementById("submit-roll");
const turnStatusEl = document.getElementById("turn-status");
const explainerEl = document.getElementById("explainer");
const openExplainerButton = document.getElementById("open-explainer");

// ---------- small helpers ----------
function clampPlayerCount(value) {
  const n = Number.parseInt(value, 10);
  if (Number.isNaN(n)) return MIN_PLAYERS;
  return Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, n));
}



// Fisherâ€“Yates shuffle (returns new array)
function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// ---------- setup UI ----------
function renderPlayerNameInputs(count) {
  const n = clampPlayerCount(count);
  playerNamesEl.textContent = "";

  for (let i = 1; i <= n; i++) {
    const label = document.createElement("label");
    label.className = "player-name";

    const caption = document.createTextNode(`Player ${i} `);
    const input = document.createElement("input");
    input.type = "text";
    input.name = `player-${i}`;
    input.required = true;
    input.autocomplete = "off";
    input.placeholder = `Player ${i}`;
    input.dataset.playerIndex = String(i - 1);

    label.appendChild(caption);
    label.appendChild(input);
    playerNamesEl.appendChild(label);
  }
}

function readPlayerNames(count) {
  const n = clampPlayerCount(count);
  const names = [];
  for (let i = 0; i < n; i++) {
    const input = playerNamesEl.querySelector(`input[data-player-index="${i}"]`);
    names.push((input ? input.value : "").trim());
  }
  return names;
}

function setStatus(message, isError = false) {
  setupStatusEl.textContent = message;
  setupStatusEl.classList.toggle("error", Boolean(isError));
}

// ---------- scoring (standard 10-frame bowling, per player) ----------
function tenthFrameComplete(tenth) {
  if (!Array.isArray(tenth) || tenth.length < 2) return false;
  if (tenth[0] === 10) return tenth.length >= 3; // strike + 2 bonus
  if (tenth[0] + tenth[1] === 10) return tenth.length >= 3; // spare + 1 bonus
  return tenth.length >= 2; // open 10th: no extra roll
}

// Scorable total on a flat per-player rolls array; incomplete trailing frames/bonuses don't count yet.
function calculateTotalScore(rollsArray) {
  const rolls = (Array.isArray(rollsArray) ? rollsArray : []).filter((n) => Number.isInteger(n));
  let totalScore = 0;
  let rollIndex = 0;

  // frames 1-9
  for (let frame = 1; frame < TOTAL_FRAMES; frame++) {
    const a = rolls[rollIndex];
    if (a === undefined) return totalScore;

    if (a === 10) { // strike: need next two rolls before this frame can be scored
      const b = rolls[rollIndex + 1];
      const c = rolls[rollIndex + 2];
      if (b === undefined || c === undefined) return totalScore;
      totalScore += 10 + b + c;
      rollIndex += 1;
      continue;
    }

    const b = rolls[rollIndex + 1];
    if (b === undefined) return totalScore;

    if (a + b === 10) { // spare: need next one roll
      const c = rolls[rollIndex + 2];
      if (c === undefined) return totalScore;
      totalScore += 10 + c;
    } else { // open
      totalScore += a + b;
    }
    rollIndex += 2;
  }

  // 10th frame: score only once final-turn rolls are complete; score = sum of frame rolls (no extra bonus beyond these)
  const tenth = rolls.slice(rollIndex);
  if (!tenthFrameComplete(tenth)) return totalScore;
  totalScore += tenth.reduce((sum, n) => sum + n, 0);
  return totalScore;
}

// Split a flat per-player rolls array into 10 display frames.
function framesForDisplay(rolls) {
  const frames = [];
  let i = 0;

  for (let frame = 1; frame <= TOTAL_FRAMES; frame++) {
    if (frame < TOTAL_FRAMES) {
      if (rolls[i] === 10) {
        frames.push([10]);
        i += 1;
      } else {
        const pair = [];
        if (typeof rolls[i] === "number") pair.push(rolls[i]);
        if (typeof rolls[i + 1] === "number") pair.push(rolls[i + 1]);
        frames.push(pair);
        i += 2;
      }
    } else {
      frames.push(rolls.slice(i).filter((n) => typeof n === "number"));
      i = rolls.length;
    }
  }

  return frames;
}

function frameRollLabels(frameRolls, frameNumber) {
  if (frameRolls.length === 0) return "";
  return frameRolls
    .map((value, idx) => {
      // spare on roll 2 (non-strike first roll) is "/", not X
      if (idx === 1 && frameRolls[0] !== 10 && frameRolls[0] + value === 10) return "/";
      if (value === 10) return "X";
      // 10th-frame spare is marked on roll 2; bonus rolls remain numeric/X
      return String(value);
    })
    .join(" ");
}

// ---------- data: demo vs live ----------
// DEMO: no API fetch; local sample only.
function demoSampleRolls(playerIndex) {
  // Repeatable local sample to show how a standard scoreboard renders.
  // (Real roll data would come from the student API in 'live'.)
  const sample = [
    10, // f1 X
    7, 3, // f2 /
    9, 0, // f3
    10, // f4 X
    0, 8, // f5
    8, 2, // f6 /
    6, 3, // f7
    10, // f8 X
    9, 0, // f9
    10, 10, 10, // f10 XXX
  ];
  // vary slightly per player without any randomness source of truth
  return playerIndex % 2 === 0 ? sample : sample.slice(0, 18);
}

// LIVE: API adapter. Contract is defined in docs/INSTRUCTIONS.md.
async function fetchLiveScoreboard(gameId) {
  if (!API_BASE_URL) {
    throw new Error("live mode: set API_BASE_URL (see index.html)");
  }

  const response = await fetch(`${API_BASE_URL}/api/game/scoreboard?gameId=${gameId}`, {
    headers: { "Accept": "application/json" },
  });

  if (!response.ok) {
    throw new Error(`live API error: ${response.status}`);
  }

  const data = await response.json();
  return data; // ScoreboardResponseDto â€” map to per-player rolls in live wiring step
}

// ---------- rendering ----------
function renderScoreboard(players, order, mode) {
  // players: [{ name, rolls, turnOrder }], order: shuffled player indices
  const headerFrames = Array.from({ length: TOTAL_FRAMES }, (_, i) => `<th>F${i + 1}</th>`).join("");

  const rows = order
    .map((playerIndex) => {
      const p = players[playerIndex];
      const frames = framesForDisplay(p.rolls);
      const cells = frames
        .map((fr, idx) => `<td class="frame">${escapeHtml(frameRollLabels(fr, idx + 1))}</td>`)
        .join("");
      const total = calculateTotalScore(p.rolls);

      return `<tr>
        <th scope="row">${escapeHtml(p.name)}</th>
        <td class="turn">${p.turnOrder}</td>
        ${cells}
        <td class="total">${total}</td>
      </tr>`;
    })
    .join("");

  scoreboardTableEl.innerHTML = `
    <table class="bowling">
      <thead>
        <tr>
          <th scope="col">Player</th>
          <th scope="col">Turn</th>
          ${headerFrames}
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>`;

  turnOrderEl.textContent =
    `Mode: ${mode}. Turn order: ` +
    order.map((i) => players[i].name).join(" â†’ ");
}

// ---------- turn-based scoring ----------
let game = null; // { mode, order, players, currentOrderPosition }

const BOWLING_TERMS = Object.freeze({
  strike: "STRIKE! All 10 pins down on first roll.",
  spare: "/ SPARE! 10 across two rolls.",
  "no-score": "NO SCORE on this roll â€” 0 pins; standing pins remain until frame end; a 0 first roll can still become a spare if roll 2 knocks all 10.",
  score: "SCORE â€” pins knocked down.",
  open: "OPEN FRAME.",
  "bonus-roll": "BONUS ROLL (10th-frame extra).",
  incomplete: "FRAME NOT COMPLETE.",
  gutter: "GUTTER â€” 0 pins.",
  split: "SPLIT (informational; not backend-verified).",
});

const OUTCOMES = Object.freeze({
  STRIKE: "strike",
  SCORE: "score",
  NO_SCORE: "no-score",
  SPARE: "spare",
  OPEN: "open",
  BONUS_ROLL: "bonus-roll",
  INCOMPLETE: "incomplete",
});

function currentPlayer() {
  if (!game) return null;
  return game.players[game.order[game.currentOrderPosition]];
}

// Walk a per-player flat rolls array; report current frame/session.
function sessionInfo(player) {
  const rolls = player.rolls;
  let i = 0;

  for (let frame = 1; frame < TOTAL_FRAMES; frame++) {
    if (rolls[i] === 10) { i += 1; continue; } // strike: single session
    if (rolls[i] === undefined) {
      return { frameNumber: frame, rollNumber: 1, sessionNumber: 1, sessionsThisFrame: 2, frameRolls: [], isFrameComplete: false };
    }
    if (rolls[i + 1] === undefined) {
      return { frameNumber: frame, rollNumber: 2, sessionNumber: 2, sessionsThisFrame: 2, frameRolls: [rolls[i]], isFrameComplete: false };
    }
    i += 2; // complete open/spare frame
  }

  // 10th frame: up to 3 sessions; pins reset on strike/spare for extra rolls
  const tenth = rolls.slice(i);
  const sessionsThisFrame = (tenth[0] === 10) || (tenth.length >= 2 && tenth[0] + tenth[1] === 10) ? 3 : 2;
  if (tenthFrameComplete(tenth)) {
    return { frameNumber: TOTAL_FRAMES, rollNumber: sessionsThisFrame, sessionNumber: sessionsThisFrame, sessionsThisFrame, frameRolls: tenth.slice(0, sessionsThisFrame), isFrameComplete: true };
  }
  const nextRoll = tenth.length + 1;
  return { frameNumber: TOTAL_FRAMES, rollNumber: nextRoll, sessionNumber: nextRoll, sessionsThisFrame, frameRolls: tenth, isFrameComplete: false };
}

function isPlayerComplete(player) {
  const info = sessionInfo(player);
  return info.frameNumber === TOTAL_FRAMES && info.isFrameComplete;
}

function remainingPinsThisFrame(info) {
  if (info.rollNumber === 1) return 10;
  const r = info.frameRolls || [];

  // 10th-frame standing pins reset after strike/spare for extra rolls
  if (info.frameNumber === TOTAL_FRAMES) {
    if (r[0] === 10) {
      if (info.rollNumber === 2) return 10; // bonus roll after strike; full rack
      if (info.rollNumber === 3) {
        if (r.length < 2 || r[1] === undefined) return 10;
        if (r[1] === 10) return 10; // reset after strike on first bonus
        return 10 - r[1]; // remaining after first bonus roll
      }
    }
    if (info.rollNumber === 2) return 10 - r[0];
    if (info.rollNumber === 3) return 10; // spare on rolls 1-2 -> reset for bonus
    return 10;
  }

  if (r.length === 0) return 10;
  return 10 - r[0]; // second roll in a non-strike frame
}

function buildTurnEvent(player, infoBefore, knockedPins, infoAfter, justCompletedFrame = infoAfter.isFrameComplete) {
  const isStrike = infoBefore.rollNumber === 1 && knockedPins === 10;
  const frameRolls = infoAfter.frameRolls;
  const isSpare = !isStrike && frameRolls.length >= 2 && frameRolls[0] !== 10 && frameRolls[0] + frameRolls[1] === 10;
  const isBonus = infoBefore.frameNumber === TOTAL_FRAMES && infoBefore.rollNumber >= 3;

  let outcome = OUTCOMES.INCOMPLETE;
  if (isStrike) outcome = OUTCOMES.STRIKE;
  else if (isBonus) outcome = OUTCOMES.BONUS_ROLL;
  else if (isSpare) outcome = OUTCOMES.SPARE;
  else if (knockedPins === 0) outcome = OUTCOMES.NO_SCORE;
  else if (infoAfter.isFrameComplete || infoBefore.rollNumber >= 2) outcome = OUTCOMES.OPEN;
  else outcome = OUTCOMES.SCORE;

  // Build the target RecordTurnRequest payload per docs/INSTRUCTIONS.md Â§2:
  // exactly gameId (or sessionId) + playerId (stable Guid) + turnId (F1..F10) + scoreText.
  // All extra UI metadata below is dropped so the request matches the contract.
  return {
    gameId: game?.gameId ?? null,
    sessionId: game?.sessionId ?? null,
    playerId: player.playerId,
    turnId: `F${infoBefore.frameNumber}`,
    scoreText: frameRollLabels(frameRolls, infoBefore.frameNumber),
  };
}

// submitTurn: per-contract, only call when a frame (turnId) is complete.
async function submitTurn(turnData) {
const hasGameId = turnData.gameId !== undefined && turnData.gameId !== null && turnData.gameId !== "";
const payload = {
gameId: hasGameId ? turnData.gameId : null,
sessionId: hasGameId ? null : (turnData.sessionId ?? null),
playerId: turnData.playerId,
turnId: turnData.turnId,
scoreText: Array.isArray(turnData.scoreText)
  ? turnData.scoreText.join(" ")
  : String(turnData.scoreText ?? "").trim(),
};

const response = await fetch(`${API_BASE_URL}/api/game/turn`, {
method: "POST",
headers: { "Content-Type": "application/json", "Accept": "application/json" },
body: JSON.stringify(payload),
});

const body = await response.json().catch(() => null);
if (!response.ok) {
const msg =
  (body && (body.message || body.error || body.title)) ||
  `Turn failed (${response.status})`;
throw new Error(msg);
}

return body;
}

let isSubmittingRoll = false;

async function submitRoll(knockedPins, viaStrike = false) {
  if (!game || isSubmittingRoll) return;
  const pins = Number(knockedPins);
  const player = currentPlayer();
  if (!player) return;

  if (!Number.isInteger(pins) || pins < 0 || pins > 10) {
    turnStatusEl.textContent = "Pins must be an integer 0–9, or use STRIKE for 10.";
    return;
  }
  if (pins === 10 && !viaStrike) {
    turnStatusEl.textContent = "Use STRIKE (X) for 10 pins; numeric input is 0–9.";
    return;
  }

  const infoBefore = sessionInfo(player);
  if (infoBefore.isFrameComplete || isPlayerComplete(player)) {
    turnStatusEl.textContent = "No roll available.";
    return;
  }

  const maxPins = remainingPinsThisFrame(infoBefore);
  if (pins > maxPins) {
    turnStatusEl.textContent = `Cannot knock ${pins}; only ${maxPins} remain.`;
    return;
  }

  const previousRolls = [...player.rolls];
  isSubmittingRoll = true;
  if (submitRollButton) submitRollButton.disabled = true;

  try {
    player.rolls.push(pins);
    const infoAfter = sessionInfo(player);
    const justCompletedFrame =
      infoAfter.frameNumber > infoBefore.frameNumber ||
      (infoBefore.frameNumber === TOTAL_FRAMES && infoAfter.isFrameComplete && !infoBefore.isFrameComplete);
    const event = buildTurnEvent(player, infoBefore, pins, infoAfter, justCompletedFrame);

    if (game.mode === "live" && justCompletedFrame) {
      const result = await submitTurn(event);
      if (!result.ok) {
        player.rolls = previousRolls;
        turnStatusEl.textContent = result.error || "Live turn rejected by server.";
        return;
      }
      if (game.gameId) {
        await fetchLiveScoreboard(game.gameId).catch(() => null);
      }
    }

    animateOutcome(event.outcome);
    turnStatusEl.textContent = `Submitted ${event.outcome}.`;
    renderScoreboard(game.players, game.order, game.mode);
    advanceTurn(justCompletedFrame);
  } finally {
    isSubmittingRoll = false;
    if (submitRollButton) submitRollButton.disabled = false;
  }
}

// replayable outcome animation + bowling terms
function animateOutcome(outcome) {
  if (!lastOutcomeEl) return;
  lastOutcomeEl.classList.remove("anim-pop", "anim-strike", "anim-spare", "anim-no-score");
  void lastOutcomeEl.offsetWidth; // restart CSS animation
  lastOutcomeEl.classList.add("anim-pop");
  lastOutcomeEl.classList.add(`anim-${outcome}`);
  lastOutcomeEl.textContent = `Last outcome: ${BOWLING_TERMS[outcome] ?? outcome}`;
}

function animateRandomizingOrder() {
  if (!turnOrderEl) return;
  turnOrderEl.classList.remove("anim-shuffle");
  void turnOrderEl.offsetWidth;
  turnOrderEl.classList.add("anim-shuffle");
}

async function finishLiveGame() {
  if (!game || game.mode !== "live" || !game.gameId || game.finishedSent) return;
  game.finishedSent = true;
  try {
    const response = await fetch(`${API_BASE_URL}/api/game/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ gameId: game.gameId, sessionId: null }),
    });
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      game.finishedSent = false;
      const msg =
        (body && (body.message || body.error || body.title)) ||
        `Finish failed (${response.status})`;
      turnStatusEl.textContent = msg;
      return;
    }
    if (game.gameId) {
      await fetchLiveScoreboard(game.gameId).catch(() => null);
    }
    renderScoreboard(game.players, game.order, game.mode);
    turnStatusEl.textContent = "Game finished.";
  } catch (err) {
    game.finishedSent = false;
    turnStatusEl.textContent = `Finish error: ${err.message}`;
  }
}

function advanceTurn(justCompletedFrame) {
  if (!game) return;
  if (game.players.every((p) => isPlayerComplete(p))) {
    renderTurnControls();
    if (game.mode === "live") {
      void finishLiveGame();
    }
    return;
  }
  // current player rolls all sessions in current frame, then next player
  if (!justCompletedFrame) { renderTurnControls(); return; }
  const n = game.order.length;
  let next = (game.currentOrderPosition + 1) % n;
  // skip completed players; no player1-all-then-player2; no per-roll round-robin
  for (let k = 0; k < n; k++) {
    const candidate = game.players[game.order[next]];
    if (!isPlayerComplete(candidate)) break;
    next = (next + 1) % n;
  }
  game.currentOrderPosition = next;
  renderTurnControls();
}

function describeTurnKind(info, player) {
  if (isPlayerComplete(player)) return "GAME COMPLETE â€” no roll available.";
  if (info.isFrameComplete) return "FRAME COMPLETE â€” handing off.";

  const remaining = remainingPinsThisFrame(info);
  const frameLabel = `F${Math.min(info.frameNumber, TOTAL_FRAMES)}`;
  const sessionLabel = `session ${info.sessionNumber}/${info.sessionsThisFrame}`;
  const isTenth = info.frameNumber === TOTAL_FRAMES;

  // FINAL TURN (10th frame) rules
  if (isTenth) {
    if (info.rollNumber === 1) {
      return `${frameLabel} ${sessionLabel}: FINAL TURN roll 1 â€” strike gives 2 bonus rolls; spare gives 1; open = 2 rolls only; score=sum of frame.`;
    }
    if (info.rollNumber === 2) {
      return `${frameLabel} ${sessionLabel}: FINAL TURN roll 2 â€” spare gives 1 bonus; strike needs bonus; open=no extra; ${remaining} pin(s) left unless pins reset.`;
    }
    return `${frameLabel} ${sessionLabel}: FINAL TURN bonus roll â€” ${remaining} pin(s) up; after this no more rolls.`;
  }

  if (info.rollNumber === 1) {
    return `${frameLabel} ${sessionLabel}: ROLL 1 â€” STRIKE possible (all 10); ${remaining} pins up.`;
  }

  if (remaining === 10) {
    return `${frameLabel} ${sessionLabel}: all 10 up; no-score (0) or score possible.`;
  }

  return `${frameLabel} ${sessionLabel}: ${remaining} pin(s) left; SPARE possible if you knock ${remaining}; no-score (0); open otherwise.`;
}

let selectedPins = 0;

function setSelectedPins(value) {
  selectedPins = Number.isInteger(value) ? value : 0;
  if (selectedPinsValueEl) selectedPinsValueEl.textContent = String(selectedPins);
  if (!pinButtonsEl) return;
  pinButtonsEl.querySelectorAll("button[data-pins]").forEach((button) => {
    button.setAttribute("aria-pressed", String(Number(button.dataset.pins) === selectedPins));
  });
}

function renderPinButtons(remaining) {
  const maxPins = Math.min(9, remaining); // buttons 0â€“9; STRIKE separate sends 10
  if (!pinButtonsEl) return;
  pinButtonsEl.querySelectorAll("button[data-pins]").forEach((button) => {
    const pins = Number(button.dataset.pins);
    button.disabled = pins > maxPins;
  });
  if (selectedPins > maxPins) setSelectedPins(maxPins);
  else setSelectedPins(selectedPins);
}

if (pinButtonsEl) {
  pinButtonsEl.addEventListener("click", (event) => {
    const button = event.target && event.target.closest ? event.target.closest("button[data-pins]") : null;
    if (!button || button.disabled) return;
    setSelectedPins(Number(button.dataset.pins));
  });
}

function renderTurnControls() {
  if (!game || !turnControlsEl) return;
  const player = currentPlayer();
  turnControlsEl.hidden = false;
  if (!player) { currentPlayerEl.textContent = "No active player."; return; }

  const info = sessionInfo(player);
  currentPlayerEl.textContent = `Player: ${player.name} (turn ${player.turnOrder})`;
  currentSessionEl.textContent =
    `Frame ${Math.min(info.frameNumber, TOTAL_FRAMES)} / ${TOTAL_FRAMES}; ` +
    `session ${info.sessionNumber} of ${info.sessionsThisFrame}` +
    (info.isFrameComplete ? "; frame complete" : "");

  const remaining = remainingPinsThisFrame(info);
  renderPinButtons(remaining);
  turnKindEl.textContent = describeTurnKind(info, player);

  // strike shortcut only valid when all 10 pins are up (and not already complete)
  const canStrike = !isPlayerComplete(player) && !info.isFrameComplete && remaining === 10;
  strikeShortcutButton.disabled = !canStrike;
}

function submitStrikeShortcut() {
  if (!game) return;
  const player = currentPlayer();
  if (!player) return;
  const info = sessionInfo(player);
  if (isPlayerComplete(player) || info.isFrameComplete || remainingPinsThisFrame(info) !== 10) {
    turnStatusEl.textContent = "Strike not available; 10 pins must be up.";
    return;
  }
  setSelectedPins(0);
  submitRoll(10, true);
}

// explainer modal + roll events
openExplainerButton.addEventListener("click", () => explainerEl.showModal());
strikeShortcutButton.addEventListener("click", submitStrikeShortcut);
submitRollButton.addEventListener("click", () => submitRoll(selectedPins, false));

// keyboard shortcuts: X/S strike, N no-score, Enter submit; don't hijack typing
document.addEventListener("keydown", (event) => {
  if (!game || !turnControlsEl || turnControlsEl.hidden) return;
  const target = event.target;
  const tag = target && target.tagName ? target.tagName.toUpperCase() : "";
  const isTyping = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  const isButton = tag === "BUTTON";

  if (!isTyping && !isButton && (event.key === "x" || event.key === "X" || event.key === "s" || event.key === "S")) {
    event.preventDefault();
    submitStrikeShortcut();
  } else if (event.key === "Enter" && !isTyping && !isButton) {
    event.preventDefault();
    submitRoll(selectedPins, false);
  }
});

// ---------- start ----------
async function startGame() {
  const count = clampPlayerCount(playerCountInput.value);
  const names = readPlayerNames(count);

  if (names.length < MIN_PLAYERS || names.length > MAX_PLAYERS) {
    setStatus(`Enter ${MIN_PLAYERS}â€“${MAX_PLAYERS} players.`, true);
    return;
  }
  if (names.some((name) => name.length === 0)) {
    setStatus("Every player needs a name.", true);
    return;
  }

  setStatus("Starting gameâ€¦");

  try {
    // Live: POST start first to create the session and capture ids.
    const response = await fetch(`${API_BASE_URL}/api/game/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ players: names }),
    });
    if (!response.ok) {
      setStatus(`Live mode failed: ${response.status}`, true);
      return;
    }
    const data = await response.json();

    // Map response: store gameId/sessionId on game, playerId + turnOrder per player.
    const players = (data.players ?? []).map((p) => ({
      name: p.name,
      playerId: p.playerId, // stable Guid from start (NOT turnOrder)
      rolls: [],
      turnOrder: p.turnOrder,
    }));

    // Order players by the API-assigned turnOrder so rendering matches the real order.
    const order = players
      .map((_, index) => index)
      .sort((a, b) => players[a].turnOrder - players[b].turnOrder);

    game = { mode: "live", gameId: data.gameId, sessionId: data.sessionId, order, players, currentOrderPosition: 0 };

    renderScoreboard(players, order, "live");
    scoreboardEl.hidden = false;
    renderTurnControls();
    animateRandomizingOrder();
    setStatus("Game started.");
  } catch (err) {
    setStatus(`Live mode failed: ${err.message}`, true);
    return;
  }
}

// ---------- events ----------
playerCountInput.addEventListener("input", () => renderPlayerNameInputs(playerCountInput.value));
playerCountInput.addEventListener("change", () => renderPlayerNameInputs(playerCountInput.value));
startButton.addEventListener("click", startGame);

// initial render
renderPlayerNameInputs(playerCountInput.value);
