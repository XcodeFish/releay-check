export function appStyles(): string {
  return String.raw`
    :root {
      color-scheme: dark;
      --bg: #06080c;
      --bg-1: rgba(15, 22, 32, .86);
      --bg-2: rgba(22, 31, 45, .78);
      --panel: rgba(14, 20, 29, .84);
      --ink: #f4f7fb;
      --text: #cfd8e3;
      --muted: #8391a3;
      --line: rgba(158, 177, 199, .18);
      --line-strong: rgba(158, 177, 199, .32);
      --primary: #00d488;
      --info: #5eead4;
      --warn: #fbbf24;
      --bad: #fb7185;
      --accent: #a78bfa;
      --shadow: 0 22px 70px rgba(0, 0, 0, .34);
    }
    :root[data-theme="light"] {
      color-scheme: light;
      --bg: #f6f8fb;
      --bg-1: rgba(255, 255, 255, .86);
      --bg-2: rgba(245, 248, 252, .92);
      --panel: rgba(255, 255, 255, .9);
      --ink: #111827;
      --text: #334155;
      --muted: #64748b;
      --line: rgba(15, 23, 42, .12);
      --line-strong: rgba(15, 23, 42, .22);
      --shadow: 0 20px 55px rgba(15, 23, 42, .12);
    }
    * { box-sizing: border-box; }
    html { scroll-behavior: smooth; }
    body {
      margin: 0;
      min-height: 100vh;
      color: var(--ink);
      background:
        linear-gradient(90deg, rgba(94,234,212,.045) 1px, transparent 1px),
        linear-gradient(rgba(0,212,136,.035) 1px, transparent 1px),
        radial-gradient(circle at 12% 0%, rgba(0,212,136,.18), transparent 30rem),
        radial-gradient(circle at 86% 10%, rgba(167,139,250,.14), transparent 28rem),
        var(--bg);
      background-size: 44px 44px, 44px 44px, auto, auto, auto;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    }
    button, input, select { font: inherit; }
    button { border: 0; cursor: pointer; }
    button:disabled { cursor: not-allowed; opacity: .48; }
    .mono { font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, ui-monospace, monospace; font-variant-numeric: tabular-nums; }
    .hidden { display: none !important; }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      min-height: 58px;
      border-bottom: 1px solid var(--line);
      background: color-mix(in srgb, var(--bg) 76%, transparent);
      backdrop-filter: blur(18px);
    }
    .topbar-inner, .shell { width: min(1480px, calc(100% - 36px)); margin: 0 auto; }
    .topbar-inner { min-height: 58px; display: grid; grid-template-columns: 240px 1fr 260px; align-items: center; gap: 14px; }
    .brand { display: inline-flex; align-items: center; gap: 10px; color: inherit; text-decoration: none; font-weight: 900; }
    .brand-mark { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 8px; color: #04110b; background: linear-gradient(135deg, #eafff3, var(--primary)); box-shadow: 0 0 26px rgba(0,212,136,.22); }
    .brand small { display: block; margin-top: 2px; color: var(--muted); font: 600 11px/1.2 Inter, sans-serif; }
    .tabs { display: flex; justify-content: center; align-items: center; gap: 8px; }
    .tab {
      height: 38px; padding: 0 14px; border-radius: 8px;
      color: var(--muted); background: transparent; font-weight: 800;
    }
    .tab.is-active { color: var(--ink); background: var(--bg-1); box-shadow: inset 0 0 0 1px var(--line-strong); }
    .theme { display: flex; justify-content: flex-end; gap: 4px; }
    .theme button {
      height: 30px; padding: 0 10px; border-radius: 7px; color: var(--muted); background: transparent; font-size: 12px; font-weight: 800;
    }
    .theme button.is-active { color: #04110b; background: var(--primary); }
    .shell { padding: 28px 0 48px; }
    section[data-route] { display: none; }
    section[data-route].is-active { display: block; }
    .hero { text-align: center; padding: 34px 16px 28px; }
    .eyebrow { display: inline-flex; align-items: center; gap: 8px; color: var(--primary); border: 1px solid rgba(0,212,136,.24); background: rgba(0,212,136,.08); min-height: 28px; padding: 0 10px; border-radius: 8px; font: 800 12px/1 Inter, sans-serif; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--primary); box-shadow: 0 0 0 5px rgba(0,212,136,.12); }
    .dot.warn { background: var(--warn); box-shadow: 0 0 0 5px rgba(251,191,36,.12); }
    .dot.bad { background: var(--bad); box-shadow: 0 0 0 5px rgba(251,113,133,.12); }
    h1 { margin: 14px 0 0; font-size: clamp(36px, 5vw, 68px); line-height: .98; letter-spacing: 0; }
    h1 em { color: var(--primary); font-style: normal; }
    .hero p { max-width: 760px; margin: 14px auto 0; color: var(--text); font-size: 16px; line-height: 1.72; }
    .grid { display: grid; gap: 16px; }
    .home-grid { grid-template-columns: minmax(0, 1fr) 420px; align-items: start; }
    .card {
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--panel);
      box-shadow: var(--shadow);
      overflow: hidden;
    }
    .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; padding: 16px 18px; border-bottom: 1px solid var(--line); }
    .card-head h2 { margin: 0; font-size: 18px; }
    .sub { margin-top: 5px; color: var(--muted); font-size: 12.5px; line-height: 1.6; }
    .card-body { padding: 18px; }
    .fields { display: grid; gap: 12px; }
    label.field { display: grid; gap: 7px; color: var(--text); font-weight: 800; font-size: 13px; }
    .input {
      display: flex; align-items: center; min-height: 48px; border: 1px solid var(--line-strong); border-radius: 8px; background: var(--bg-2); overflow: hidden;
    }
    .input span { padding-left: 12px; color: var(--muted); font-size: 12px; }
    .input input { width: 100%; min-width: 0; border: 0; outline: 0; padding: 12px; color: var(--ink); background: transparent; }
    .actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: flex-end; align-items: center; margin-top: 14px; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 42px; padding: 0 16px; border-radius: 8px; font-weight: 900;
    }
    .btn.primary { color: #04110b; background: var(--primary); }
    .btn.secondary { color: var(--ink); background: rgba(94,234,212,.1); border: 1px solid rgba(94,234,212,.28); }
    .btn.ghost { color: var(--text); background: var(--bg-1); border: 1px solid var(--line-strong); }
    .btn.is-loading { position: relative; overflow: hidden; border-color: rgba(94,234,212,.42); animation: softPulse 1.25s ease-in-out infinite; }
    .btn.is-loading::after {
      content: "";
      position: absolute;
      inset: 0;
      transform: translateX(-100%);
      background: linear-gradient(90deg, transparent, rgba(255,255,255,.24), transparent);
      animation: skeletonSweep 1.2s ease-in-out infinite;
    }
    .chip {
      display: inline-flex; align-items: center; gap: 6px; min-height: 26px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); background: rgba(255,255,255,.04); font: 800 11px/1 Inter, sans-serif; white-space: nowrap;
    }
    .chip.ok { color: var(--primary); border-color: rgba(0,212,136,.26); background: rgba(0,212,136,.1); }
    .chip.warn { color: var(--warn); border-color: rgba(251,191,36,.26); background: rgba(251,191,36,.1); }
    .chip.bad { color: var(--bad); border-color: rgba(251,113,133,.26); background: rgba(251,113,133,.1); }
    .chip.info { color: var(--info); border-color: rgba(94,234,212,.28); background: rgba(94,234,212,.1); }
    .pulse-chip { animation: softPulse 1.35s ease-in-out infinite; }
    .summary-grid, .kpi-grid, .score-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
    .mini { min-height: 78px; padding: 12px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-1); }
    .mini span { display: block; color: var(--muted); font-size: 12px; }
    .mini b { display: block; margin-top: 8px; overflow: hidden; color: var(--ink); font-size: 14px; text-overflow: ellipsis; white-space: nowrap; }
    .model-card-head { align-items: center; }
    .model-head-actions { display: inline-flex; align-items: center; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
    .model-list {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      max-height: 392px;
      overflow: auto;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background:
        linear-gradient(180deg, rgba(255,255,255,.045), rgba(255,255,255,.018)),
        color-mix(in srgb, var(--bg-1) 78%, transparent);
      scrollbar-width: thin;
      scrollbar-color: rgba(94,234,212,.45) transparent;
    }
    .model-list::-webkit-scrollbar { width: 8px; }
    .model-list::-webkit-scrollbar-thumb { border-radius: 999px; background: rgba(94,234,212,.42); }
    .model-list > .mini { grid-column: 1 / -1; margin: 0; }
    .model-list.is-loading {
      position: relative;
      border-color: rgba(94,234,212,.34);
      box-shadow: inset 0 0 0 1px rgba(94,234,212,.08);
    }
    .model-list.is-loading::before {
      content: "";
      position: absolute;
      inset: 0;
      transform: translateX(-100%);
      background: linear-gradient(90deg, transparent, rgba(94,234,212,.12), transparent);
      animation: skeletonSweep 1.25s ease-in-out infinite;
      pointer-events: none;
      z-index: 1;
    }
    .model-row {
      position: relative;
      display: grid;
      align-content: center;
      width: 100%;
      min-height: 88px;
      padding: 14px 34px 14px 14px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background:
        linear-gradient(145deg, rgba(255,255,255,.055), rgba(255,255,255,.018)),
        var(--bg-1);
      box-shadow: inset 0 1px 0 rgba(255,255,255,.045);
      transition: border-color .16s ease, background .16s ease, transform .16s ease, box-shadow .16s ease;
    }
    .model-row::after {
      content: "";
      position: absolute;
      top: 12px;
      right: 12px;
      width: 10px;
      height: 10px;
      border: 1px solid var(--line-strong);
      border-radius: 999px;
      background: rgba(255,255,255,.035);
    }
    .model-row:hover { transform: translateY(-1px); border-color: rgba(94,234,212,.32); box-shadow: inset 0 1px 0 rgba(255,255,255,.06), 0 12px 28px rgba(0,0,0,.12); }
    .model-row:has(input:checked) {
      border-color: rgba(0,212,136,.56);
      background:
        linear-gradient(145deg, rgba(0,212,136,.16), rgba(94,234,212,.06)),
        var(--bg-1);
      box-shadow: inset 0 0 0 1px rgba(0,212,136,.12), 0 14px 34px rgba(0,212,136,.08);
    }
    .model-row:has(input:checked)::after { border-color: rgba(0,212,136,.3); background: var(--primary); box-shadow: 0 0 16px rgba(0,212,136,.32); }
    .model-row:focus-within { outline: 2px solid rgba(94,234,212,.35); outline-offset: 2px; }
    .model-row input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
    .model-token { min-width: 0; display: grid; gap: 8px; }
    .model-row .name { display: block; min-width: 0; overflow-wrap: anywhere; color: var(--ink); font-size: 14.5px; font-weight: 900; line-height: 1.35; }
    .model-meta { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
    .model-meta .chip { max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
    .model-meta small { min-width: 0; overflow: hidden; color: var(--muted); font-size: 10.5px; text-overflow: ellipsis; white-space: nowrap; }
    .model-row-loading { min-height: 88px; pointer-events: none; animation: loadingCardBreathe 1.45s ease-in-out infinite; }
    .model-row-loading::after { background: rgba(94,234,212,.22); border-color: rgba(94,234,212,.3); animation: signalPulse 1.35s ease-in-out infinite; }
    .model-loading-line {
      display: block;
      width: 68%;
      height: 13px;
      border-radius: 999px;
      background: rgba(148,163,184,.2);
    }
    .model-loading-line.short { width: 38%; height: 9px; margin-top: 10px; background: rgba(148,163,184,.14); }
    .toast-host {
      position: fixed;
      top: 72px;
      right: max(18px, calc((100vw - 1480px) / 2));
      z-index: 60;
      display: grid;
      gap: 10px;
      width: min(420px, calc(100vw - 32px));
      pointer-events: none;
    }
    .toast {
      display: grid;
      grid-template-columns: 16px minmax(0, 1fr) 28px;
      gap: 10px;
      align-items: start;
      padding: 12px;
      border: 1px solid var(--line-strong);
      border-radius: 8px;
      background: color-mix(in srgb, var(--panel) 92%, var(--bg));
      box-shadow: var(--shadow);
      pointer-events: auto;
      animation: toastIn .18s ease-out;
    }
    .toast.ok { border-color: rgba(0,212,136,.32); }
    .toast.warn { border-color: rgba(251,191,36,.34); }
    .toast.bad { border-color: rgba(251,113,133,.34); }
    .toast b { display: block; color: var(--ink); font-size: 13px; }
    .toast p { margin: 4px 0 0; color: var(--text); font-size: 12.5px; line-height: 1.5; }
    .toast button {
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      border-radius: 7px;
      color: var(--muted);
      background: transparent;
      font-size: 18px;
      line-height: 1;
    }
    .toast button:hover { color: var(--ink); background: rgba(255,255,255,.055); }
    .toast.is-hiding { opacity: 0; transform: translateY(-4px); transition: opacity .18s ease, transform .18s ease; }
    .stagebar {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 8px;
      margin: 0 0 16px;
    }
    .stage {
      min-height: 62px;
      display: grid;
      align-content: center;
      gap: 4px;
      padding: 10px 12px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--bg-1);
      color: var(--muted);
    }
    .stage b { color: var(--text); font-size: 13px; }
    .stage span { font-size: 11.5px; line-height: 1.35; }
    .stage.is-done { border-color: rgba(0,212,136,.28); background: rgba(0,212,136,.075); }
    .stage.is-done b { color: var(--primary); }
    .stage.is-active { border-color: rgba(94,234,212,.42); background: rgba(94,234,212,.1); box-shadow: inset 0 0 0 1px rgba(94,234,212,.08); animation: softPulse 1.6s ease-in-out infinite; }
    .stage.is-active b { color: var(--ink); }
    .suite-row, .publish-row { display: grid; gap: 8px; }
    .seg { display: grid; grid-template-columns: repeat(auto-fit, minmax(138px, 1fr)); gap: 8px; }
    .seg button, .captcha {
      min-height: 58px; padding: 12px; border: 1px solid var(--line); border-radius: 8px; color: var(--text); background: var(--bg-1); text-align: left;
    }
    .seg button.is-active { border-color: rgba(0,212,136,.34); background: rgba(0,212,136,.1); color: var(--ink); }
    .rank-policy {
      display: grid;
      gap: 10px;
      padding: 12px;
      border: 1px solid rgba(94,234,212,.28);
      border-radius: 8px;
      background: linear-gradient(145deg, rgba(94,234,212,.11), rgba(167,139,250,.06));
    }
    .rank-policy-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .rank-policy-head b { color: var(--ink); }
    .rank-scope { display: grid; gap: 7px; color: var(--text); font-size: 12px; line-height: 1.5; }
    .rank-scope span { display: block; padding: 8px 10px; border: 1px solid var(--line); border-radius: 7px; background: rgba(255,255,255,.035); }
    .rank-scope b { color: var(--ink); margin-right: 6px; }
    .captcha { display: grid; gap: 10px; }
    .local-captcha { display: flex; justify-content: space-between; align-items: center; gap: 12px; color: var(--text); font-weight: 800; }
    .captcha input { width: 18px; height: 18px; accent-color: var(--primary); }
    .turnstile-box { min-height: 68px; display: grid; align-items: center; }
    .warning { display: none; margin-top: 10px; padding: 12px; border: 1px solid rgba(251,191,36,.28); border-radius: 8px; color: var(--text); background: rgba(251,191,36,.08); font-size: 13px; line-height: 1.65; }
    .warning.is-visible { display: block; }
    .dimension-list { display: grid; gap: 10px; }
    .dimension {
      border: 1px solid var(--line); border-radius: 8px; background: var(--bg-1); overflow: hidden;
    }
    .dimension-top { display: grid; grid-template-columns: minmax(0, 1fr) 80px max-content; gap: 12px; align-items: center; padding: 12px; }
    .dimension h3 { margin: 0; font-size: 14px; }
    .bar { height: 8px; border-radius: 999px; background: rgba(255,255,255,.09); overflow: hidden; }
    .bar i { display: block; height: 100%; width: var(--w); background: var(--c); border-radius: inherit; }
    .subchecks { display: grid; gap: 7px; padding: 0 12px 12px; }
    .subcheck { display: grid; grid-template-columns: 76px minmax(0, 1fr) 72px; gap: 8px; align-items: center; padding: 8px 10px; border-radius: 7px; background: color-mix(in srgb, var(--bg-2) 86%, transparent); color: var(--text); font-size: 12px; }
    .results { display: grid; gap: 12px; }
    .empty-report {
      min-height: 150px;
      display: grid;
      align-content: center;
      justify-items: start;
      gap: 10px;
      padding: 18px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--bg-1);
    }
    .empty-report b { color: var(--ink); font-size: 18px; }
    .empty-report p { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.65; }
    .result-card { padding: 14px; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-1); }
    .result-head { display: flex; justify-content: space-between; gap: 12px; align-items: flex-start; }
    .result-head h3 { margin: 0; font-size: 18px; }
    .big-score { font: 900 34px/1 "SFMono-Regular", Consolas, monospace; color: var(--ink); }
    .run-dashboard {
      position: relative;
      display: grid;
      grid-template-columns: 148px minmax(0, 1fr);
      gap: 16px;
      padding: 16px;
      overflow: hidden;
      border: 1px solid var(--line);
      border-radius: 8px;
      background:
        linear-gradient(90deg, rgba(94,234,212,.045) 1px, transparent 1px),
        linear-gradient(rgba(0,212,136,.035) 1px, transparent 1px),
        linear-gradient(145deg, rgba(0,212,136,.08), rgba(167,139,250,.04)),
        var(--bg-1);
      background-size: 26px 26px, 26px 26px, auto, auto;
    }
    .run-dashboard::before {
      content: "";
      position: absolute;
      inset: 0;
      transform: translateX(-110%);
      background: linear-gradient(90deg, transparent, rgba(94,234,212,.08), transparent);
      animation: runSweep 2.8s ease-in-out infinite;
      pointer-events: none;
    }
    .run-dashboard > * { position: relative; z-index: 1; }
    .run-dial {
      width: 132px;
      aspect-ratio: 1;
      display: grid;
      place-items: center;
      align-content: center;
      align-self: start;
      border-radius: 999px;
      background:
        radial-gradient(circle at center, var(--bg) 0 56%, transparent 57%),
        conic-gradient(var(--primary) 0 var(--p, 0%), rgba(255,255,255,.09) var(--p, 0%) 100%);
      box-shadow: inset 0 0 0 1px var(--line), 0 14px 42px rgba(0,0,0,.2);
    }
    .run-dial strong { display: block; color: var(--ink); font: 900 34px/1 "SFMono-Regular", Consolas, monospace; text-align: center; }
    .run-dial span { display: block; color: var(--muted); font-size: 11px; margin-top: 2px; text-align: center; }
    .run-main { min-width: 0; }
    .run-kpis { margin-top: 12px; }
    .run-phase-rail {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 8px;
      margin-top: 14px;
    }
    .run-phase {
      min-width: 0;
      min-height: 66px;
      display: grid;
      align-content: center;
      gap: 4px;
      padding: 10px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: rgba(255,255,255,.032);
      color: var(--muted);
    }
    .run-phase span { color: var(--muted); font-size: 10px; font-weight: 900; }
    .run-phase b { min-width: 0; overflow: hidden; color: var(--text); font-size: 12.5px; text-overflow: ellipsis; white-space: nowrap; }
    .run-phase small { min-width: 0; overflow: hidden; color: var(--muted); font-size: 10.5px; text-overflow: ellipsis; white-space: nowrap; }
    .run-phase.is-active { border-color: rgba(94,234,212,.45); background: rgba(94,234,212,.09); animation: softPulse 1.5s ease-in-out infinite; }
    .run-phase.is-active b { color: var(--ink); }
    .run-phase.is-done { border-color: rgba(0,212,136,.3); background: rgba(0,212,136,.075); }
    .run-phase.is-done span, .run-phase.is-done b { color: var(--primary); }
    .run-console-grid {
      display: grid;
      grid-template-columns: 168px minmax(0, 1fr);
      gap: 12px;
      align-items: stretch;
    }
    .run-signal {
      min-height: 146px;
      display: grid;
      align-content: space-between;
      gap: 12px;
      margin-top: 12px;
      padding: 12px;
      border: 1px solid rgba(94,234,212,.24);
      border-radius: 8px;
      background: rgba(5, 7, 10, .22);
    }
    .run-signal span { display: block; color: var(--muted); font-size: 10px; font-weight: 900; }
    .run-signal b { display: block; margin-top: 8px; color: var(--primary); font: 900 18px/1 "SFMono-Regular", Consolas, monospace; }
    .signal-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
    }
    .signal-grid i {
      display: block;
      aspect-ratio: 1;
      border: 1px solid var(--line);
      border-radius: 4px;
      background: rgba(255,255,255,.04);
    }
    .signal-grid i.is-on {
      border-color: rgba(0,212,136,.36);
      background: var(--primary);
      box-shadow: 0 0 18px rgba(0,212,136,.24);
      animation: signalPulse 1.7s ease-in-out infinite;
      animation-delay: var(--delay);
    }
    .run-progress { margin-top: 14px; }
    .run-progress i {
      position: relative;
      overflow: hidden;
      box-shadow: 0 0 18px rgba(0,212,136,.18);
    }
    .run-progress i::after {
      content: "";
      position: absolute;
      inset: 0;
      transform: translateX(-100%);
      background: linear-gradient(90deg, transparent, rgba(255,255,255,.42), transparent);
      animation: progressFlow 1.15s linear infinite;
    }
    .event-log-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      margin-top: 14px;
      color: var(--muted);
      font-size: 11px;
      font-weight: 900;
      text-transform: uppercase;
    }
    .event-log-head b { color: var(--muted); font-size: 10px; }
    .report-hero {
      display: grid;
      grid-template-columns: 270px minmax(0, 1fr);
      gap: 12px;
    }
    .verdict-card {
      min-height: 210px;
      display: grid;
      align-content: space-between;
      padding: 16px;
      border: 1px solid rgba(0,212,136,.32);
      border-radius: 8px;
      background: linear-gradient(145deg, rgba(0,212,136,.12), rgba(94,234,212,.045));
    }
    .grade-line { display: flex; align-items: flex-end; gap: 10px; }
    .grade-line strong { color: var(--ink); font: 900 64px/.86 "SFMono-Regular", Consolas, monospace; }
    .grade-line span { color: var(--primary); font-weight: 900; margin-bottom: 7px; }
    .verdict-card h3 { margin: 14px 0 0; color: var(--ink); font-size: 18px; }
    .verdict-card p { margin: 9px 0 0; color: var(--text); font-size: 13px; line-height: 1.6; }
    .report-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
    .result-actions, .share-box {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
      margin-top: 12px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; background: rgba(255,255,255,.035);
    }
    .share-box { margin-top: 0; }
    .result-actions span, .share-box span { color: var(--muted); font-size: 12px; font-weight: 800; }
    .result-actions b, .share-box b { min-width: 0; overflow: hidden; color: var(--ink); font-size: 12px; text-overflow: ellipsis; white-space: nowrap; }
    .event-log { display: grid; gap: 7px; margin-top: 12px; }
    .event-row {
      display: grid; grid-template-columns: 74px minmax(0, 1fr) max-content; gap: 8px; align-items: center;
      padding: 8px 10px; border: 1px solid var(--line); border-radius: 7px; background: rgba(255,255,255,.035);
      color: var(--text); font-size: 12px;
      animation: eventIn .2s ease-out;
    }
    .event-row .event-main { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .event-row .event-meta { color: var(--muted); font: 700 11px "SFMono-Regular", Consolas, monospace; }
    .matrix-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 8px; background: var(--bg-1); }
    .result-matrix { min-width: 1120px; }
    .score-cell { color: var(--ink); font: 900 18px/1 "SFMono-Regular", Consolas, monospace; }
    .verdict-cell {
      min-width: 280px;
      max-width: 420px;
      overflow-wrap: anywhere;
      white-space: normal;
      line-height: 1.55;
    }
    .heat {
      display: inline-grid;
      place-items: center;
      min-width: 48px;
      min-height: 28px;
      padding: 0 8px;
      border: 1px solid var(--line);
      border-radius: 7px;
      font: 900 12px/1 "SFMono-Regular", Consolas, monospace;
      background: rgba(255,255,255,.04);
    }
    .heat.good { color: var(--primary); border-color: rgba(0,212,136,.24); background: rgba(0,212,136,.1); }
    .heat.mid { color: var(--warn); border-color: rgba(251,191,36,.24); background: rgba(251,191,36,.1); }
    .heat.low { color: var(--bad); border-color: rgba(251,113,133,.24); background: rgba(251,113,133,.1); }
    .heat.empty { color: var(--muted); border-color: var(--line); background: rgba(255,255,255,.03); }
    .evidence-list { display: grid; gap: 10px; }
    .evidence-block {
      border: 1px solid var(--line);
      border-radius: 8px;
      background: var(--bg-1);
      overflow: hidden;
    }
    .evidence-block summary {
      min-height: 52px;
      display: grid;
      grid-template-columns: minmax(0, 1fr) max-content;
      gap: 12px;
      align-items: center;
      padding: 0 12px;
      color: var(--ink);
      font-weight: 900;
      cursor: pointer;
    }
    .evidence-block summary::marker { color: var(--muted); }
    .evidence-body { display: grid; gap: 7px; padding: 12px; border-top: 1px solid var(--line); }
    .evidence-row {
      display: grid;
      grid-template-columns: 76px minmax(0, 1fr) 72px;
      gap: 8px;
      align-items: center;
      padding: 8px 10px;
      border-radius: 7px;
      background: color-mix(in srgb, var(--bg-2) 86%, transparent);
      color: var(--text);
      font-size: 12px;
    }
    .leader-tabs { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 12px; }
    .leader-tabs button {
      position: relative; min-height: 120px; padding: 16px; overflow: hidden;
      border: 1px solid var(--line); border-radius: 8px; color: var(--text);
      background: linear-gradient(145deg, var(--bg-1), rgba(255,255,255,.025)); text-align: left;
      transition: transform .18s ease, border-color .18s ease, box-shadow .18s ease, background .18s ease;
    }
    .leader-tabs button::before {
      content: ""; position: absolute; inset: 0; pointer-events: none; opacity: 0;
      background: radial-gradient(circle at 18% 0%, rgba(0,212,136,.16), transparent 34%), radial-gradient(circle at 92% 18%, rgba(167,139,250,.14), transparent 30%);
      transition: opacity .18s ease;
    }
    .leader-tabs button:hover { transform: translateY(-1px); border-color: var(--line-strong); }
    .leader-tabs button.is-active {
      color: var(--ink); border-color: rgba(0,212,136,.38);
      background: linear-gradient(145deg, rgba(0,212,136,.1), rgba(167,139,250,.06)), var(--bg-1);
      box-shadow: 0 18px 46px rgba(0,212,136,.1);
    }
    .leader-tabs button.is-active::before { opacity: 1; }
    .leader-tabs b, .leader-tabs span, .leader-tabs small { position: relative; z-index: 1; display: block; }
    .leader-tabs .tab-kicker { color: var(--muted); font: 900 10px/1 "SFMono-Regular", Consolas, monospace; letter-spacing: .12em; }
    .leader-tabs b { margin-top: 9px; color: var(--ink); font-size: 17px; }
    .leader-tabs span:not(.tab-kicker) { margin-top: 8px; min-height: 34px; color: var(--text); font-size: 12.5px; line-height: 1.45; }
    .leader-tabs small { margin-top: 12px; color: var(--muted); font-size: 11px; }
    .leader-note {
      display: flex; justify-content: space-between; gap: 12px; align-items: center;
      margin-bottom: 12px; padding: 12px 14px; border: 1px solid var(--line); border-radius: 8px;
      background: linear-gradient(135deg, var(--bg-1), transparent); color: var(--text); font-size: 13px; line-height: 1.6;
    }
    .leader-note b { color: var(--ink); }
    .leader-data-note {
      display: grid;
      grid-template-columns: 1.08fr 1fr 1fr;
      gap: 10px;
      margin-bottom: 12px;
    }
    .note-card {
      min-width: 0;
      padding: 12px 13px;
      border: 1px solid var(--line);
      border-radius: 8px;
      background: linear-gradient(145deg, rgba(255,255,255,.04), rgba(255,255,255,.015));
    }
    .note-card b {
      display: block;
      color: var(--ink);
      font-size: 12.5px;
      font-weight: 900;
      margin-bottom: 4px;
    }
    .note-card span {
      display: block;
      color: var(--muted);
      font-size: 11.5px;
      line-height: 1.45;
    }
    .leader-kpis { margin-bottom: 12px; }
    .toolbar { display: flex; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-bottom: 12px; }
    .toolbar-left { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .toolbar select, .toolbar input { min-height: 36px; border: 1px solid var(--line-strong); border-radius: 8px; color: var(--ink); background: var(--bg-2); padding: 0 10px; }
    .table-wrap { overflow: auto; }
    table { width: 100%; min-width: 1120px; border-collapse: collapse; }
    .leader-table { min-width: 1180px; }
    th, td { padding: 12px; border-bottom: 1px solid var(--line); text-align: left; font-size: 13px; vertical-align: middle; }
    th { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .06em; }
    td .host { color: var(--ink); font-weight: 900; }
    td .sub { margin: 4px 0 0; }
    .rank-cell { display: inline-grid; gap: 4px; min-width: 54px; }
    .rank-badge {
      display: inline-grid;
      place-items: center;
      min-width: 36px;
      min-height: 28px;
      padding: 0 8px;
      border: 1px solid rgba(0,212,136,.26);
      border-radius: 7px;
      color: var(--primary);
      background: rgba(0,212,136,.08);
      font: 900 12px/1 "SFMono-Regular", Consolas, monospace;
    }
    .rank-badge.obs { color: var(--warn); border-color: rgba(251,191,36,.28); background: rgba(251,191,36,.1); }
    .rank-cell small { color: var(--muted); font-size: 10px; white-space: nowrap; }
    .score-strong { color: var(--ink); font-weight: 900; }
    .address-cell { display: grid; gap: 5px; min-width: 320px; }
    .url-line { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .url-line .mono { min-width: 0; overflow: hidden; color: var(--ink); font-weight: 900; text-overflow: ellipsis; white-space: nowrap; }
    .quality-cell { display: inline-flex; align-items: center; gap: 10px; min-width: 172px; }
    .quality-cell span:last-child { display: grid; gap: 4px; min-width: 0; }
    .quality-cell b { color: var(--ink); font-size: 18px; line-height: 1; }
    .quality-cell small { color: var(--muted); font-size: 10.5px; white-space: nowrap; }
    .grade-badge {
      display: inline-grid;
      place-items: center;
      width: 32px;
      height: 32px;
      border: 1px solid rgba(0,212,136,.28);
      border-radius: 999px;
      color: var(--primary);
      background: rgba(0,212,136,.08);
      font: 900 13px/1 "SFMono-Regular", Consolas, monospace;
    }
    .grade-badge.warn { color: var(--warn); border-color: rgba(251,191,36,.28); background: rgba(251,191,36,.1); }
    .grade-badge.bad { color: var(--bad); border-color: rgba(251,113,133,.28); background: rgba(251,113,133,.1); }
    .speed-cell { display: grid; gap: 5px; min-width: 138px; }
    .speed-cell b { display: flex; align-items: baseline; gap: 7px; color: var(--ink); font: 900 14px/1 "SFMono-Regular", Consolas, monospace; }
    .speed-cell b em { font: 900 11px/1 Inter, sans-serif; font-style: normal; color: var(--muted); }
    .speed-cell.ok b em { color: var(--primary); }
    .speed-cell.warn b em { color: var(--warn); }
    .speed-cell.bad b, .speed-cell.bad b em { color: var(--bad); }
    .speed-cell small { color: var(--muted); font-size: 10.5px; white-space: nowrap; }
    .speed-cell.muted b { color: var(--muted); }
    .probe-mini {
      justify-self: start;
      min-height: 24px;
      padding: 0 9px;
      border-radius: 7px;
      color: var(--ink);
      background: rgba(94,234,212,.1);
      border: 1px solid rgba(94,234,212,.28);
      font-size: 11px;
      font-weight: 900;
    }
    .coverage-cell { display: grid; gap: 4px; min-width: 190px; }
    .coverage-cell b { color: var(--ink); font-size: 13px; }
    .coverage-cell span { max-width: 280px; overflow: hidden; color: var(--muted); font-size: 11px; text-overflow: ellipsis; white-space: nowrap; }
    .test-count-cell { display: grid; gap: 3px; min-width: 96px; }
    .test-count-cell b { color: var(--ink); font: 900 14px/1 "SFMono-Regular", Consolas, monospace; }
    .test-count-cell span { color: var(--muted); font: 700 10px/1.35 "SFMono-Regular", Consolas, monospace; }
    .test-count-cell small { color: var(--muted); font-size: 10px; }
    .time-cell { color: var(--muted); font-size: 11px; }
    tr[data-run-id] { cursor: pointer; transition: background .18s ease; }
    tr[data-run-id]:hover { background: rgba(0,212,136,.055); }
    .detail-grid { grid-template-columns: minmax(0, 1fr) 360px; align-items: start; }
    .detail-family-tabs { margin-bottom: 16px; }
    .detail-grid .probe-card { grid-column: 2; }
    .probe-bars { display: grid; gap: 9px; }
    .probe-bar { display: grid; grid-template-columns: 48px minmax(0, 1fr) 64px; gap: 10px; align-items: center; }
    .probe-bar span { color: var(--text); font: 800 11.5px "SFMono-Regular", Consolas, monospace; }
    .probe-bar b { color: var(--ink); text-align: right; font: 800 12px "SFMono-Regular", Consolas, monospace; }
    .official-grid { grid-template-columns: 360px minmax(0, 1fr); }
    .provider-list { display: grid; gap: 8px; }
    .provider-list button {
      display: grid;
      gap: 10px;
      padding: 13px;
      border-radius: 8px;
      color: var(--text);
      background: linear-gradient(145deg, var(--bg-1), rgba(255,255,255,.025));
      border: 1px solid var(--line);
      text-align: left;
      transition: transform .16s ease, border-color .16s ease, background .16s ease;
    }
    .provider-list button:hover { transform: translateY(-1px); border-color: var(--line-strong); }
    .provider-list button.is-active { border-color: rgba(0,212,136,.42); background: linear-gradient(145deg, rgba(0,212,136,.12), rgba(94,234,212,.045)), var(--bg-1); color: var(--ink); }
    .provider-list button:disabled { opacity: 1; cursor: default; }
    .provider-loading, .overview-loading, .skeleton-mini, .skeleton-dimension {
      position: relative;
      overflow: hidden;
    }
    .provider-loading::before, .overview-loading::before, .skeleton-mini::before, .skeleton-dimension::before {
      content: "";
      position: absolute;
      inset: 0;
      transform: translateX(-100%);
      background: linear-gradient(90deg, transparent, rgba(94,234,212,.12), transparent);
      animation: skeletonSweep 1.35s ease-in-out infinite;
      pointer-events: none;
    }
    .provider-top, .provider-meta { display: flex; justify-content: space-between; gap: 10px; align-items: center; min-width: 0; }
    .provider-top b { color: var(--ink); font-size: 16px; }
    .provider-meta span { color: var(--muted); font-size: 11.5px; }
    .provider-meta strong { color: var(--ink); font-size: 12px; }
    .skeleton-line {
      display: block;
      width: 78%;
      height: 10px;
      border-radius: 999px;
      background: rgba(148,163,184,.18);
    }
    .skeleton-line.short { width: 54%; }
    .official-overview { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
    .official-overview button {
      min-height: 84px;
      display: grid;
      align-content: center;
      gap: 6px;
      padding: 12px;
      border: 1px solid var(--line);
      border-radius: 8px;
      color: var(--text);
      background: var(--bg-1);
      text-align: left;
    }
    .official-overview button.is-active { border-color: rgba(94,234,212,.42); background: rgba(94,234,212,.09); }
    .official-overview span { color: var(--muted); font-size: 11px; font-weight: 900; }
    .official-overview b { color: var(--ink); font-size: 16px; }
    .official-overview b.ok { color: var(--primary); }
    .official-overview b.warn { color: var(--warn); }
    .official-overview b.bad { color: var(--bad); }
    .official-overview small { color: var(--muted); font-size: 10.5px; }
    .overview-loading b { color: var(--info); }
    .skeleton-mini b {
      width: min(120px, 70%);
      height: 16px;
      border-radius: 999px;
      background: rgba(148,163,184,.18);
    }
    .skeleton-dimension h3 {
      width: min(280px, 70%);
      height: 14px;
      border-radius: 999px;
      background: rgba(148,163,184,.18);
    }
    .skeleton-dimension .sub {
      width: min(180px, 54%);
      height: 10px;
      border-radius: 999px;
      background: rgba(148,163,184,.14);
    }
    pre { margin: 0; max-height: 420px; overflow: auto; padding: 14px; border: 1px solid var(--line); border-radius: 8px; background: #05070a; color: #dfffea; font-size: 12px; line-height: 1.6; white-space: pre-wrap; }
    @media (max-width: 1100px) {
      .topbar-inner { grid-template-columns: 1fr; padding: 10px 0; }
      .tabs, .theme { justify-content: flex-start; overflow: auto; }
      .home-grid, .official-grid, .detail-grid { grid-template-columns: 1fr; }
      .detail-grid .probe-card { grid-column: auto; }
      .leader-tabs { grid-template-columns: 1fr; }
      .leader-data-note { grid-template-columns: 1fr; }
      .summary-grid, .kpi-grid, .score-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .stagebar { grid-template-columns: 1fr; }
      .run-dashboard, .report-hero { grid-template-columns: 1fr; }
      .run-dial { width: 120px; }
      .run-phase-rail { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .run-console-grid { grid-template-columns: 1fr; }
      .report-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .model-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
    @media (max-width: 680px) {
      .topbar-inner, .shell { width: min(100% - 24px, 1480px); }
      .summary-grid, .kpi-grid, .score-grid { grid-template-columns: 1fr; }
      .report-kpis { grid-template-columns: 1fr; }
      .evidence-row { grid-template-columns: 1fr; }
      .event-row { grid-template-columns: 1fr; }
      .model-list { grid-template-columns: 1fr; }
      .model-row { width: 100%; }
      .rank-policy-head { display: grid; }
      h1 { font-size: 36px; }
    }
    @keyframes signalPulse {
      0%, 100% { opacity: .7; transform: scale(.92); }
      45% { opacity: 1; transform: scale(1); }
    }
    @keyframes softPulse {
      0%, 100% { box-shadow: 0 0 0 rgba(94,234,212,0); }
      50% { box-shadow: 0 0 0 4px rgba(94,234,212,.12); }
    }
    @keyframes loadingCardBreathe {
      0%, 100% { opacity: .72; border-color: var(--line); }
      50% { opacity: 1; border-color: rgba(94,234,212,.3); }
    }
    @keyframes runSweep {
      0% { transform: translateX(-110%); opacity: 0; }
      18%, 72% { opacity: 1; }
      100% { transform: translateX(110%); opacity: 0; }
    }
    @keyframes progressFlow {
      from { transform: translateX(-100%); }
      to { transform: translateX(100%); }
    }
    @keyframes eventIn {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes toastIn {
      from { opacity: 0; transform: translateY(-6px); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes skeletonSweep {
      0% { transform: translateX(-100%); opacity: .2; }
      45% { opacity: 1; }
      100% { transform: translateX(100%); opacity: .2; }
    }`;
}
