"use strict";

/* ---------- Card helpers ---------- */

const SUITS = ["S", "H", "D", "C"];
const SUIT_SYMBOL = { S: "♠", H: "♥", D: "♦", C: "♣" };
const SUIT_COLOR = { S: "black", H: "red", D: "red", C: "black" };

function rankLabel(rank) {
  if (rank === 1) return "A";
  if (rank === 11) return "J";
  if (rank === 12) return "Q";
  if (rank === 13) return "K";
  return String(rank);
}

function cardValue(rank) {
  return Math.min(rank, 10);
}

function makeDeck() {
  const deck = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({ id: suit + rank, suit, rank });
    }
  }
  return deck;
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/* ---------- Meld analysis ----------
   Given an array of cards, find the arrangement of disjoint melds
   (sets of 3-4 same rank, runs of 3+ consecutive same suit) that
   minimizes total deadwood value.
*/

function candidateMelds(cards) {
  const melds = []; // { indices: [...], mask, value }

  // Sets (same rank)
  const byRank = new Map();
  cards.forEach((c, i) => {
    if (!byRank.has(c.rank)) byRank.set(c.rank, []);
    byRank.get(c.rank).push(i);
  });
  for (const indices of byRank.values()) {
    if (indices.length >= 3) {
      combinations(indices, 3).forEach((combo) => addMeld(combo));
      if (indices.length === 4) {
        combinations(indices, 4).forEach((combo) => addMeld(combo));
      }
    }
  }

  // Runs (same suit, consecutive rank)
  const bySuit = new Map();
  cards.forEach((c, i) => {
    if (!bySuit.has(c.suit)) bySuit.set(c.suit, []);
    bySuit.get(c.suit).push(i);
  });
  for (const indices of bySuit.values()) {
    const sorted = indices.slice().sort((a, b) => cards[a].rank - cards[b].rank);
    // find maximal consecutive runs
    let start = 0;
    for (let i = 1; i <= sorted.length; i++) {
      const prevRank = cards[sorted[i - 1]].rank;
      const curRank = i < sorted.length ? cards[sorted[i]].rank : null;
      if (curRank === null || curRank !== prevRank + 1) {
        const runIdx = sorted.slice(start, i);
        if (runIdx.length >= 3) {
          for (let len = 3; len <= runIdx.length; len++) {
            for (let s = 0; s + len <= runIdx.length; s++) {
              addMeld(runIdx.slice(s, s + len));
            }
          }
        }
        start = i;
      }
    }
  }

  function addMeld(indices) {
    let mask = 0;
    let value = 0;
    for (const i of indices) {
      mask |= 1 << i;
      value += cardValue(cards[i].rank);
    }
    melds.push({ indices, mask, value });
  }

  return melds;
}

function combinations(arr, k) {
  const result = [];
  function helper(start, combo) {
    if (combo.length === k) {
      result.push(combo.slice());
      return;
    }
    for (let i = start; i < arr.length; i++) {
      combo.push(arr[i]);
      helper(i + 1, combo);
      combo.pop();
    }
  }
  helper(0, []);
  return result;
}

// Finds the best disjoint meld combination maximizing melded value.
function bestArrangement(cards) {
  const melds = candidateMelds(cards);
  const memo = new Map();

  function search(i, usedMask) {
    if (i >= melds.length) return { value: 0, chosen: [] };
    const key = i + "_" + usedMask;
    if (memo.has(key)) return memo.get(key);

    const skip = search(i + 1, usedMask);
    let best = skip;

    const m = melds[i];
    if ((m.mask & usedMask) === 0) {
      const rest = search(i + 1, usedMask | m.mask);
      const takeValue = m.value + rest.value;
      if (takeValue > best.value) {
        best = { value: takeValue, chosen: [i, ...rest.chosen] };
      }
    }
    memo.set(key, best);
    return best;
  }

  const result = search(0, 0);
  const chosenMelds = result.chosen.map((i) => melds[i]);
  let usedMask = 0;
  chosenMelds.forEach((m) => (usedMask |= m.mask));

  const deadwoodIndices = [];
  let deadwoodValue = 0;
  cards.forEach((c, i) => {
    if (!(usedMask & (1 << i))) {
      deadwoodIndices.push(i);
      deadwoodValue += cardValue(c.rank);
    }
  });

  return {
    melds: chosenMelds.map((m) => m.indices.map((i) => cards[i])),
    meldMask: usedMask,
    deadwoodIndices,
    deadwoodValue,
  };
}

