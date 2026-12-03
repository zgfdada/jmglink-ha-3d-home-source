const REPORT_TRANSITION_MS = 200;

function percentage(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

function directionOf(state) {
  if (state === 'opening') return 1;
  if (state === 'closing') return -1;
  return 0;
}

export function createCurtainMotion({ feedbackMode = 'reported', travelSeconds = 20 } = {}) {
  const estimated = feedbackMode === 'estimated';
  const fullTravelMs = Number.isFinite(travelSeconds) && travelSeconds > 0 ? travelSeconds * 1000 : 20000;
  let segment = null;
  let intent = null;
  let lastState, lastPosition, lastTimestamp = -Infinity;
  let lastNumeric = null;

  function positionAt(now) {
    if (!segment) return null;
    const { from, to, start, duration } = segment;
    if (!duration || now >= start + duration) return to;
    return from + (to - from) * Math.max(0, (now - start) / duration);
  }

  function isMoving(now) {
    return segment !== null && now < segment.start + segment.duration;
  }

  function move(to, now, timed) {
    if (to === null || (segment && segment.to === to)) return;
    const from = positionAt(now) ?? to;
    const duration = from === to ? 0 : timed ? Math.abs(to - from) * fullTravelMs / 100 : REPORT_TRANSITION_MS;
    segment = { from, to, start: now, duration };
  }

  function freeze(now) {
    const position = positionAt(now);
    if (position !== null) segment = { from: position, to: position, start: now, duration: 0 };
  }

  function startTravel(target, now, local) {
    const start = positionAt(now);
    const priorDirection = intent?.direction || directionOf(lastState);
    intent = { target, local, priorDirection, baseline: lastNumeric ?? start, acknowledged: false, confirmed: false,
      direction: start === null ? 0 : Math.sign(target - start) };
    if (start !== null) move(target, now, true);
  }

  function command(target, now) {
    if (target === 'stop') {
      freeze(now);
      intent = { target: null, baseline: lastNumeric, priorDirection: intent?.direction || directionOf(lastState) };
    } else if (estimated && percentage(target) !== null) {
      startTravel(percentage(target), now, true);
    }
  }

  function report({ state, position, updatedAt }, now) {
    const timestamp = typeof updatedAt === 'number' ? updatedAt : Date.parse(updatedAt);
    if (Number.isFinite(timestamp)) {
      if (timestamp < lastTimestamp) return;
      lastTimestamp = timestamp;
    }
    const numeric = percentage(position);
    if (lastState === state && lastPosition === numeric) return;
    const previousState = lastState;
    lastState = state;
    lastPosition = numeric;
    if (!state || state === 'unknown' || state === 'unavailable') {
      freeze(now);
      intent = null;
      return;
    }
    const previousNumeric = lastNumeric;
    if (numeric !== null) lastNumeric = numeric;
    const direction = directionOf(state);
    // HA's "open" can also mean partially open. Only infer its endpoint when
    // there is no better position and this report is not an in-flight echo.
    const endpoint = state === 'closed' ? 0 : state === 'open' ? 100 : null;
    const observed = numeric ?? (state === 'closed' || lastNumeric === null ? endpoint : null);
    if (!estimated) {
      if (observed !== null) move(observed, now, false);
      return;
    }

    if (intent?.confirmed && !isMoving(now)) intent = null;
    if (direction) {
      if (!segment && numeric !== null) move(numeric, now, false);
      if (intent && intent.target !== null) {
        if (!intent.direction && segment) intent.direction = Math.sign(intent.target - positionAt(now));
        if (!intent.direction || direction === intent.direction) {
          intent.acknowledged = true;
          if (segment) move(intent.target, now, true);
          return;
        }
        // A previous direction can arrive after a local reversal.
        if (intent.local && !intent.acknowledged && direction === intent.priorDirection && isMoving(now)) return;
      }
      if (intent?.target === null && direction === intent.priorDirection &&
        (numeric === null || numeric === intent.baseline)) return;
      startTravel(direction === 1 ? 100 : 0, now, false);
      return;
    }

    if (state === 'stopped' || state === 'idle') {
      if (intent?.target !== null) {
        freeze(now);
        intent = { target: null, baseline: previousNumeric };
      }
    }
    if (intent?.target === null) {
      intent.priorDirection = 0;
      if (numeric !== null && numeric !== intent.baseline) {
        move(numeric, now, false);
        intent = null;
      }
      return;
    }
    if (intent) {
      const reported = numeric ?? (state === 'open' && intent.direction >= 0 ? intent.target : endpoint);
      if (reported === intent.target) {
        intent.confirmed = true;
        if (!segment) move(reported, now, false);
        return;
      }
      // No percentage on a transition from closing to open can mean an
      // external stop partway. Retain the visually reached position.
      if (state === 'open' && previousState === 'closing' && intent.target === 0 &&
        (numeric === null || numeric === intent.baseline)) {
        command('stop', now);
        return;
      }
      if (reported === null || reported === intent.baseline) return;
      if (numeric === null && directionOf(previousState) === 0 && isMoving(now)) return;
    }
    if (observed !== null) {
      move(observed, now, false);
      intent = null;
    }
  }

  return { report, command, positionAt, isMoving };
}
