// Affiches animées déjà faites, retrouvées dans ses montages enregistrés pour être reprises dans un autre.
import { cleanPoster, type PosterData } from './poster';
import { CARD_MAX, CARD_MIN, SFX, type SfxId } from './studio';

export interface OldPoster { key: string; p: PosterData; d: number; sfx?: SfxId; /** titre du montage d'origine */ from: string }
/** Les plus récentes d'abord, sans doublon ; here : montage ouvert (ses affiches sont déjà dans la frise) */
export function oldPosters(docs: any[], here?: string | null): OldPoster[] {
  const at = (x: any) => x?.updatedAt?.toMillis?.() ?? x?.createdAt?.toMillis?.() ?? (Number(x?.updatedAt ?? x?.createdAt) || 0), out = new Map<string, OldPoster>();
  for (const b of docs.filter((x) => x?.kind === 'studio' && x.id !== here).sort((x, y) => at(y) - at(x))) for (const i of Array.isArray(b.studio?.items) ? b.studio.items : []) {
    const p = i?.k === 'poster' ? cleanPoster(i.p) : null, key = p && JSON.stringify(Object.entries(p).sort(([x], [y]) => x.localeCompare(y)));
    if (p && key && !out.has(key)) out.set(key, { key, p, d: Math.min(CARD_MAX, Math.max(CARD_MIN, Number(i.d) || 5)), ...(SFX.some((y) => y.id === i.sfx) ? { sfx: i.sfx as SfxId } : {}), from: String(b.studio.title || b.title || '') });
  }
  return [...out.values()];
}