// Given an 11-card hand, find the discard that minimizes resulting deadwood.
function bestDiscardChoice(cards) {
  let best = null;
  for (let i = 0; i < cards.length; i++) {
    const remaining = cards.slice(0, i).concat(cards.slice(i + 1));
    const arrangement = bestArrangement(remaining);
    if (!best || arrangement.deadwoodValue < best.arrangement.deadwoodValue) {
      best = { discardIndex: i, arrangement };
    }
  }
  return best;
}

/* ---------- Layoff logic ----------
   Given a knocker's melds and a defender's deadwood cards, extend
   knocker melds with matching defender cards where legal.
*/

function computeLayoffs(knockerMelds, defenderDeadwoodCards) {
  // Deep-ish copies we can mutate
  const melds = knockerMelds.map((m) => m.slice());
  let remaining = defenderDeadwoodCards.slice();
  const laidOff = [];

  let changed = true;
  while (changed) {
    changed = false;
    for (let ci = 0; ci < remaining.length; ci++) {
      const card = remaining[ci];
      for (const meld of melds) {
        if (canLayOff(meld, card)) {
          meld.push(card);
          laidOff.push(card);
          remaining.splice(ci, 1);
          changed = true;
          break;
        }
      }
      if (changed) break;
    }
  }

  const laidOffValue = laidOff.reduce((sum, c) => sum + cardValue(c.rank), 0);
  return { laidOff, remaining, laidOffValue };
}

function canLayOff(meld, card) {
  const sample = meld[0];
  const isSet = meld.every((c) => c.rank === sample.rank);
  if (isSet) {
    return meld.length < 4 && card.rank === sample.rank && !meld.some((c) => c.suit === card.suit);
  }
  // run: all same suit, consecutive
  const isRun = meld.every((c) => c.suit === sample.suit);
  if (!isRun) return false;
  if (card.suit !== sample.suit) return false;
  const ranks = meld.map((c) => c.rank).sort((a, b) => a - b);
  const min = ranks[0];
  const max = ranks[ranks.length - 1];
  return card.rank === min - 1 || card.rank === max + 1;
}

/* ---------- Game State ---------- */

const state = {
  deck: [],
  discardPile: [],
  playerHand: [],
  computerHand: [],
  turn: null, // 'player' | 'computer'
  phase: null, // 'draw' | 'discard'
  selectedIndex: null,
  playerScore: 0,
  computerScore: 0,
  roundActive: false,
  drawnFromDiscard: false,
  sortAscending: true,
  manualOrder: false,
};

let draggedCardId = null;

const els = {
  playerHand: document.getElementById("player-hand"),
  computerHand: document.getElementById("computer-hand"),
  computerCount: document.getElementById("computer-count"),
  stockPile: document.getElementById("stock-pile"),
  stockCount: document.getElementById("stock-count"),
  discardPile: document.getElementById("discard-pile"),
  message: document.getElementById("message"),
  discardBtn: document.getElementById("discard-btn"),
  knockBtn: document.getElementById("knock-btn"),
  sortBtn: document.getElementById("sort-btn"),
  deadwoodLabel: document.getElementById("deadwood-label"),
  playerScore: document.getElementById("player-score"),
  computerScore: document.getElementById("computer-score"),
  newHandBtn: document.getElementById("new-hand-btn"),
  newGameBtn: document.getElementById("new-game-btn"),
  gamesPlayedCount: document.getElementById("games-played-count"),
  rulesBtn: document.getElementById("rules-btn"),
  rulesModal: document.getElementById("rules-modal"),
  rulesCloseBtn: document.getElementById("rules-close-btn"),
  resultModal: document.getElementById("result-modal"),
  resultTitle: document.getElementById("result-title"),
  resultBody: document.getElementById("result-body"),
  resultCloseBtn: document.getElementById("result-close-btn"),
};

