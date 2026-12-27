// Mise en page d'un écran de texte ou d'une carte de fin « classique » : le même calcul pour l'aperçu de l'appli et pour la vidéo.
// Chaque ligne est posée et penchée séparément : un texte penché d'un seul bloc décale ses lignes (la première à droite, la dernière à gauche).
import { justify, SIZE_K, type TextLay } from './textLay';

/** Range le texte dans w (seul enfant à mesurer d'une page W×H en flex ou en grille) ; low : carte de fin, place gardée pour le logo */
export function fitCard(w: HTMLElement, text: string, o: { st: string; W: number; H: number; low?: boolean } & TextLay) {
  const { st, W, H, low, sz, al, va } = o, big = sz === 'x', MW = W * (big ? 0.93 : 0.86), MH = H * ((low ? 0.55 : 0.7) + (big ? 0.08 : 0)), base = Math.min(W, H) * (st === 'clean' ? 0.085 : st === 'type' || st === 'band' ? 0.11 : 0.13), box = w.parentElement!;
  // Ponctuation française : espace insécable avant ? ! : ; (jamais seule en début de ligne)
  let lines = text.replace(/ ([?!:;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0').split('\n').map((l) => l.trim());
  const pad = (W - MW) / 2, b = low ? H * 0.16 : 0;
  Object.assign(box.style, { boxSizing: 'border-box', padding: `${va === 't' ? H * 0.12 : 0}px ${pad}px ${va === 'b' ? b + H * (low ? 0.05 : 0.12) : b}px` });
  Object.assign(w.style, { flex: 'none', maxWidth: 'none', width: 'max-content', overflowWrap: 'normal', textAlign: al === 'r' ? 'right' : al === 'l' || (st === 'type' && !al) ? 'left' : 'center',
    margin: `${va === 't' ? '0' : 'auto'} ${al === 'r' ? '0' : 'auto'} ${va === 'b' ? '0' : 'auto'} ${al === 'l' ? '0' : 'auto'}` });
  let ins: HTMLElement[] = [], fs = base; const put = (x: number) => { fs = x; w.style.fontSize = `${x}px`; };
  const draw = (words = false) => { w.textContent = ''; ins = lines.map((l) => { const row = document.createElement('div'), e = document.createElement('span'); if (st === 'band') e.className = 'l'; e.style.display = words ? 'inline' : 'inline-block'; row.style.whiteSpace = words ? 'normal' : 'pre';
    if (words) l.split(' ').forEach((x, i) => { if (i) e.append(' '); const s = document.createElement('span'); s.textContent = x; s.style.whiteSpace = 'pre'; e.append(s); });
    else if (st === 'type') for (const c of l) { const s = document.createElement('span'); s.className = 'c'; s.textContent = c; e.append(s); } else e.textContent = l || '\u00a0';
    row.append(e); w.append(row); return e; }); };
  const over = () => w.offsetWidth > MW + 1;
  const wrap = (from: number) => { draw(true); w.style.width = 'max-content'; w.style.maxWidth = `${MW}px`; put(from); while ((over() || w.scrollWidth > w.offsetWidth + 1 || w.offsetHeight > MH) && fs > base * 0.15) put(fs * 0.96); };
  // Chaque ligne tapée reste sur une ligne tant que possible (réduction jusqu'à 55 %), sinon retour à la ligne automatique
  const k = big ? SIZE_K.x : 1; draw(); put(base * k); while (over() && fs > base * 0.55) put(fs * 0.96);
  const tight = over(); while (w.offsetHeight > MH && fs > base * 0.15) put(fs * 0.96);
  if (tight || ((big || al === 'j') && lines.some((l) => l.includes(' ')))) { const one = fs; wrap(base * k);
    if (tight || fs > one * 1.12) { const nl: string[] = []; for (const e of ins) { let y = -1e9; for (const s of e.children as unknown as HTMLElement[]) { if (s.offsetTop > y + fs * 0.4) { nl.push(s.textContent!); y = s.offsetTop; } else nl[nl.length - 1] += ` ${s.textContent}`; } } lines = nl; }
    else fs = one; const keep = fs; w.style.maxWidth = 'none'; draw(); put(keep); while (over() && fs > base * 0.1) put(fs * 0.98); }
  // Espace ajouté après la dernière lettre (lettres espacées) : retiré, sinon la ligne n'est pas au centre
  const gap = () => { const g = parseFloat(getComputedStyle(w).letterSpacing) || 0; for (const e of ins) e.style.marginRight = g ? `${-g}px` : ''; };
  const s = sz && sz !== 'x' ? SIZE_K[sz] : 1;
  if (al === 'j') { gap(); const line = ins[0].parentElement!.offsetHeight / fs, side = (w.offsetWidth - ins[0].parentElement!.offsetWidth) / fs, f = justify(ins.map((e) => e.offsetWidth / fs), line, MW / (1 + side * 0.15), MH); const m = Math.max(...f); put(m * s); ins.forEach((e, i) => { e.parentElement!.style.fontSize = `${f[i] / m}em`; }); while (over() && fs > base * 0.1) put(fs * 0.98); }
  else if (s !== 1) put(fs * s);
  gap(); if (st === 'impact') for (const e of ins) e.style.transform = 'skewX(-7deg)';
}
