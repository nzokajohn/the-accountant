export const formatChapterTime = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export const findChapterForTab = (chapters, tab) =>
  (Array.isArray(chapters) ? chapters : []).find((ch) => Array.isArray(ch.tabs) && ch.tabs.includes(tab)) || null;
