// apps/web/src/lib/console-boot.ts
// Ground Control Console Boot Sequence — The Engineering Channel

const BOWIE_QUOTES = [
  'Commencing countdown, engines on...',
  'The stars look very different today.',
  "Planet Earth is blue, and there's nothing I can do.",
  'Check ignition and may God\'s love be with you.',
  'Can you hear me, Major Tom?',
];

const REPO_URL = 'https://gitlab.appsflyer.com/Domain/ground-control';

const S = {
  header: 'color:#2DD4BF;font-weight:bold;font-size:13px;font-family:monospace',
  line: 'color:#9CA3AF;font-family:monospace;font-size:11px',
  check: 'color:#2DD4BF;font-family:monospace;font-size:11px',
  detected: 'color:#2DD4BF;font-weight:bold;font-family:monospace;font-size:11px',
  bowie: 'color:#F59E0B;font-style:italic;font-family:monospace;font-size:11px',
  text: 'color:#9CA3AF;font-family:monospace;font-size:11px',
  link: 'color:#60A5FA;text-decoration:underline;font-family:monospace;font-size:11px',
};

function pickQuote(): string {
  return BOWIE_QUOTES[Math.floor(Math.random() * BOWIE_QUOTES.length)];
}

let hasFired = false;

export function printBootSequence(): void {
  if (hasFired) return;
  hasFired = true;

  const quote = pickQuote();

  // Each %c applies the corresponding style from the trailing arguments.
  // Newlines within a single console.log keep the output as one collapsible block.
  console.log(
    `%c
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  GROUND CONTROL                     SYSTEM CODEX v4.0
  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
%c
  ✓ Telemetry Stream .............. %cESTABLISHED%c
  ✓ Coaching Protocol ............. %cACTIVE%c
  ✓ Standards Transparency ........ %cONLINE%c
  ✓ User Agent .................... %cENGINEER DETECTED%c

  %c"${quote}"%c

  ─────────────────────────────────────────────────────
  The cockpit is open source.
  %c→ ${REPO_URL}%c
`,
    S.header,   // header block
    S.line,     // check lines prefix
    S.check,    // ESTABLISHED
    S.line,     // next check line
    S.check,    // ACTIVE
    S.line,     // next check line
    S.check,    // ONLINE
    S.line,     // next check line
    S.detected, // ENGINEER DETECTED
    S.line,     // blank after detection
    S.bowie,    // Bowie quote
    S.text,     // separator + cockpit text
    S.link,     // repo URL
    S.text,     // trailing reset
  );
}