function setMessage(text) {
  els.message.textContent = text;
}

/* ---------- Dealing ---------- */

function startNewHand() {
  state.deck = shuffle(makeDeck());
  state.playerHand = state.deck.splice(0, 10);
  state.computerHand = state.deck.splice(0, 10);
  state.discardPile = state.deck.splice(0, 1);
  state.turn = "player";
  state.phase = "draw";
  state.selectedIndex = null;
  state.roundActive = true;
  state.drawnFromDiscard = false;
  state.manualOrder = false;

  sortHand(state.playerHand);
  setMessage("Your turn: draw from the Stock or Discard pile.");
  render();
}

function sortHand(hand) {
  const dir = state.sortAscending ? 1 : -1;
  hand.sort((a, b) => {
    if (a.suit !== b.suit) return SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
    return (a.rank - b.rank) * dir;
  });
}

/* ---------- Rendering ---------- */

function render() {
  renderComputerHand();
  renderPlayerHand();
  renderPiles();
  renderControls();
  renderScores();
}

function renderComputerHand() {
  els.computerHand.innerHTML = "";
  state.computerHand.forEach(() => {
    const back = document.createElement("div");
    back.className = "card-back";
    els.computerHand.appendChild(back);
  });
  els.computerCount.textContent = `(${state.computerHand.length})`;
}

function meldSortKey(meldCards) {
  const c = meldCards[0];
  return SUITS.indexOf(c.suit) * 100 + c.rank;
}

function meldLabel(meldCards) {
  const value = meldCards.reduce((sum, c) => sum + cardValue(c.rank), 0);
  const isSet = meldCards.every((c) => c.rank === meldCards[0].rank);
  return `${isSet ? "Set" : "Run"} · ${value} pts`;
}

function buildPlayerCardEl(card, meldMask, index) {
  const el = buildCardEl(card);
  if (meldMask & (1 << index)) el.classList.add("meld-hint");
  if (state.selectedIndex === index) el.classList.add("selected");

  el.addEventListener("click", () => onPlayerCardClick(index));

  el.draggable = true;
  el.addEventListener("dragstart", (e) => {
    draggedCardId = card.id;
    el.classList.add("dragging");
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", card.id);
  });
  el.addEventListener("dragend", () => {
    el.classList.remove("dragging");
  });
  el.addEventListener("dragover", (e) => {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  });
  el.addEventListener("dragenter", () => {
    if (draggedCardId !== null && draggedCardId !== card.id) el.classList.add("drag-over");
  });
  el.addEventListener("dragleave", () => {
    el.classList.remove("drag-over");
  });
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    el.classList.remove("drag-over");
    if (draggedCardId === null || draggedCardId === card.id) return;
    const fromIndex = state.playerHand.findIndex((c) => c.id === draggedCardId);
    const toIndex = state.playerHand.findIndex((c) => c.id === card.id);
    draggedCardId = null;
    if (fromIndex === -1 || toIndex === -1) return;
    const [moved] = state.playerHand.splice(fromIndex, 1);
    state.playerHand.splice(toIndex, 0, moved);
    state.manualOrder = true;
    render();
  });

  return el;
}

function buildHandGroup(cards, label, meldMask) {
  const isDeadwood = label.startsWith("Deadwood");
  const group = document.createElement("div");
  group.className = "hand-group" + (isDeadwood ? " deadwood-group" : " meld-group");

  const labelEl = document.createElement("div");
  labelEl.className = "group-label";
  labelEl.textContent = label;
  group.appendChild(labelEl);

  const cardsRow = document.createElement("div");
  cardsRow.className = "group-cards";
  cards.forEach((card) => {
    const i = state.playerHand.indexOf(card);
    cardsRow.appendChild(buildPlayerCardEl(card, meldMask, i));
  });
  group.appendChild(cardsRow);

  return group;
}

