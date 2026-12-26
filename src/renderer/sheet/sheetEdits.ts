/** Changes that Claude makes to a sheet, through the same editor people use, so that formulas are worked out. */
import { getPosixBasename } from '../../shared/constants';
import { checkEdits, type SheetEdits } from '../../shared/sheet/edits';
import { isTextSheet } from '../../shared/sheet/model';
import { openSheets, sheetSaved, sheetTask } from './sheetStore';

export async function editSheet(path: string, edits: SheetEdits): Promise<void> {
  checkEdits(edits, isTextSheet(path));
  const open = openSheets.get(path);
  if (open) return open(edits);
  const file = await window.osmium.readSheet(path);
  const before = await sheetTask({ do: 'read', path, bytes: file.bytes });
  const { createHost } = await import('./univerHost');
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.inert = true;
  box.style.cssText = 'position:fixed;left:-3000px;top:0;width:900px;height:600px;visibility:hidden';
  document.body.append(box);
  const host = createHost(box, () => {});
  try {
    host.open(before, getPosixBasename(path));
    await host.apply(edits);
    const after = host.read();
    if (!after) throw new Error('The sheet could not be changed.');
    const bytes = await sheetTask({ do: 'write', path, bytes: file.bytes, before, after });
    const res = await window.osmium.saveSheet(path, bytes, file.stamp);
    if (!res.ok) throw new Error({ changed: 'The file changed in the meantime. Read it again and retry.', gone: 'The file is no longer there.', locked: 'Another app has the file open, so it can’t be saved.' }[res.reason]);
    sheetSaved(path, after, res.stamp, bytes);
  } finally {
    host.dispose();
    box.remove();
  }
}
