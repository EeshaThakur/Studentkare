import type { LiveCatalogItem } from '@/data/types/workflowTypes';
import type { SkIconName } from '@/design-system/icons';
const isJar = (pack: string) => /\bjar\b|\btub\b/i.test(pack);
const isTube = (pack: string) => /tube|lotion|cream|gel/i.test(pack);

/** WebReorder cards (bought shop items). */
export function reorderArt(item: Pick<LiveCatalogItem, 'pack' | 'category'> | undefined, name: string): SkIconName {
  if (item?.category === 'devices' || /thermometer|monitor|oximeter/i.test(name)) return 'thermometer';
  if (item && isJar(item.pack)) return 'jar-2';
  if (item && isTube(item.pack)) return 'bottle-pump';
  return 'glass';
}