function renderPlayerHand() {
  els.playerHand.innerHTML = "";
  const arrangement = bestArrangement(state.playerHand);
  const meldMask = arrangement.meldMask;

  if (state.manualOrder) {
    state.playerHand.forEach((card, i) => {
      els.playerHand.appendChild(buildPlayerCardEl(card, meldMask, i));
    });
  } else {
    const sortedMelds = arrangement.melds.slice().sort((a, b) => meldSortKey(a) - meldSortKey(b));
    sortedMelds.forEach((meldCards) => {
      els.playerHand.appendChild(buildHandGroup(meldCards, meldLabel(meldCards), meldMask));
    });

    if (arrangement.deadwoodIndices.length > 0) {
      const deadwoodCards = arrangement.deadwoodIndices.map((i) => state.playerHand[i]);
      const label = `Deadwood · ${arrangement.deadwoodValue} pts`;
      els.playerHand.appendChild(buildHandGroup(deadwoodCards, label, meldMask));
    }
  }

  els.deadwoodLabel.textContent = `Deadwood: ${arrangement.deadwoodValue}`;
}

function buildCardEl(card) {
  const el = document.createElement("div");
  el.className = "card " + SUIT_COLOR[card.suit];
  const label = rankLabel(card.rank);
  const symbol = SUIT_SYMBOL[card.suit];
  el.innerHTML = `
    <div class="rank-top">${label}${symbol}</div>
    <div class="suit-center">${symbol}</div>
    <div class="rank-bottom">${label}${symbol}</div>
  `;
  return el;
}

function renderPiles() {
  els.stockPile.innerHTML = "";
  if (state.deck.length > 0) {
    const back = document.createElement("div");
    back.className = "card-back";
    els.stockPile.appendChild(back);
  }
  els.stockCount.textContent = `${state.deck.length} left`;

  els.discardPile.innerHTML = "";
  const top = state.discardPile[state.discardPile.length - 1];
  if (top) {
    els.discardPile.appendChild(buildCardEl(top));
  }
}

function renderControls() {
  const isPlayerDiscardPhase =
    state.roundActive && state.turn === "player" && state.phase === "discard";

  els.discardBtn.disabled = !(isPlayerDiscardPhase && state.selectedIndex !== null);

  let canKnock = false;
  if (isPlayerDiscardPhase && state.selectedIndex !== null) {
    const remaining = state.playerHand
      .slice(0, state.selectedIndex)
      .concat(state.playerHand.slice(state.selectedIndex + 1));
    const arrangement = bestArrangement(remaining);
    canKnock = arrangement.deadwoodValue <= 10;
  }
  els.knockBtn.disabled = !canKnock;
}

function renderScores() {
  els.playerScore.textContent = state.playerScore;
  els.computerScore.textContent = state.computerScore;
}

/* ---------- Player interaction ---------- */

function onPlayerCardClick(index) {
  if (!state.roundActive || state.turn !== "player" || state.phase !== "discard") return;
  state.selectedIndex = state.selectedIndex === index ? null : index;
  render();
}

els.stockPile.addEventListener("click", () => {
  if (!state.roundActive || state.turn !== "player" || state.phase !== "draw") return;
  if (state.deck.length <= 2) return; // stock exhausted guard
  const card = state.deck.shift();
  state.playerHand.push(card);
  if (!state.manualOrder) sortHand(state.playerHand);
  state.phase = "discard";
  state.drawnFromDiscard = false;
  setMessage("Select a card to discard, or knock if your deadwood is 10 or less.");
  render();
});

els.discardPile.addEventListener("click", () => {
  if (!state.roundActive || state.turn !== "player" || state.phase !== "draw") return;
  if (state.discardPile.length === 0) return;
  const card = state.discardPile.pop();
  state.playerHand.push(card);
  if (!state.manualOrder) sortHand(state.playerHand);
  state.phase = "discard";
  state.drawnFromDiscard = true;
  setMessage("Select a card to discard, or knock if your deadwood is 10 or less.");
  render();
});

