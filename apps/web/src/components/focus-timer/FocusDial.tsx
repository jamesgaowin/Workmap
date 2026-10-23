import { focusAlarmsEnabled, phaseElapsedMs, sessionElapsedMs, type FocusPersisted } from '@/lib/focus-timer-model';

function point(minutes: number, radius: number): [number, number] {
  const rad = (minutes / 60) * Math.PI * 2 - Math.PI / 2;
  return [100 + Math.cos(rad) * radius, 100 + Math.sin(rad) * radius];
}

/** A hand whose shaft passes through the dial center (100, 100). */
function handEnds(minutes: number, tip: number, tail: number) {
  const [x2, y2] = point(minutes, tip);
  const [x1, y1] = point(minutes + 30, tail);
  return { x1, y1, x2, y2 };
}

export function FocusDial({ state, now }: { state: FocusPersisted; now: number }) {
  const elapsed = phaseElapsedMs(state, now);
  const silent = !focusAlarmsEnabled(state);
  const phaseMinutes = elapsed / 60_000;
  const minuteValue = silent
    ? (sessionElapsedMs(state, now) / 60_000) % 60
    : state.phase === 'rest'
      ? state.workMinutes + phaseMinutes
      : phaseMinutes;
  const secondValue = ((silent ? sessionElapsedMs(state, now) : elapsed) % 60_000) / 1000;
  const minute = handEnds(minuteValue, 58, 16);
  const second = handEnds(secondValue, 74, 20);
  const [wx, wy] = point(state.workMinutes, 78);
  const [rx, ry] = point(state.workMinutes + state.restMinutes, 70);
  const ticks = Array.from({ length: 60 }, (_, i) => {
    const major = i % 5 === 0;
    const [x1, y1] = point(i, major ? 80 : 84);
    const [x2, y2] = point(i, 90);
    return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} className={major ? 'is-major' : ''} />;
  });

  const wash =
    state.status === 'idle' ? '' : state.phase === 'rest' ? ' is-break' : ' is-focus';
  const live = state.status === 'running' ? ' is-live' : '';

  const numerals = [0, 10, 20, 30, 40, 50].map((n) => {
    const [x, y] = point(n === 0 ? 0 : n, 66);
    return (
      <text key={n} x={x} y={y} textAnchor="middle" dominantBaseline="middle">
        {n === 0 ? '60' : n}
      </text>
    );
  });

  return (
    <div className="aimlink-focus-dial" aria-hidden={false}>
      <svg viewBox="0 0 200 200" role="img" aria-label={silent ? 'Timer' : state.phase === 'work' ? 'Work' : 'Rest'}>
        <defs>
          <linearGradient id="aimlink-focus-bezel" x1="16%" y1="6%" x2="86%" y2="96%">
            <stop offset="0%" stopColor="#f8f3ec" />
            <stop offset="22%" stopColor="#e4d9cc" />
            <stop offset="48%" stopColor="#c9baa8" />
            <stop offset="74%" stopColor="#a89484" />
            <stop offset="100%" stopColor="#7d6f62" />
          </linearGradient>
          <radialGradient id="aimlink-focus-face" cx="50%" cy="42%" r="72%">
            <stop offset="0%" stopColor="#fffdfb" />
            <stop offset="72%" stopColor="#f7f1e8" />
            <stop offset="100%" stopColor="#efe4d6" />
          </radialGradient>
          <radialGradient id="aimlink-focus-wash-work" cx="50%" cy="48%" r="62%">
            <stop offset="0%" stopColor="#f8ddd4" stopOpacity="0.9" />
            <stop offset="42%" stopColor="#f6d3c8" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#f8ddd4" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="aimlink-focus-wash-rest" cx="50%" cy="48%" r="62%">
            <stop offset="0%" stopColor="#d9f0e6" stopOpacity="0.92" />
            <stop offset="42%" stopColor="#cfe8dc" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#d9f0e6" stopOpacity="0" />
          </radialGradient>
        </defs>
        <circle className="aimlink-focus-dial__case" cx="100" cy="100" r="98" />
        <circle className="aimlink-focus-dial__groove" cx="100" cy="100" r="93" />
        <circle className="aimlink-focus-dial__lip" cx="100" cy="100" r="91.15" />
        <circle className="aimlink-focus-dial__face" cx="100" cy="100" r="90" />
        {wash ? <circle className={`aimlink-focus-dial__wash${wash}${live}`} cx="100" cy="100" r="88" /> : null}
        <g className="aimlink-focus-dial__ticks">{ticks}</g>
        <g className="aimlink-focus-dial__numerals">{numerals}</g>
        {silent ? null : (
          <>
            {state.restMinutes > 0 ? (
              <>
                <line className="aimlink-focus-dial__hand aimlink-focus-dial__hand--rest" x1="100" y1="100" x2={rx} y2={ry} />
                <circle className="aimlink-focus-dial__rest-tip" cx={rx} cy={ry} r="3.2" />
              </>
            ) : null}
            <line className="aimlink-focus-dial__hand aimlink-focus-dial__hand--work" x1="100" y1="100" x2={wx} y2={wy} />
            <circle className="aimlink-focus-dial__work-tip" cx={wx} cy={wy} r="3.4" />
          </>
        )}
        <line
          className="aimlink-focus-dial__hand aimlink-focus-dial__hand--minute"
          x1={minute.x1}
          y1={minute.y1}
          x2={minute.x2}
          y2={minute.y2}
        />
        <line
          className="aimlink-focus-dial__hand aimlink-focus-dial__hand--second"
          x1={second.x1}
          y1={second.y1}
          x2={second.x2}
          y2={second.y2}
        />
        <circle className="aimlink-focus-dial__cap" cx="100" cy="100" r="4.5" />
      </svg>
    </div>
  );
}
