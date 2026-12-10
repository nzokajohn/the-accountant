// Generates one narration clip per chapter with macOS `say`, picking the best installed voice.
// Usage: node tts.mjs <outDir>   → <outDir>/<role>-<lang>/<chapterId>.wav + durations.json
// Override voices with VOICE_EN / VOICE_PL (exact name from `say -v '?'`).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = JSON.parse(fs.readFileSync(path.join(here, 'script.json'), 'utf8'));
const outDir = path.resolve(process.argv[2] || path.join(here, 'out'));

const PREFERRED = {
  en: ['Ava (Premium)', 'Zoe (Premium)', 'Evan (Premium)', 'Ava (Enhanced)', 'Zoe (Enhanced)', 'Samantha (Enhanced)', 'Samantha'],
  pl: ['Zosia (Premium)', 'Ewa (Premium)', 'Krzysztof (Premium)', 'Zosia (Enhanced)', 'Ewa (Enhanced)', 'Zosia']
};

// Spoken forms only (captions keep the written text).
const SPOKEN = {
  pl: [[/JPK_V7M/g, 'jot pe ka, wu siedem em'], [/ZUS DRA/g, 'ZUS, de er a'], [/KSeF/g, 'Ksef'], [/\bUPO\b/g, 'u pe o'],
    [/UPL-1/g, 'u pe el jeden'], [/CEIDG/g, 'ce i de gie'], [/\bNBP\b/g, 'en be pe'], [/\bPIT\b/g, 'pit'], [/\bVAT\b/g, 'wat'],
    [/\bQR\b/g, 'ku er'], [/\bJDG\b/g, 'jot de gie'], [/\bZIP\b/g, 'zip'], [/smtp\.gmail\.com/g, 'es em te pe kropka dżimejl kropka kom'], [/\bSMTP\b/g, 'es em te pe'], [/Gmail/g, 'Dżimejl'], [/\b587\b/g, 'pięć osiem siedem'], [/\b465\b/g, 'cztery sześć pięć'], [/\bWP\b/g, 'wu pe']],
  // Polish names are routed to the Polish voice (see POLISH_TERMS), so only English-side fixes here
  en: [[/JPK_V7M/g, 'J P K, V 7 M'], [/UPL-1/g, 'U P L one'], [/CEIDG/g, 'C E I D G'],
    [/smtp\.gmail\.com/g, 'S M T P dot gmail dot com'], [/smtp\.office365\.com/g, 'S M T P dot office 3 6 5 dot com'], [/\bSMTP\b/g, 'S M T P'],
    [/\bUPO\b/g, 'U P O'], [/\bNBP\b/g, 'N B P'], [/\bPIT\b/g, 'pit'], [/\b587\b/g, '5 8 7'], [/\b465\b/g, '4 6 5']]
};

export function spokenText(text, lang) {
  return (SPOKEN[lang] || []).reduce((t, [re, rep]) => t.replace(re, rep), text);
}

export function pickVoice(lang, installed) {
  const env = process.env[`VOICE_${lang.toUpperCase()}`];
  if (env) return env;
  return PREFERRED[lang].find((v) => installed.some((line) => line.startsWith(v + ' ') || line.startsWith(v + '\t'))) || PREFERRED[lang].at(-1);
}

function durationSec(file) {
  return Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
}

// Polish names inside English narration are spoken by the Polish voice so they sound Polish.
export const POLISH_TERMS = /(Profil Zaufany|ZUS DRA|ZUS|KSeF|złoty)/;
// Terms the Polish voice garbles at the very start of an utterance: spoken after a lead-in word that is then cut off.
const LEAD_IN = new Set(['Profil Zaufany']);

// Splits text into [{ text, lang }] runs: Polish terms → 'pl', the rest → the narration language.
export function voiceRuns(text, lang) {
  if (lang === 'pl') return [{ text, lang }];
  return text.split(new RegExp(POLISH_TERMS.source, 'g')).map((t, i) => ({ text: t, lang: i % 2 ? 'pl' : lang })).filter((r) => /[\p{L}\d]/u.test(r.text)); // punctuation-only runs become the join gap
}

