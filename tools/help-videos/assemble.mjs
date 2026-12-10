// Turns a recording (frames + timeline.json from record.mjs) and narration clips (tts.mjs) into
// <role>-<lang>.mp4 + .vtt captions + .json chapter manifest (the format HelpVideoButton.jsx reads).
// Usage: node assemble.mjs <workDir> <role> <lang>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = JSON.parse(fs.readFileSync(path.join(here, 'script.json'), 'utf8'));

export const NARRATION_DELAY = 0.7; // seconds between a chapter's visual start and its voiceover

const vttTime = (s) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
};

// Split narration into caption cues; time each sentence by its share of characters.
export function captionCues(text, start, duration) {
  const parts = text.match(/[^.!?—]+[.!?—]?/g)?.map((p) => p.trim()).filter(Boolean) || [text];
  const total = parts.reduce((a, p) => a + p.length, 0) || 1;
  let t = start;
  return parts.map((p) => {
    const d = duration * (p.length / total);
    const cue = { start: t, end: t + d, text: p.replace(/—$/, '').trim() };
    t += d;
    return cue;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [workDir, role, lang] = process.argv.slice(2);
  const key = `${role}-${lang}`;
  const recDir = path.join(workDir, 'rec', key);
  const timeline = JSON.parse(fs.readFileSync(path.join(recDir, 'timeline.json'), 'utf8'));
  const durations = JSON.parse(fs.readFileSync(path.join(workDir, 'durations.json'), 'utf8'))[key].chapters;
  const chapters = script[role].chapters;
  const outDir = path.join(workDir, 'final');
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Video: variable-rate screencast frames → constant 30 fps
  const frames = timeline.frames;
  const end = timeline.end;
  const concat = frames.map((f, i) => {
    const next = i + 1 < frames.length ? frames[i + 1].t : end;
    return `file '${path.join(recDir, f.file)}'\nduration ${Math.max(0.001, next - f.t).toFixed(4)}`;
  }).join('\n') + `\nfile '${path.join(recDir, frames.at(-1).file)}'\n`;
  fs.writeFileSync(path.join(recDir, 'frames.txt'), concat);

  // 2. Audio: narration clips placed at each chapter start + soft generated pad underneath
  const inputs = [];
  const filters = [];
  chapters.forEach((ch, i) => {
    const at = timeline.chapters[ch.id];
    if (at === undefined) throw new Error(`chapter ${ch.id} missing from timeline`);
    inputs.push('-i', path.join(workDir, key, `${ch.id}.wav`));
    const ms = Math.round((at + NARRATION_DELAY) * 1000);
    filters.push(`[${i + 1}:a]adelay=${ms}|${ms},volume=1.0[n${i}]`);
  });
  const padIdx = chapters.length + 1;
  // Ambient pad: two soft sine chords with slow tremolo, very low level, fades in/out
  inputs.push('-f', 'lavfi', '-t', String(end), '-i',
    `aevalsrc='0.5*sin(2*PI*220*t)*(0.6+0.4*sin(2*PI*0.08*t))+0.35*sin(2*PI*277.18*t)*(0.6+0.4*sin(2*PI*0.06*t+1))+0.3*sin(2*PI*329.63*t)*(0.6+0.4*sin(2*PI*0.05*t+2))':s=48000`);
  filters.push(`[${padIdx}:a]lowpass=f=900,volume=0.022,afade=t=in:d=2,afade=t=out:st=${Math.max(0, end - 3)}:d=3[pad]`);
  filters.push(`${chapters.map((_, i) => `[n${i}]`).join('')}[pad]amix=inputs=${chapters.length + 1}:normalize=0:duration=longest,atrim=0:${end}[aout]`);

  const mp4 = path.join(outDir, `${key}.mp4`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error',
    '-f', 'concat', '-safe', '0', '-i', path.join(recDir, 'frames.txt'),
    ...inputs,
    '-filter_complex', filters.join(';'),
    '-map', '0:v', '-map', '[aout]',
    '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '22', '-tune', 'stillimage',
    '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-t', String(end), mp4], { stdio: 'inherit' });

  // Poster = frame two seconds into the dashboard chapter
  const posterAt = (timeline.chapters[chapters[1]?.id] ?? 2) + 2;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(posterAt), '-i', mp4, '-frames:v', '1', '-q:v', '3', path.join(outDir, `${key}.jpg`)]);

  // 3. Captions
  const cues = chapters.flatMap((ch) => captionCues(ch.say[lang], timeline.chapters[ch.id] + NARRATION_DELAY, durations[ch.id]));
  fs.writeFileSync(path.join(outDir, `${key}.vtt`),
    'WEBVTT\n\n' + cues.map((c, i) => `${i + 1}\n${vttTime(c.start)} --> ${vttTime(c.end)}\n${c.text}\n`).join('\n'));

  // 4. Chapter manifest
  const base = '/help-videos';
  const manifest = {
    title: script[role].title[lang],
    video: `${base}/${key}.mp4?v=${timeline.version}`,
    poster: `${base}/${key}.jpg?v=${timeline.version}`,
    captions: `${base}/${key}.vtt?v=${timeline.version}`,
    duration: Math.round(end),
    chapters: chapters.map((ch) => ({ start: Math.max(0, Math.floor(timeline.chapters[ch.id])), title: ch.title[lang], tabs: ch.tabs }))
  };
  fs.writeFileSync(path.join(outDir, `${key}.json`), JSON.stringify(manifest, null, 2));
  console.log(`${key}: ${end.toFixed(1)}s →`, mp4);
}