els.discardBtn.addEventListener("click", () => {
  if (state.selectedIndex === null) return;
  const [card] = state.playerHand.splice(state.selectedIndex, 1);
  state.discardPile.push(card);
  state.selectedIndex = null;
  state.phase = "draw";
  state.turn = "computer";
  render();
  if (state.deck.length <= 2) {
    endRoundNoScore();
    return;
  }
  setMessage("Computer is thinking...");
  setTimeout(computerTurn, 900);
});

els.knockBtn.addEventListener("click", () => {
  if (state.selectedIndex === null) return;
  const [card] = state.playerHand.splice(state.selectedIndex, 1);
  state.discardPile.push(card);
  state.selectedIndex = null;
  render();
  finishRound("player");
});

els.sortBtn.addEventListener("click", () => {
  state.sortAscending = !state.sortAscending;
  state.manualOrder = false;
  els.sortBtn.textContent = state.sortAscending ? "Sort: Low → High" : "Sort: High → Low";
  sortHand(state.playerHand);
  render();
});

/* ---------- Computer AI ---------- */

function computerTurn() {
  if (!state.roundActive) return;

  const currentArrangement = bestArrangement(state.computerHand);
  const currentDeadwood = currentArrangement.deadwoodValue;

  const topDiscard = state.discardPile[state.discardPile.length - 1];
  let tookDiscard = false;

  if (topDiscard) {
    const withDiscard = state.computerHand.concat([topDiscard]);
    const choice = bestDiscardChoice(withDiscard);
    if (choice.arrangement.deadwoodValue < currentDeadwood) {
      state.discardPile.pop();
      state.computerHand.push(topDiscard);
      tookDiscard = true;
    }
  }

  if (!tookDiscard) {
    if (state.deck.length <= 2) {
      endRoundNoScore();
      return;
    }
    const card = state.deck.shift();
    state.computerHand.push(card);
  }

  render();

  setTimeout(() => {
    const choice = bestDiscardChoice(state.computerHand);
    const [discarded] = state.computerHand.splice(choice.discardIndex, 1);

    if (choice.arrangement.deadwoodValue <= 10) {
      state.discardPile.push(discarded);
      render();
      setMessage("Computer knocks!");
      setTimeout(() => finishRound("computer"), 700);
      return;
    }

    state.discardPile.push(discarded);
    state.turn = "player";
    state.phase = "draw";
    render();
    if (state.deck.length <= 2) {
      endRoundNoScore();
      return;
    }
    setMessage("Your turn: draw from the Stock or Discard pile.");
  }, 700);
}

/* ---------- Round resolution ---------- */

function endRoundNoScore() {
  state.roundActive = false;
  render();
  showResult("Stock Exhausted", "<p>The stock pile ran out. This hand is a draw with no score.</p>", false);
}

