/** Reads THIRD-PARTY-NOTICES.txt: blocks of names, an empty line, and the license they share. */
export interface Notice {
  names: string[];
  text: string;
}

export function splitNotices(file: string): Notice[] {
  return file
    .replace(/\r\n/g, '\n')
    .split(/^={78}\n/m)
    .slice(1)
    .map((block) => {
      const end = block.indexOf('\n\n');
      return { names: block.slice(0, end).split('\n').filter(Boolean), text: block.slice(end + 2).trim() };
    })
    .filter((n) => n.names.length > 0 && n.text);
}
