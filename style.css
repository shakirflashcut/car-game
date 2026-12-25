/* ---------- 1. PAGE ---------- */

:root {
    --ink: #1b1614;
    --paper: #fff6ea;
    --hot: #ff7a1f;
}

* { box-sizing: border-box; margin: 0; }

html, body {
    height: 100%;
    overflow: hidden;
    background: var(--ink);
    color: var(--paper);
    font-family: Saira, "Segoe UI", Arial, sans-serif;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
}

canvas { position: fixed; inset: 0; width: 100%; height: 100%; display: block; }

button { font: inherit; color: inherit; border: 0; cursor: pointer; }
button:focus-visible, a:focus-visible { outline: 3px solid var(--paper); outline-offset: 3px; }
svg { width: 100%; height: 100%; display: block; fill: currentColor; }
[hidden] { display: none !important; }


/* ---------- 2. START, PAUSE AND GAME OVER ---------- */

section {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: flex-end;
    padding: max(28px, env(safe-area-inset-top)) max(6vw, 24px) max(28px, env(safe-area-inset-bottom));
    background: linear-gradient(75deg, rgb(27 22 20 / .82), rgb(27 22 20 / .28) 48%, transparent 70%);
}

body:not(.menu) #menu { display: none; }

h1, h2 {
    font-stretch: 78%;
    font-weight: 800;
    line-height: .88;
    letter-spacing: -.01em;
}
h1 { font-size: clamp(58px, 11vw, 150px); max-width: 6ch; }
h2 { font-size: clamp(52px, 8vw, 110px); }

.keys { margin: 22px 0 24px; font-size: 18px; line-height: 1.5; }
.phone { display: none; }

#colours { display: flex; gap: 12px; margin-bottom: 24px; }
#colours button {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 3px solid rgb(255 246 234 / .35);
    background: var(--c);
}
#colours button[aria-pressed="true"] { border-color: var(--paper); box-shadow: 0 0 0 3px var(--ink), 0 0 0 5px var(--paper); }

.main {
    min-width: 230px;
    padding: 16px 34px;
    border-radius: 6px;
    background: var(--hot);
    color: var(--ink);
    font-size: 22px;
    font-weight: 700;
}
.main:hover { background: #ff9447; }
.main:disabled { background: #6d5a4c; color: var(--paper); cursor: default; }
.plain { margin-top: 12px; padding: 12px 0; background: none; font-size: 17px; text-decoration: underline; text-underline-offset: 4px; }

.credit { margin-top: 26px; max-width: 60ch; font-size: 13px; line-height: 1.45; opacity: .8; }
.credit a { color: inherit; }

dl { display: flex; flex-wrap: wrap; gap: 12px 44px; margin: 26px 0 30px; }
dt { font-size: 16px; opacity: .85; }
dd { margin: 0; font-size: 36px; font-weight: 700; font-stretch: 85%; font-variant-numeric: tabular-nums; }


/* ---------- 3. WHILE DRIVING ---------- */

#hud, #touch { display: none; }
body.play #hud { display: block; }
#hud { position: fixed; inset: 0; pointer-events: none; text-shadow: 0 1px 10px rgb(27 22 20 / .65); }

.score, .speed { position: absolute; font-variant-numeric: tabular-nums; }
.score { top: max(20px, env(safe-area-inset-top)); left: max(26px, env(safe-area-inset-left)); }
.speed { top: max(20px, env(safe-area-inset-top)); right: calc(max(24px, env(safe-area-inset-right)) + 64px); padding: 8px 16px 12px; border-radius: 8px; background: rgb(27 22 20 / .45); text-align: right; }

.score { padding: 10px 16px 8px; border-radius: 8px; background: rgb(27 22 20 / .45); }
.score strong { display: block; font-size: 46px; line-height: 1; font-stretch: 80%; }
.speed strong { display: block; font-size: 46px; line-height: 1; font-stretch: 80%; font-weight: 800; }
.score span, .speed span { font-size: 17px; }
.speed b { display: inline-block; min-width: 1.6em; margin-left: 8px; padding: 0 6px; border-radius: 4px; background: var(--paper); color: var(--ink); text-align: center; text-shadow: none; }

.nitro { width: 130px; height: 8px; margin: 6px 0 0 auto; border-radius: 5px; background: rgb(27 22 20 / .55); overflow: hidden; }
.nitro i { display: block; height: 100%; width: 100%; background: var(--hot); transform-origin: right; }

#pauseButton {
    position: absolute;
    top: max(20px, env(safe-area-inset-top));
    right: max(24px, env(safe-area-inset-right));
    width: 48px;
    height: 48px;
    padding: 11px;
    border-radius: 8px;
    background: rgb(27 22 20 / .5);
    pointer-events: auto;
}

#toast { position: absolute; top: 17%; left: 0; right: 0; text-align: center; font-size: 32px; font-weight: 700; font-stretch: 85%; opacity: 0; }
#toast.show { animation: toast .9s ease-out; }
@keyframes toast {
    0% { opacity: 0; transform: translateY(12px); }
    15%, 65% { opacity: 1; transform: none; }
    100% { opacity: 0; }
}


/* ---------- 4. PHONES ---------- */

body.touch .keys { display: none; }
body.touch .keys.phone { display: block; }
body.touch.play #touch { display: block; }
#touch button {
    position: fixed;
    bottom: max(24px, env(safe-area-inset-bottom));
    width: 84px;
    height: 84px;
    padding: 24px;
    border-radius: 50%;
    background: rgb(27 22 20 / .42);
    border: 2px solid rgb(255 246 234 / .4);
}
#touch button.down { background: rgb(255 246 234 / .4); }
#touch .word { padding: 0; font-size: 18px; font-weight: 700; }
#touch .hot { background: var(--hot); color: var(--ink); border-color: transparent; }
#touch [data-key="left"]  { left: max(18px, env(safe-area-inset-left)); }
#touch [data-key="right"] { left: calc(max(18px, env(safe-area-inset-left)) + 98px); }
#touch [data-key="nitro"] { right: max(18px, env(safe-area-inset-right)); }
#touch [data-key="brake"] { right: calc(max(18px, env(safe-area-inset-right)) + 98px); }

body.touch .speed strong { font-size: 38px; }
body.touch .speed span { font-size: 14px; }
body.touch .nitro { width: 90px; }
body.touch .score strong { font-size: 38px; }

@media (max-width: 480px) {
    #touch button { width: 74px; height: 74px; padding: 21px; }
    #touch .word { padding: 0; font-size: 16px; }
    #touch [data-key="right"] { left: 102px; }
    #touch [data-key="brake"] { right: 102px; }
    #toast { font-size: 25px; }
}

@media (max-height: 520px) {
    section { justify-content: center; }
    h1 { font-size: 54px; max-width: none; }
    h2 { font-size: 48px; }
    .keys { margin: 10px 0 12px; font-size: 15px; }
    #colours { margin-bottom: 12px; }
    .main { padding: 10px 28px; }
    .credit { margin-top: 10px; font-size: 11px; }
    dl { margin: 12px 0 14px; }
    dd { font-size: 27px; }
}

@media (prefers-reduced-motion: reduce) {
    #toast.show { animation-timing-function: steps(1); }
}

/* the start screen on a phone held upright: dark behind the words */
@media (max-aspect-ratio: 1/1) {
    section { background: linear-gradient(to top, rgb(27 22 20 / .94) 45%, rgb(27 22 20 / .55) 62%, transparent 78%); }
}