function finishRound(knocker) {
  state.roundActive = false;

  const knockerHand = knocker === "player" ? state.playerHand : state.computerHand;
  const defenderHand = knocker === "player" ? state.computerHand : state.playerHand;

  const knockerArrangement = bestArrangement(knockerHand);
  const defenderArrangement = bestArrangement(defenderHand);

  const isGin = knockerArrangement.deadwoodValue === 0;

  let resultHtml = "";
  let title = "";

  if (isGin) {
    const bonus = 25;
    const points = defenderArrangement.deadwoodValue + bonus;
    if (knocker === "player") {
      state.playerScore += points;
      title = "Gin! You win the hand";
    } else {
      state.computerScore += points;
      title = "Gin! Computer wins the hand";
    }
    resultHtml = `
      <p><strong>${knocker === "player" ? "You" : "Computer"}</strong> went Gin with 0 deadwood!</p>
      <p>${knocker === "player" ? "Computer" : "You"} had ${defenderArrangement.deadwoodValue} deadwood (no lay-offs allowed on Gin).</p>
      <p class="final">+${points} points</p>
    `;
  } else {
    const layoffResult = computeLayoffs(knockerArrangement.melds, defenderArrangement.deadwoodIndices.map((i) => defenderHand[i]));
    const defenderFinalDeadwood = defenderArrangement.deadwoodValue - layoffResult.laidOffValue;

    if (knockerArrangement.deadwoodValue < defenderFinalDeadwood) {
      const points = defenderFinalDeadwood - knockerArrangement.deadwoodValue;
      if (knocker === "player") {
        state.playerScore += points;
        title = "You win the hand";
      } else {
        state.computerScore += points;
        title = "Computer wins the hand";
      }
      resultHtml = `
        <p><strong>${knocker === "player" ? "You" : "Computer"}</strong> knocked with ${knockerArrangement.deadwoodValue} deadwood.</p>
        <p>${knocker === "player" ? "Computer" : "You"} had ${defenderArrangement.deadwoodValue} deadwood, reduced to ${defenderFinalDeadwood} after laying off ${layoffResult.laidOffValue} points.</p>
        <p class="final">+${points} points</p>
      `;
    } else {
      const undercutPoints = defenderFinalDeadwood - knockerArrangement.deadwoodValue + 25;
      if (knocker === "player") {
        state.computerScore += undercutPoints;
        title = "Undercut! Computer wins the hand";
      } else {
        state.playerScore += undercutPoints;
        title = "Undercut! You win the hand";
      }
      resultHtml = `
        <p><strong>${knocker === "player" ? "You" : "Computer"}</strong> knocked with ${knockerArrangement.deadwoodValue} deadwood.</p>
        <p>${knocker === "player" ? "Computer" : "You"} had ${defenderArrangement.deadwoodValue} deadwood, reduced to ${defenderFinalDeadwood} after laying off &mdash; equal or lower than the knocker!</p>
        <p><strong>${knocker === "player" ? "Computer" : "You"}</strong> earns the undercut bonus.</p>
        <p class="final">+${undercutPoints} points</p>
      `;
    }
  }

  render();
  revealComputerHand();
  showResult(title, resultHtml, true);
}

function revealComputerHand() {
  els.computerHand.innerHTML = "";
  const arrangement = bestArrangement(state.computerHand);
  state.computerHand.forEach((card, i) => {
    const el = buildCardEl(card);
    if (arrangement.meldMask & (1 << i)) el.classList.add("meld-hint");
    els.computerHand.appendChild(el);
  });
}

function showResult(title, bodyHtml, checkGameEnd) {
  els.resultTitle.textContent = title;
  let extra = "";
  if (checkGameEnd) {
    if (state.playerScore >= 100 || state.computerScore >= 100) {
      const winner = state.playerScore >= 100 ? "You" : "Computer";
      extra = `<p class="final">${winner} won the game with ${Math.max(state.playerScore, state.computerScore)} points!</p>`;
    }
  }
  els.resultBody.innerHTML = bodyHtml + extra;
  els.resultModal.classList.remove("hidden");
  renderScores();
}

els.resultCloseBtn.addEventListener("click", () => {
  els.resultModal.classList.add("hidden");
  setMessage('Click "New Hand" to keep playing.');
});

/* ---------- Top bar actions ---------- */

els.newHandBtn.addEventListener("click", () => {
  els.resultModal.classList.add("hidden");
  startNewHand();
});

els.newGameBtn.addEventListener("click", () => {
  state.playerScore = 0;
  state.computerScore = 0;
  els.resultModal.classList.add("hidden");
  startNewHand();
  incrementGamesPlayed();
});

els.rulesBtn.addEventListener("click", () => {
  els.rulesModal.classList.remove("hidden");
});
els.rulesCloseBtn.addEventListener("click", () => {
  els.rulesModal.classList.add("hidden");
});

/* ---------- Games played counter ---------- */

const GAMES_PLAYED_KEY = "ginRummyGamesPlayed";

function renderGamesPlayed(count) {
  els.gamesPlayedCount.textContent = count;
}

function incrementGamesPlayed() {
  const count = Number(localStorage.getItem(GAMES_PLAYED_KEY) || "0") + 1;
  localStorage.setItem(GAMES_PLAYED_KEY, count);
  renderGamesPlayed(count);
}

/* ---------- Init ---------- */

renderScores();
incrementGamesPlayed();
setMessage('Click "New Hand" to deal.');