function sayToWav(voice, rate, text, wav) {
  const aiff = wav.replace(/\.wav$/, '.aiff');
  execFileSync('say', ['-v', voice, '-r', String(rate), '-o', aiff, text]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', aiff, '-ar', '48000', '-ac', '1', wav]);
  fs.unlinkSync(aiff);
}

// Cuts the lead-in word at the quietest 10 ms window (the plosive closure) between 0.12 s and 0.55 s.
function cutLeadIn(wav) {
  const pcm = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', wav, '-f', 's16le', '-ac', '1', '-ar', '48000', '-'], { maxBuffer: 1 << 26 });
  const a = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length >> 1);
  const win = 480;
  let best = 12, bestRms = Infinity;
  for (let w = 12; w < Math.min(55, a.length / win - 1); w++) {
    let sum = 0;
    for (let i = w * win; i < (w + 1) * win; i++) sum += a[i] * a[i];
    if (sum < bestRms) { bestRms = sum; best = w; }
  }
  const tmp = wav.replace(/\.wav$/, '.cut.wav');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wav, '-ss', String(best / 100), tmp]);
  fs.renameSync(tmp, wav);
}

export function synthesize(text, lang, voices, wav) {
  const rate = (l) => (l === 'pl' ? 178 : 182);
  const runs = voiceRuns(text, lang);
  if (runs.length === 1) return sayToWav(voices[lang], rate(lang), spokenText(text, lang), wav);
  const parts = runs.map((r, i) => {
    const part = wav.replace(/\.wav$/, `.part${i}.wav`);
    const text = spokenText(r.text.trim(), r.lang);
    if (r.lang === 'pl' && LEAD_IN.has(r.text.trim())) {
      sayToWav(voices.pl, rate('pl'), `Na ${text}`, part);
      cutLeadIn(part);
    } else sayToWav(voices[r.lang], rate(r.lang), text, part);
    return part;
  });
  // Trim each run's edge silence and join with a short natural gap
  const inputs = parts.flatMap((p) => ['-i', p]);
  const edge = 'silenceremove=start_periods=1:start_threshold=-62dB:start_silence=0.05';
  const trim = `${edge},areverse,${edge},areverse`;
  const filters = parts.map((_, i) => `[${i}:a]${trim},apad=pad_dur=0.07[a${i}]`).join(';');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...inputs, '-filter_complex',
    `${filters};${parts.map((_, i) => `[a${i}]`).join('')}concat=n=${parts.length}:v=0:a=1[out]`, '-map', '[out]', '-ar', '48000', '-ac', '1', wav]);
  parts.forEach((p) => fs.unlinkSync(p));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const installed = execFileSync('say', ['-v', '?']).toString().split('\n');
  const voices = { pl: pickVoice('pl', installed), en: pickVoice('en', installed) };
  const durations = {};
  for (const [role, { chapters }] of Object.entries(script)) {
    for (const lang of ['pl', 'en']) {
      const dir = path.join(outDir, `${role}-${lang}`);
      fs.mkdirSync(dir, { recursive: true });
      durations[`${role}-${lang}`] = { voice: voices[lang], chapters: {} };
      for (const ch of chapters) {
        const wav = path.join(dir, `${ch.id}.wav`);
        synthesize(ch.say[lang], lang, voices, wav);
        durations[`${role}-${lang}`].chapters[ch.id] = durationSec(wav);
      }
      console.log(role, lang, voices[lang], Object.values(durations[`${role}-${lang}`].chapters).reduce((a, b) => a + b, 0).toFixed(1) + 's');
    }
  }
  fs.writeFileSync(path.join(outDir, 'durations.json'), JSON.stringify(durations, null, 2));
}
